"""ETL do Entrada Garantida: planilha de acompanhamento -> dataset colunar para o app.

Princípios
- Nenhum registro é descartado. Valores impossíveis são sinalizados (alertas) e, nas colunas
  analíticas, ficam vazios; o valor original vai para a lista `anomalias`.
- Dados pessoais diretos (nome, CPF, endereço, CEP, complemento) NÃO são levados ao app.
  O registro é identificado pelo `id` do cadastro.
"""
from __future__ import annotations

import io
import json
import re
from datetime import datetime
from pathlib import Path

import pandas as pd

from core import (ColunasCategoricas, ETLError, chave, dia_epoch, grava_json, limpa, para_numero,
                  parse_data, registra_programa, sem_acento, sha256, titulo)

FAIXA_ETARIA = ["Menor de 18 anos", "Entre 18 e 24 anos", "Entre 25 e 30 anos", "Entre 31 e 39 anos",
                "Entre 40 e 49 anos", "Entre 50 e 59 anos", "Maiores que 60"]
FAIXA_RENDA = ["Sem renda", "0 até 1 salário mínimo", "1 até 2 salários mínimos"]
COLUNAS_OBRIGATORIAS = ["id", "cidade", "empreendimento", "id_empreendimento", "empreendimento_cidade",
                        "empreendimento_empresa", "data_cadastro", "resp_idade", "faixa_renda",
                        "renda_grupo_familiar", "prioridade", "status_unidade", "validacao_cehab"]

# Regras de alerta: código -> (tipo, rótulo, descrição). O app exibe estas descrições.
ALERTAS = [
    ("idade_invalida", "inconsistencia", "Idade fora do intervalo plausível",
     "Idade do responsável menor que {idade_minima_plausivel} ou maior que {idade_maxima_plausivel} anos."),
    ("responsavel_menor", "situacao", "Responsável menor de 18 anos",
     "Faixa etária 'Menor de 18 anos' (ou idade válida inferior a 18). Requer verificação de elegibilidade."),
    ("renda_familiar_invalida", "inconsistencia", "Renda familiar inválida",
     "Renda do grupo familiar vazia, negativa, inferior a R$ {renda_familiar_minima_plausivel} ou gravada como data na planilha (conversão automática do Excel, não recuperável com segurança)."),
    ("renda_comprovada_atipica", "inconsistencia", "Renda comprovada atípica",
     "Renda comprovada vazia, superior a R$ {renda_comprovada_maxima_plausivel} ou gravada como data na planilha (conversão do Excel)."),
    ("formulario_pendente", "situacao", "Formulário pendente", "Status do formulário = PENDENTE."),
    ("credito_nao_informado", "situacao", "Análise de crédito não informada",
     "Campo 'analise_credito_aprovada' vazio."),
    ("tempo_inconsistente", "inconsistencia", "Tempo de residência inconsistente",
     "Tempo no imóvel/município negativo, acima de {tempo_maximo_plausivel} ou maior que a idade do responsável."),
    ("moradia_inconsistente", "inconsistencia", "Dados de moradia inconsistentes",
     "Nº de quartos acima de {quartos_maximo_plausivel}, cômodos acima de {comodos_maximo_plausivel} ou quartos > cômodos."),
    ("aluguel_invalido", "inconsistencia", "Valor de aluguel inválido",
     "Valor de aluguel não numérico (ex.: data digitada), negativo ou acima de R$ {aluguel_maximo_plausivel}."),
    ("possivel_duplicidade", "situacao", "Possível duplicidade",
     "Outro cadastro com mesmo nome e mesma idade (CPFs diferentes). Pode ser homonímia."),
    ("sem_atualizacao", "situacao", "Sem atualização há mais de 12 meses",
     "Última atualização anterior a {dias_sem_atualizacao} dias da data de referência da base."),
]

NEGATIVOS = re.compile(r"^(N|NAO|NÃO|NENHUM|NAI|NADA|NAO POSSUI|NÃO POSSUI|NAO RECEBO|NÃO RECEBO|NAO TENHO|NÃO TENHO)\b")


def _sn(s: pd.Series) -> pd.Series:
    """Normaliza SIM/NÃO (aceita variações de acento e espaços)."""
    def f(v):
        t = limpa(v)
        if t is None:
            return None
        k = chave(t)
        if k == "SIM":
            return "Sim"
        if k in ("NAO", "N"):
            return "Não"
        return None
    return s.map(f)


