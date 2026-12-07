"""API do módulo Entrada Garantida (função serverless Python da Vercel).

Rotas: /api/entrada-garantida (usada pelo frontend; vercel.json reescreve para /api/entrada_garantida)

  GET  (sem Authorization)        -> devolve {dataset, meta} gravados no Supabase (gzip)
  GET  ?status=1                  -> devolve só o estado da sincronização (leve; ótimo para monitorar)
  GET  (Authorization: Bearer ..) -> chamada do Vercel Cron: executa a sincronização
  POST (Authorization: Bearer ..) -> sincronização manual (?force=1 ignora a trava de queda brusca de linhas)

Fluxo da sincronização:  Google Sheets (CSV publicado) -> ETL (pandas) -> Supabase (JSONB, 1 linha).
O dataset só é gravado depois de o ETL terminar sem erro; qualquer falha apenas atualiza meta.sincronizacao.
"""
from __future__ import annotations

import gzip
import hmac
import json
import os
import sys
import tempfile
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "etl"))

TABLE = "entrada_garantida_cache"
ROW_ID = "entrada-garantida"
# Se a nova base tiver menos que esta fração das linhas da base válida atual, a troca é recusada
# (protege contra planilha truncada/apagada). POST ?force=1 ignora a trava.
FRACAO_MINIMA_LINHAS = 0.5


class SyncError(Exception):
    """Falha controlada da sincronização, com a etapa em que ocorreu e o status HTTP a devolver."""

    def __init__(self, etapa: str, mensagem: str, status: int = 500):
        super().__init__(mensagem)
        self.etapa, self.mensagem, self.status = etapa, mensagem, status


def _log(*args):
    print("[entrada-garantida]", *args, file=sys.stdout, flush=True)


def _agora():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# ---------------------------------------------------------------- respostas HTTP
def _json(handler, status, obj, *, gzip_ok=False, cache="no-store"):
    body = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Cache-Control", cache)
    if gzip_ok and "gzip" in handler.headers.get("Accept-Encoding", "") and len(body) > 1024:
        # A Vercel limita o corpo da resposta de uma função a 4,5 MB; o dataset tem ~4,9 MB sem compressão.
        body = gzip.compress(body, 6)
        handler.send_header("Content-Encoding", "gzip")
        handler.send_header("Vary", "Accept-Encoding")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


# ---------------------------------------------------------------- ambiente / autenticação
def _env():
    url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    secret = os.environ.get("CRON_SECRET", "").strip()
    faltam = [n for n, v in (("SUPABASE_URL", url), ("SUPABASE_SERVICE_ROLE_KEY", key), ("CRON_SECRET", secret)) if not v]
    if faltam:
        raise SyncError("configuracao", "Variáveis de ambiente ausentes na Vercel: " + ", ".join(faltam)
                        + ". Cadastre-as em Settings > Environment Variables e faça um novo deploy.", 500)
    if not url.startswith(("https://", "http://127.0.0.1", "http://localhost")):
        raise SyncError("configuracao", "SUPABASE_URL deve começar com https:// (ex.: https://xxxx.supabase.co).", 500)
    return url, key, secret


def _autorizado(handler):
    _, _, secret = _env()
    enviado = handler.headers.get("Authorization", "")
    return hmac.compare_digest(enviado.encode("utf-8"), ("Bearer " + secret).encode("utf-8"))


# ---------------------------------------------------------------- Supabase (PostgREST via HTTPS)
def _supabase(method, path, payload=None, prefer=None, timeout=45):
    url, key, _ = _env()
    headers = {"apikey": key, "Content-Type": "application/json"}
    if not key.startswith("sb_"):
        # Chave legada (service_role) é um JWT e vai também em Authorization.
        # Chaves novas (sb_secret_...) NÃO são JWT: devem ir somente no cabeçalho apikey.
        headers["Authorization"] = "Bearer " + key
    if prefer:
        headers["Prefer"] = prefer
    data = None if payload is None else json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(url + "/rest/v1/" + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            return json.loads(raw.decode("utf-8")) if raw else None
    except urllib.error.HTTPError as exc:
        corpo = exc.read().decode("utf-8", "replace")[:600]
        raise SyncError("supabase", f"Supabase respondeu HTTP {exc.code} em {method} {path.split('?')[0]}: {corpo}", 502) from exc
    except urllib.error.URLError as exc:
        raise SyncError("supabase", f"Não foi possível conectar ao Supabase: {exc.reason}", 502) from exc


def _ler_meta():
    """Linha atual do cache SEM o dataset (leve). None se não existir."""
    rows = _supabase("GET", f"{TABLE}?id=eq.{ROW_ID}&select=id,meta,updated_at")
    return rows[0] if rows else None


def _registrar_falha(etapa, mensagem):
    """Registra a última falha em meta.sincronizacao. Nunca altera o dataset (PATCH só de meta)."""
    try:
        agora = _agora()
        atual = _ler_meta()
        if atual:
            meta = atual.get("meta") or {}
            sync = dict(meta.get("sincronizacao") or {})
            sync.update({"status": "erro", "ultimo_erro": mensagem[:800], "etapa_erro": etapa, "ultima_tentativa": agora})
            meta["sincronizacao"] = sync
            _supabase("PATCH", f"{TABLE}?id=eq.{ROW_ID}", {"meta": meta}, "return=minimal")
        else:
            # Ainda não há base válida: cria a linha com dataset vazio ({}), só para guardar o motivo da falha.
            # O GET trata dataset sem "n" como "sem base" (503) e mostra este motivo.
            meta = {"sincronizacao": {"status": "erro", "ultimo_erro": mensagem[:800], "etapa_erro": etapa,
                                      "ultima_sincronizacao": None, "ultima_tentativa": agora}}
            _supabase("POST", f"{TABLE}?on_conflict=id", {"id": ROW_ID, "dataset": {}, "meta": meta},
                      "resolution=ignore-duplicates,return=minimal")
    except Exception as exc:  # não pode mascarar o erro original
        _log("AVISO: não foi possível registrar a falha no Supabase:", repr(exc))


# ---------------------------------------------------------------- download do Google Sheets
def _baixar_csv(url_csv):
    ultimo = None
    for tentativa in (1, 2, 3):
        try:
            req = urllib.request.Request(url_csv, headers={
                "User-Agent": "Mozilla/5.0 (compatible; DPH-Inteligencia-Habitacional/1.1)",
                "Accept": "text/csv,*/*;q=0.8"})
            t0 = time.time()
            with urllib.request.urlopen(req, timeout=60) as resp:
                corpo = resp.read()
                ctype = resp.headers.get("Content-Type", "")
            _log(f"CSV baixado: {len(corpo):,} bytes em {time.time() - t0:.1f}s (Content-Type: {ctype})")
            if "html" in ctype.lower() or corpo.lstrip()[:15].lower().startswith((b"<!doctype", b"<html")):
                raise SyncError("download", "O Google devolveu uma página HTML em vez de CSV. Confirme que a planilha está "
                                "publicada na web no formato CSV (Arquivo > Compartilhar > Publicar na Web > CSV).", 502)
            if len(corpo) < 200:
                raise SyncError("download", f"A fonte CSV devolveu apenas {len(corpo)} bytes — arquivo vazio ou truncado.", 502)
            return corpo
        except SyncError:
            raise
        except urllib.error.HTTPError as exc:
            ultimo = f"HTTP {exc.code} {exc.reason}"
            if exc.code in (400, 401, 403, 404):
                break  # não adianta repetir
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as exc:
            ultimo = f"{type(exc).__name__}: {getattr(exc, 'reason', exc)}"
        _log(f"download tentativa {tentativa} falhou: {ultimo}")
        time.sleep(1.5 * tentativa)
    raise SyncError("download", f"Não foi possível baixar o CSV do Google Sheets ({ultimo}).", 502)


# ---------------------------------------------------------------- sincronização
def _sincronizar(force=False):
    t_ini = time.time()
    _env()  # falha cedo e com mensagem clara se faltar variável
    cfg = json.loads((ROOT / "etl" / "config" / "entrada-garantida.json").read_text(encoding="utf-8"))
    # FONTE_CSV_URL (opcional) sobrescreve a URL do arquivo de configuração sem mexer no código.
    csv_bytes = _baixar_csv(os.environ.get("FONTE_CSV_URL", "").strip() or cfg["fonte_csv_url"])

    try:
        from programas.entrada_garantida import build  # importado aqui para devolver erro claro se faltar dependência
        from core import ETLError
    except Exception as exc:
        raise SyncError("etl", f"Falha ao carregar o ETL/dependências (pandas?): {type(exc).__name__}: {exc}", 500) from exc

    with tempfile.TemporaryDirectory(prefix="dph-eg-") as tmp:
        tmp_path = Path(tmp)
        csv_path = tmp_path / "entrada-garantida.csv"
        out_dir = tmp_path / "data" / "entrada-garantida"
        csv_path.write_bytes(csv_bytes)
        try:
            meta = build(ROOT, cfg, arquivo_origem=csv_path, out_dir_override=out_dir)
        except ETLError as exc:  # problema nos dados: mensagem clara para quem mantém a planilha
            raise SyncError("etl", f"Dados da planilha rejeitados: {exc}", 422) from exc
        except SystemExit as exc:  # defesa: nenhum ETL deve encerrar o processo
            raise SyncError("etl", f"O ETL foi interrompido: {exc}", 422) from exc
        except Exception as exc:
            raise SyncError("etl", f"Erro inesperado no ETL: {type(exc).__name__}: {exc}", 500) from exc
        dataset = json.loads((out_dir / "dataset.json").read_text(encoding="utf-8"))

    n_novo = int(dataset["n"])
    if n_novo <= 0:
        raise SyncError("validacao", "O ETL gerou uma base com 0 registros.", 422)

    atual = _ler_meta()
    n_atual = int((((atual or {}).get("meta") or {}).get("fonte") or {}).get("linhas_lidas") or 0)
    if not force and n_atual >= 100 and n_novo < FRACAO_MINIMA_LINHAS * n_atual:
        raise SyncError("validacao", f"A planilha tem {n_novo} registros e a base válida atual tem {n_atual} "
                        f"(queda de mais de {int((1 - FRACAO_MINIMA_LINHAS) * 100)}%). Base atual preservada. "
                        "Se a redução é legítima, execute a sincronização manual com ?force=1.", 409)

    agora = _agora()
    meta["fonte"]["arquivo"] = "Google Sheets (CSV publicado)"
    meta["sincronizacao"] = {"status": "sucesso", "ultima_sincronizacao": agora, "ultimo_erro": None,
                             "etapa_erro": None, "ultima_tentativa": agora, "registros": n_novo}
    # Upsert atômico de UMA linha: ou grava dataset+meta novos, ou nada muda.
    _supabase("POST", f"{TABLE}?on_conflict=id",
              {"id": ROW_ID, "dataset": dataset, "meta": meta, "updated_at": agora},
              "resolution=merge-duplicates,return=minimal", timeout=55)
    duracao = round(time.time() - t_ini, 1)
    _log(f"sincronização OK: {n_novo} registros em {duracao}s")
    return {"ok": True, "registros": n_novo, "sincronizado_em": agora, "duracao_s": duracao}


def _executar_sync(handler, force=False):
    try:
        resultado = _sincronizar(force)
        return _json(handler, 200, resultado)
    except SyncError as exc:
        _log(f"FALHA na etapa '{exc.etapa}': {exc.mensagem}")
        traceback.print_exc(file=sys.stdout)
        if exc.etapa != "configuracao":
            _registrar_falha(exc.etapa, exc.mensagem)
        return _json(handler, exc.status, {"ok": False, "etapa": exc.etapa, "erro": exc.mensagem,
                                           "aviso": "A última base válida foi preservada."})
    except BaseException as exc:  # inclui SystemExit/KeyboardInterrupt: nada pode escapar sem log
        _log("FALHA inesperada:", repr(exc))
        traceback.print_exc(file=sys.stdout)
        msg = f"{type(exc).__name__}: {exc}"
        _registrar_falha("inesperado", msg)
        return _json(handler, 500, {"ok": False, "etapa": "inesperado", "erro": msg,
                                    "aviso": "A última base válida foi preservada."})


# ---------------------------------------------------------------- handler
class handler(BaseHTTPRequestHandler):
    def _query(self):
        return urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)

    def do_GET(self):
        try:
            # A Vercel Cron chama GET com "Authorization: Bearer <CRON_SECRET>".
            if self.headers.get("Authorization", "").startswith("Bearer "):
                if not _autorizado(self):
                    _log("GET com Authorization inválido")
                    return _json(self, 401, {"ok": False, "erro": "Não autorizado."})
                _log("sincronização iniciada (cron)")
                return _executar_sync(self)

            linha = _ler_meta()
            sync = ((linha or {}).get("meta") or {}).get("sincronizacao") or {}
            if "status" in self._query():
                return _json(self, 200, {"ok": True, "tem_base": bool(linha and sync.get("ultima_sincronizacao")),
                                         "sincronizacao": sync, "atualizado_em": (linha or {}).get("updated_at")})
            if not linha or not sync.get("ultima_sincronizacao"):
                msg = "Ainda não existe uma base sincronizada. Execute a primeira sincronização manual."
                if sync.get("ultimo_erro"):
                    msg += f" Último erro registrado ({sync.get('etapa_erro')}): {sync['ultimo_erro']}"
                return _json(self, 503, {"ok": False, "erro": msg})
            completo = _supabase("GET", f"{TABLE}?id=eq.{ROW_ID}&select=dataset,meta", timeout=55)
            if not completo or not (completo[0].get("dataset") or {}).get("n"):
                return _json(self, 503, {"ok": False, "erro": "A base armazenada está vazia. Execute a sincronização manual."})
            return _json(self, 200, {"dataset": completo[0]["dataset"], "meta": completo[0]["meta"]},
                         gzip_ok=True, cache="public, max-age=0, s-maxage=60")
        except SyncError as exc:
            _log(f"GET falhou ({exc.etapa}): {exc.mensagem}")
            return _json(self, exc.status, {"ok": False, "etapa": exc.etapa, "erro": exc.mensagem})
        except Exception as exc:
            _log("GET falhou:", repr(exc))
            traceback.print_exc(file=sys.stdout)
            return _json(self, 500, {"ok": False, "erro": f"Não foi possível consultar a base sincronizada: {type(exc).__name__}: {exc}"})

    def do_POST(self):
        try:
            if not _autorizado(self):
                _log("POST com chave inválida")
                return _json(self, 401, {"ok": False, "erro": "Informe a chave de atualização válida (CRON_SECRET)."})
            force = self._query().get("force", ["0"])[0] in ("1", "true", "sim")
            _log(f"sincronização manual iniciada (force={force})")
            return _executar_sync(self, force)
        except SyncError as exc:
            _log(f"POST falhou ({exc.etapa}): {exc.mensagem}")
            return _json(self, exc.status, {"ok": False, "etapa": exc.etapa, "erro": exc.mensagem})
        except Exception as exc:
            _log("POST falhou:", repr(exc))
            traceback.print_exc(file=sys.stdout)
            return _json(self, 500, {"ok": False, "erro": f"{type(exc).__name__}: {exc}"})

    def log_message(self, fmt, *args):
        _log("http:", fmt % args)