def _outro_beneficio(v):
    t = limpa(v)
    if t is None:
        return None
    if isinstance(v, (int, float)) or re.fullmatch(r"[\d.,]+", t):
        return None  # número digitado no campo de texto (Excel: célula numérica; CSV: texto numérico)
    k = chave(t)
    if NEGATIVOS.match(k):
        return "Não"
    return "Sim"


def ler_csv(arq: Path) -> pd.DataFrame:
    """Lê o CSV publicado pelo Google Sheets: UTF-8 (com ou sem BOM), separador vírgula (aceita ';'),
    aspas duplas RFC-4180, tudo como texto; células vazias viram NaN (igual à leitura do .xlsx)."""
    bruto = arq.read_bytes()
    try:
        texto = bruto.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            texto = bruto.decode("cp1252")
        except UnicodeDecodeError as exc:
            raise ETLError(f"O CSV não está em UTF-8 nem Windows-1252: {exc}") from exc
    primeira = texto.split("\n", 1)[0]
    sep = ";" if primeira.count(";") > primeira.count(",") else ","
    try:
        df = pd.read_csv(io.StringIO(texto), dtype=object, keep_default_na=False, na_values=[], sep=sep,
                         quotechar='"', skip_blank_lines=True)
    except (pd.errors.ParserError, pd.errors.EmptyDataError) as exc:
        raise ETLError(f"CSV malformado ou vazio: {exc}") from exc
    for c in df.columns:
        s = df[c].astype(object)
        df[c] = s.mask(s.map(lambda v: isinstance(v, str) and not v.strip()))
    return df


def build(raiz: Path, cfg: dict, arquivo_origem: Path | None = None, out_dir_override: Path | None = None) -> dict:
    src_dir = raiz / "dados" / cfg["id"]
    public = raiz / "public"
    out_dir = out_dir_override or (public / "data" / cfg["id"])
    par = cfg["parametros"]

    if arquivo_origem is not None:
        arq = Path(arquivo_origem)
    else:
        arquivos = sorted(src_dir.glob(cfg.get("arquivo_planilha", "*.xlsx")))
        arquivos = [a for a in arquivos if not a.name.startswith("~$")]
        if not arquivos:
            raise ETLError(f"Nenhuma planilha encontrada em {src_dir}. Coloque o .xlsx do programa nessa pasta.")
        arq = max(arquivos, key=lambda p: p.stat().st_mtime)
    print(f"[{cfg['id']}] lendo {arq.name}")
    if arq.suffix.lower() == ".csv":
        df = ler_csv(arq)
    else:
        df = pd.read_excel(arq, sheet_name=cfg.get("aba", 0), dtype=object)
    df.columns = [str(c).replace("\ufeff", "").strip() for c in df.columns]
    df = df.dropna(how="all").reset_index(drop=True)   # linhas totalmente vazias (rodapé do CSV/planilha)
    faltam = [c for c in COLUNAS_OBRIGATORIAS if c not in df.columns]
    if faltam:
        raise ETLError(f"Colunas obrigatórias ausentes na planilha: {faltam}. "
                       f"Cabeçalho recebido ({len(df.columns)} colunas): {list(df.columns)[:60]}")
    if df.empty:
        raise ETLError("A planilha não tem nenhuma linha de dados.")
    n_bruto = len(df)
    for c in ("id", "id_empreendimento"):
        df[c] = pd.to_numeric(df[c], errors="coerce")
    if df["id"].isna().any() or df["id"].duplicated().any():
        vazios = df.index[df["id"].isna()][:10] + 2        # +2: cabeçalho + base 1 (nº da linha na planilha)
        dups = df.loc[df["id"].duplicated(keep=False) & df["id"].notna(), "id"].astype(int).unique()[:10]
        raise ETLError("Coluna 'id' com valores vazios ou duplicados — a planilha não pode ser carregada com segurança. "
                       f"Linhas com id vazio/não numérico: {list(map(int, vazios))}; ids duplicados: {list(map(int, dups))}.")
    df = df.reset_index(drop=True)

    col = lambda nome: df[nome] if nome in df.columns else pd.Series([None] * len(df), index=df.index, dtype=object)

    # ---------- datas
    dc = col("data_cadastro").map(parse_data)
    da = col("data_atualizacao").map(parse_data)
    for nome_d, serie_d, serie_raw in (("data_cadastro", dc, col("data_cadastro")), ("data_atualizacao", da, col("data_atualizacao"))):
        ruins = serie_d.isna() & serie_raw.notna()
        if ruins.sum() > max(5, 0.02 * len(df)):
            ex = [str(v) for v in serie_raw[ruins].head(5)]
            raise ETLError(f"Coluna '{nome_d}': {int(ruins.sum())} de {len(df)} valores não puderam ser interpretados como data. Exemplos: {ex}")
    if dc.isna().all():
        raise ETLError("Coluna 'data_cadastro' sem nenhuma data válida.")
    ref = da.max() if da.notna().any() else dc.max()
    ref = ref.normalize()

    # ---------- municípios
    mun_emp_k = col("empreendimento_cidade").map(chave)
    mun_org_k = col("cidade").map(chave)
    nomes_mun: dict[str, str] = {}
    for serie in (col("empreendimento_cidade"), col("cidade")):
        for v in serie.dropna().unique():
            nomes_mun.setdefault(chave(v), titulo(v))
    geo_path = next((g for g in (raiz / "etl" / "geo" / "pe-municipios.json", public / "geo" / "pe-municipios.json") if g.exists()), None)
    if geo_path is None:
        raise ETLError("Malha geográfica pe-municipios.json não encontrada (etl/geo ou public/geo).")
    geo = json.loads(geo_path.read_text(encoding="utf-8"))
    geo_por_chave = {chave(f["properties"]["name"]): f["properties"]["id"] for f in geo["features"]}
    aliases = {chave(k): chave(v) for k, v in cfg.get("aliases_geo", {}).items()}
    municipios = {}
    sem_geo = []
    for k, nome in nomes_mun.items():
        gid = geo_por_chave.get(k) or geo_por_chave.get(aliases.get(k, ""))
        if not gid:
            sem_geo.append(nome)
        municipios[k] = {"nome": nome, "geo_id": gid}

    # ---------- construtoras e empreendimentos
    emp_ck = col("empreendimento_empresa").map(lambda v: chave(re.sub(r"[.,]", "", str(v))) if limpa(v) else None)
    nome_construtora = (pd.DataFrame({"k": emp_ck, "n": col("empreendimento_empresa").map(limpa)})
                        .dropna().groupby("k")["n"].agg(lambda s: s.value_counts().index[0]).to_dict())

    emp_df = (pd.DataFrame({"id": df["id_empreendimento"], "nome": col("empreendimento").map(limpa),
                            "ck": emp_ck, "mk": mun_emp_k})
              .groupby("id").agg(nome=("nome", lambda s: s.value_counts().index[0]),
                                 ck=("ck", lambda s: s.value_counts().index[0] if s.notna().any() else None),
                                 mk=("mk", lambda s: s.value_counts().index[0]),
                                 n=("nome", "size")).reset_index())
    dup = emp_df["nome"].duplicated(keep=False)
    emp_df["rotulo"] = [f"{n} (#{int(i)})" if d else n for n, i, d in zip(emp_df["nome"], emp_df["id"], dup)]
    emp_df = emp_df.sort_values("id").reset_index(drop=True)
    constr_keys = sorted(nome_construtora, key=lambda k: nome_construtora[k])
    constr_idx = {k: i for i, k in enumerate(constr_keys)}
    mun_keys = sorted(municipios, key=lambda k: municipios[k]["nome"])
    mun_idx = {k: i for i, k in enumerate(mun_keys)}
    emp_idx = {int(i): j for j, i in enumerate(emp_df["id"])}

    # ---------- valores numéricos
    idade_raw = col("resp_idade").map(para_numero)
    renda_fam_raw = col("renda_grupo_familiar").map(para_numero)
    renda_comp_raw = col("renda_comprovada").map(para_numero)
    alug_raw = col("cond_valor_aluguel")
    alug = alug_raw.map(para_numero)
    quartos = col("cond_n_quartos").map(para_numero)
    comodos = col("cond_n_comodos").map(para_numero)
    t_imovel = col("resp_tempo_imovel").map(para_numero)
    t_mun = col("resp_tempo_municipio").map(para_numero)
    bpc_v = col("cond_bpc_valor").map(para_numero)
    bf_v = col("cond_bolsa_familia_valor").map(para_numero)

    # ---------- alertas
    A = {a[0]: pd.Series(False, index=df.index) for a in ALERTAS}
    anomalias: list = []  # [posição, código, valor original]

    def marca(cod, mask, campo, serie_raw):
        A[cod] = A[cod] | mask
        for i in mask[mask].index:
            v = serie_raw.iloc[i]
            anomalias.append([int(i), cod, campo, None if (v is None or (isinstance(v, float) and pd.isna(v))) else str(v)])

    m = idade_raw.notna() & ((idade_raw < par["idade_minima_plausivel"]) | (idade_raw > par["idade_maxima_plausivel"]))
    marca("idade_invalida", m, "resp_idade", col("resp_idade"))
    idade = idade_raw.where(~m & idade_raw.notna())
    fx_et = col("resp_faixa_etaria").map(limpa)
    A["responsavel_menor"] = (fx_et == "Menor de 18 anos") | (idade < 18)
    m = renda_fam_raw.isna() | (renda_fam_raw < par["renda_familiar_minima_plausivel"])
    marca("renda_familiar_invalida", m, "renda_grupo_familiar", col("renda_grupo_familiar"))
    renda_fam = renda_fam_raw.where(~m)
    m = renda_comp_raw.isna() | (renda_comp_raw > par["renda_comprovada_maxima_plausivel"])
    marca("renda_comprovada_atipica", m, "renda_comprovada", col("renda_comprovada"))
    renda_comp = renda_comp_raw.where(~m)
    A["formulario_pendente"] = col("status_formulario").map(lambda v: chave(v) if limpa(v) else "") == "PENDENTE"
    A["credito_nao_informado"] = col("analise_credito_aprovada").map(limpa).isna()
    lim = par["tempo_maximo_plausivel"]
    m = ((t_imovel < 0) | (t_imovel > lim) | (t_mun < 0) | (t_mun > lim)
         | ((t_mun > idade_raw) & idade.notna()))
    marca("tempo_inconsistente", m.fillna(False), "resp_tempo_municipio", col("resp_tempo_municipio"))
    t_imovel = t_imovel.where(~m)
    t_mun = t_mun.where(~m)
    m = ((quartos > par["quartos_maximo_plausivel"]) | (comodos > par["comodos_maximo_plausivel"])
         | ((quartos > comodos) & comodos.notna()))
    marca("moradia_inconsistente", m.fillna(False), "cond_n_quartos", col("cond_n_quartos"))
    quartos = quartos.where(~m)
    comodos = comodos.where(~m)
    m = (alug_raw.notna() & alug.isna()) | (alug < 0) | (alug > par["aluguel_maximo_plausivel"])
    marca("aluguel_invalido", m.fillna(False), "cond_valor_aluguel", alug_raw)
    alug = alug.where(~m)
    nk = col("resp_nome").map(lambda v: chave(v) if limpa(v) else None)
    A["possivel_duplicidade"] = pd.DataFrame({"n": nk, "i": idade_raw}).duplicated(keep=False) & nk.notna()
    A["sem_atualizacao"] = (ref - da.dt.normalize()).dt.days > par["dias_sem_atualizacao"]

    bits = pd.Series(0, index=df.index)
    for i, a in enumerate(ALERTAS):
        bits = bits + A[a[0]].fillna(False).astype(int) * (1 << i)

    # ---------- colunas categóricas
    cc = ColunasCategoricas()
    cc.add("mun_emp", mun_emp_k.map(lambda k: mun_idx.get(k)).map(lambda i: None if i is None or pd.isna(i) else mun_keys[int(i)]))
    cc.cols["mun_emp"]["dict"] = [mun_idx_k for mun_idx_k in cc.cols["mun_emp"]["dict"]]
    cc.add("mun_orig", mun_org_k.where(mun_org_k.map(bool)))
    cc.add("faixa_etaria", fx_et, FAIXA_ETARIA)
    cc.add("sexo", col("resp_sexo").map(lambda v: titulo(v) if limpa(v) else None))
    cc.add("faixa_renda", col("faixa_renda").map(limpa), FAIXA_RENDA)
    cc.add("renda_tipo", col("resp_renda_tipo").map(lambda v: titulo(v) if limpa(v) else None))
    cc.add("renda_tipo_conj", col("conj_renda_tipo").map(lambda v: titulo(v) if limpa(v) else None))
    cc.add("prioridade", _sn(col("prioridade")), ["Sim", "Não"])
    for nome, origem in [("p_risco", "p1_area_risco"), ("p_mulher", "p2_resp_feminino"), ("p_deficiencia", "p3_deficiencia"),
                         ("p_pbf_bpc", "p4_pbf_bpc"), ("p_menor", "p5_menor_idade")]:
        cc.add(nome, _sn(col(origem)), ["Sim", "Não"])
    cc.add("status_obra", col("status_unidade").map(lambda v: None if not limpa(v) else (
        "Obra concluída" if chave(v).startswith("COM OBRA") else "Obra em andamento")), ["Obra em andamento", "Obra concluída"])
    cc.add("status_form", col("status_formulario").map(lambda v: titulo(v) if limpa(v) else None))
    cc.add("validacao", col("validacao_cehab").map(limpa))
    cc.add("credito", _sn(col("analise_credito_aprovada")), ["Sim", "Não"])
    cc.add("propriedade", col("cond_propriedade").map(lambda v: titulo(v) if limpa(v) else None))
    cc.add("procedencia", col("cond_procedencia").map(lambda v: titulo(v) if limpa(v) else None))
    cc.add("construcao", col("cond_tipo_construcao").map(lambda v: titulo(v) if limpa(v) else None))
    cc.add("energia", col("cond_fonte_energia").map(lambda v: titulo(v) if limpa(v) else None))
    cc.add("agua", col("cond_agua").map(lambda v: "Rede pública / poço / nascente" if limpa(v) and chave(v).startswith("REDE") else (titulo(v) if limpa(v) else None)))
    cc.add("esgoto", _sn(col("cond_esgoto")), ["Sim", "Não"])
    cc.add("lixo", _sn(col("cond_lixo")), ["Sim", "Não"])
    cc.add("adaptacao", _sn(col("cond_adaptacao")), ["Sim", "Não"])
    cc.add("bpc", _sn(col("cond_bpc")), ["Sim", "Não"])
    cc.add("bolsa_familia", _sn(col("cond_bolsa_familia")), ["Sim", "Não"])
    cc.add("outro_beneficio", col("cond_outro_beneficio").map(_outro_beneficio), ["Sim", "Não"])
    cc.add("area_risco", _sn(col("cond_area_risco")), ["Sim", "Não"])
    cc.add("bairro", col("bairro").map(lambda v: titulo(v) if limpa(v) else None))
    cc.add("mes_cad", dc.dt.strftime("%Y-%m"))
    cc.add("ano_cad", dc.dt.strftime("%Y"))
    # empreendimento e construtora usam tabelas próprias (índices)
    emp_codes = [emp_idx.get(int(i)) if pd.notna(i) else -1 for i in df["id_empreendimento"]]
    # mun_emp: reindexa para o índice da tabela de municípios
    for nome in ("mun_emp", "mun_orig"):
        d = cc.cols[nome]["dict"]
        remap = {i: mun_idx[k] for i, k in enumerate(d)}
        cc.cols[nome] = {"codes": [remap[c] if c >= 0 else -1 for c in cc.cols[nome]["codes"]]}

    # ---------- empreendimentos (dimensão) + oferta opcional
    oferta = None
    f_oferta = src_dir / "oferta_unidades.csv"
    if f_oferta.exists():
        of = pd.read_csv(f_oferta, dtype={"id_empreendimento": "Int64"})
        if {"id_empreendimento", "unidades_disponibilizadas"} <= set(of.columns):
            oferta = of.groupby("id_empreendimento")["unidades_disponibilizadas"].sum().to_dict()
            print(f"[{cfg['id']}] oferta de unidades carregada ({len(oferta)} empreendimentos)")
        else:
            print(f"[{cfg['id']}] AVISO: oferta_unidades.csv ignorado (colunas esperadas: id_empreendimento, unidades_disponibilizadas)")
    dims = {
        "municipios": [{"k": k, "nome": municipios[k]["nome"], "geo_id": municipios[k]["geo_id"]} for k in mun_keys],
        "construtoras": [nome_construtora[k] for k in constr_keys],
        "empreendimentos": [{
            "id": int(r.id), "nome": r.rotulo,
            "construtora": constr_idx.get(r.ck, -1), "mun": mun_idx[r.mk],
            **({"oferta": int(oferta.get(int(r.id), 0))} if oferta is not None else {}),
        } for r in emp_df.itertuples()],
    }

    num = lambda s, casas=2: [None if pd.isna(x) else (int(x) if float(x).is_integer() else round(float(x), casas)) for x in s]
    lag = (da.dt.normalize() - dc.dt.normalize()).dt.days
    lag = lag.where(lag >= 0)
    nums = {
        "id": [int(x) for x in df["id"]],
        "idade": num(idade), "renda_familiar": num(renda_fam), "renda_comprovada": num(renda_comp),
        "aluguel": num(alug), "quartos": num(quartos), "comodos": num(comodos),
        "tempo_imovel": num(t_imovel), "tempo_municipio": num(t_mun),
        "bpc_valor": num(bpc_v), "bolsa_familia_valor": num(bf_v),
        "dia_cadastro": [dia_epoch(x) for x in dc], "dia_atualizacao": [dia_epoch(x) for x in da],
        "dias_ate_atualizacao": num(lag),
        "n_criterios": [int(x) for x in sum((_sn(col(c)) == "Sim").astype(int) for c in
                        ["p1_area_risco", "p2_resp_feminino", "p3_deficiencia", "p4_pbf_bpc", "p5_menor_idade"])],
        "emp": emp_codes, "alertas": [int(x) for x in bits],
    }
    ds = {"n": n_bruto, "cat": {k: v for k, v in cc.cols.items()}, "num": nums, "dims": dims, "anomalias": anomalias}
    # dicionários categóricos que não são índice de dimensão
    ds["cat"] = {k: ({"dict": v["dict"], "codes": v["codes"]} if "dict" in v else {"codes": v["codes"]}) for k, v in ds["cat"].items()}

    tam = grava_json(out_dir / "dataset.json", ds)

    alertas_meta = [{"bit": i, "codigo": c, "tipo": t, "rotulo": r, "descricao": d.format(**par),
                     "total": int(A[c].fillna(False).sum())} for i, (c, t, r, d) in enumerate(ALERTAS)]
    meta = {
        "programa": {k: cfg[k] for k in ("id", "nome", "descricao")},
        "parametros": par,
        "fonte": {"arquivo": arq.name, "sha256": sha256(arq), "linhas_lidas": n_bruto, "colunas": len(df.columns),
                  "processado_em": datetime.now().isoformat(timespec="seconds"),
                  "tamanho_dataset_bytes": tam},
        "periodo": {"cadastro_min": dc.min().strftime("%Y-%m-%d"), "cadastro_max": dc.max().strftime("%Y-%m-%d"),
                    "atualizacao_max": (da.max() if da.notna().any() else dc.max()).strftime("%Y-%m-%d"), "data_referencia": ref.strftime("%Y-%m-%d")},
        "alertas": alertas_meta,
        "tem_oferta": oferta is not None,
        "municipios_sem_geometria": sem_geo,
        "privacidade": "Nome, CPF, endereço, CEP e complemento do responsável não são incluídos no app.",
        "campos_ignorados": ["resp_nome", "resp_cpf", "endereco", "numero", "complemento", "cep", "autorizado"],
    }
    grava_json(out_dir / "meta.json", meta)
    if out_dir_override is None:
        registra_programa(public, {
            "id": cfg["id"], "nome": cfg["nome"], "descricao": cfg["descricao"], "ordem": cfg["ordem"],
            "status": "ativo", "dados": f"data/{cfg['id']}/",
            "modulo": f"programas/{cfg['id']}/index.js",
        })
    print(f"[{cfg['id']}] {n_bruto} registros | dataset {tam/1e6:.2f} MB | alertas: " +
          ", ".join(f"{a['codigo']}={a['total']}" for a in alertas_meta) + f" | sem geometria: {sem_geo}")
    return meta
