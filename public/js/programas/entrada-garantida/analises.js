// Cálculos do Entrada Garantida. Tudo é derivado dos registros filtrados (ds.mask) — sem números fixos.
import { fInt, fPct, mesLongo, median, mean, fDia } from '../../core/format.js';

export const bit = (ds, cod) => ds.alertas.find(a => a.codigo === cod).bit;
export const temAlerta = (ds, i, cod) => (ds.num.alertas[i] & (1 << bit(ds, cod))) !== 0;
const INCONSIST = ds => ds.alertas.filter(a => a.tipo === 'inconsistencia').reduce((m, a) => m | (1 << a.bit), 0);

export function kpis(ds) {
  const { cat } = ds, n = ds.size;
  const sim = (k) => ds.codeOf(k, 'Sim');
  const cPrio = sim('prioridade'), cMul = sim('p_mulher'), cConc = ds.codeOf('status_obra', 'Obra concluída'), cInf = ds.codeOf('renda_tipo', 'Informal');
  let prio = 0, mul = 0, conc = 0, inf = 0, ofertaTotal = 0;
  const muns = new Set(), emps = new Set(), cons = new Set(), rendas = [];
  for (const i of ds.rows()) {
    if (cat.prioridade.codes[i] === cPrio) prio++;
    if (cat.p_mulher.codes[i] === cMul) mul++;
    if (cat.status_obra.codes[i] === cConc) conc++;
    if (cat.renda_tipo.codes[i] === cInf) inf++;
    muns.add(cat.mun_emp.codes[i]); emps.add(cat.emp.codes[i]); cons.add(cat.construtora.codes[i]);
    const r = ds.num.renda_familiar[i]; if (!Number.isNaN(r)) rendas.push(r);
  }
  let oferta = null;
  if (ds.meta.tem_oferta) {
    oferta = 0; for (const e of emps) if (e >= 0) oferta += ds.empreendimentos[e].oferta || 0;
  }
  return {
    n, subsidio: n * ds.meta.parametros.subsidio_unitario, municipios: muns.size, empreendimentos: emps.size, construtoras: cons.size,
    prio, mul, conc, inf, pPrio: n ? prio / n : null, pMul: n ? mul / n : null, pConc: n ? conc / n : null, pInf: n ? inf / n : null,
    medRenda: median(rendas), oferta, saldo: oferta == null ? null : oferta - n,
  };
}

/** Indicadores por município (do empreendimento ou de origem). */
export function porMunicipio(ds, chave = 'mun_emp') {
  const { cat } = ds, M = ds.municipios.length, cPrio = ds.codeOf('prioridade', 'Sim'), cMul = ds.codeOf('p_mulher', 'Sim'),
    cConc = ds.codeOf('status_obra', 'Obra concluída');
  const a = Array.from({ length: M }, (_, k) => ({ cod: k, nome: ds.municipios[k].nome, geo: ds.municipios[k].geo_id, n: 0, prio: 0, mul: 0, conc: 0, local: 0, rendas: [] }));
  for (const i of ds.rows()) {
    const c = cat[chave].codes[i]; if (c < 0) continue; const o = a[c];
    o.n++;
    if (cat.prioridade.codes[i] === cPrio) o.prio++;
    if (cat.p_mulher.codes[i] === cMul) o.mul++;
    if (cat.status_obra.codes[i] === cConc) o.conc++;
    if (cat.mun_emp.codes[i] === cat.mun_orig.codes[i]) o.local++;
    const r = ds.num.renda_familiar[i]; if (!Number.isNaN(r)) o.rendas.push(r);
  }
  return a.filter(o => o.n > 0).map(o => ({ ...o, pPrio: o.prio / o.n, pMul: o.mul / o.n, pConc: o.conc / o.n, pLocal: o.local / o.n, medRenda: median(o.rendas), rendas: undefined }));
}

export function porEmpreendimento(ds) {
  const { cat } = ds, E = ds.empreendimentos.length, cPrio = ds.codeOf('prioridade', 'Sim'), cConc = ds.codeOf('status_obra', 'Obra concluída');
  const bSem = 1 << bit(ds, 'sem_atualizacao'), bInc = INCONSIST(ds);
  const a = ds.empreendimentos.map((e, k) => ({ cod: k, id: e.id, nome: e.nome, mun: ds.municipios[e.mun].nome, munCod: e.mun, construtora: e.construtora >= 0 ? ds.dims.construtoras[e.construtora] : '—', oferta: e.oferta,
    n: 0, prio: 0, conc: 0, sem: 0, inc: 0, ini: Infinity, fim: -Infinity }));
  for (const i of ds.rows()) {
    const c = cat.emp.codes[i]; if (c < 0) continue; const o = a[c]; o.n++;
    if (cat.prioridade.codes[i] === cPrio) o.prio++;
    if (cat.status_obra.codes[i] === cConc) o.conc++;
    const al = ds.num.alertas[i]; if (al & bSem) o.sem++; if (al & bInc) o.inc++;
    const d = ds.num.dia_cadastro[i]; if (d < o.ini) o.ini = d; if (d > o.fim) o.fim = d;
  }
  return a.filter(o => o.n > 0).map(o => ({ ...o, pPrio: o.prio / o.n, pConc: o.conc / o.n, pSem: o.sem / o.n, pInc: o.inc / o.n,
    saldo: o.oferta == null ? null : o.oferta - o.n }));
}

export function porConstrutora(ds) {
  const { cat } = ds, a = ds.dims.construtoras.map((nome, k) => ({ cod: k, nome, n: 0, emps: new Set() }));
  for (const i of ds.rows()) { const c = cat.construtora.codes[i]; if (c >= 0) { a[c].n++; a[c].emps.add(cat.emp.codes[i]); } }
  return a.filter(o => o.n > 0).map(o => ({ ...o, nEmps: o.emps.size, emps: undefined }));
}

/** Matriz origem x destino: top destinos (colunas) e top origens (linhas). */
export function origemDestino(ds, nDest = 10, nOrig = 10) {
  const { cat } = ds, M = ds.municipios.length, tot = new Map();
  const dest = new Float64Array(M), orig = new Float64Array(M), par = new Map();
  let local = 0, comOrigem = 0;
  for (const i of ds.rows()) {
    const d = cat.mun_emp.codes[i], o = cat.mun_orig.codes[i];
    if (d < 0 || o < 0) continue;
    comOrigem++; dest[d]++; orig[o]++; if (d === o) local++;
    const k = o * 1000 + d; par.set(k, (par.get(k) || 0) + 1);
  }
  const top = (arr, n) => [...arr.keys()].sort((x, y) => arr[y] - arr[x]).slice(0, n).filter(k => arr[k] > 0);
  const D = top(dest, nDest), O = top(orig, nOrig);
  const m = O.map(o => D.map(d => par.get(o * 1000 + d) || 0));
  const fluxos = [...par].map(([k, n]) => ({ o: Math.floor(k / 1000), d: k % 1000, n })).filter(f => f.o !== f.d).sort((a, b) => b.n - a.n);
  return { D, O, m, local, comOrigem, fluxos };
}

export function faixas(ds, chave) {
  const { counts, nulos } = ds.countBy(chave);
  return { itens: Array.from(counts, (n, code) => ({ chave: code, rotulo: ds.label(chave, code), valor: n })), nulos };
}

// ---------- destaques automáticos (regras transparentes)
export function destaques(ds, aplica) {
  const out = [], n = ds.size, par = ds.meta.parametros;
  if (!n) return out;
  const nm = (c) => ds.municipios[c].nome;
  const rk = ds.ranking('mun_emp').filter(r => r.n > 0);
  if (rk.length) {
    const t3 = rk.slice(0, 3).reduce((s, r) => s + r.n, 0);
    out.push({ icone: 'territorio', titulo: 'Concentração territorial',
      texto: `<b>${rk[0].label}</b> concentra ${fPct(rk[0].n / n)} dos aprovados (${fInt(rk[0].n)}).` + (rk.length >= 3 ? ` Os três maiores municípios (${rk.slice(0, 3).map(r => r.label).join(', ')}) somam ${fPct(t3 / n)}.` : ''),
      regra: 'Participação de cada município do empreendimento no total de aprovados filtrados.', acao: { rotulo: 'Ver no mapa', rota: 'territorio' } });
  }
  const ser = ds.mensal();
  const refMes = ds.meta.periodo.data_referencia.slice(0, 7);
  const comp = ser.filter(s => s.mes < refMes);
  if (comp.length >= 6) {
    const u = comp.slice(-3), a = comp.slice(-6, -3), su = u.reduce((s, x) => s + x.n, 0), sa = a.reduce((s, x) => s + x.n, 0);
    if (sa > 0) {
      const v = su / sa - 1;
      out.push({ icone: 'tendencia', titulo: 'Ritmo de cadastros',
        texto: `Nos últimos 3 meses completos (${mesLongo(u[0].mes)} a ${mesLongo(u[2].mes)}) foram <b>${fInt(su)}</b> aprovações cadastradas (média de ${fInt(su / 3)}/mês), <b>${v >= 0 ? fPct(v) + ' acima' : fPct(-v) + ' abaixo'}</b> dos 3 meses anteriores.`,
        regra: `Compara a soma dos 3 últimos meses completos com a dos 3 anteriores. Mês completo = anterior ao mês da data de referência da base (${mesLongo(refMes)}), que ainda está em curso.`, acao: { rotulo: 'Ver evolução', rota: 'indicadores' } });
    }
  }
  const pico = ser.reduce((m, s) => s.n > m.n ? s : m, { n: -1 });
  if (pico.n > 0) out.push({ icone: 'pico', titulo: 'Mês de maior volume', texto: `<b>${mesLongo(pico.mes)}</b> teve o maior número de cadastros aprovados: ${fInt(pico.n)}.`, regra: 'Maior contagem mensal por data de cadastro dentro dos filtros atuais.' });

  const k = kpis(ds);
  if (k.conc) {
    const cC = ds.codeOf('status_obra', 'Obra concluída'), por = new Map();
    for (const i of ds.rows()) if (ds.cat.status_obra.codes[i] === cC) { const c = ds.cat.mun_emp.codes[i]; por.set(c, (por.get(c) || 0) + 1); }
    const t = [...por].sort((a, b) => b[1] - a[1]).slice(0, 3);
    out.push({ icone: 'obra', titulo: 'Unidades com obra concluída',
      texto: `<b>${fInt(k.conc)}</b> aprovados (${fPct(k.pConc)}) estão vinculados a unidades com obra concluída. Maiores volumes: ${t.map(([c, v]) => `${nm(c)} (${fInt(v)})`).join(', ')}.`,
      regra: 'Contagem de registros com situação da unidade = "COM OBRA FINALIZADA/CONCLUÍDA (100% DE EXECUÇÃO)". O status é do registro do beneficiário na planilha.',
      acao: { rotulo: 'Filtrar obras concluídas', fn: () => aplica('status_obra', cC) } });
  }
  const crit = [['p_mulher', 'Responsável do sexo feminino'], ['p_menor', 'Menor de idade no grupo familiar'], ['p_deficiencia', 'Pessoa com deficiência'], ['p_pbf_bpc', 'Bolsa Família e/ou BPC'], ['p_risco', 'Área de risco']]
    .map(([c, r]) => { let v = 0; const s = ds.codeOf(c, 'Sim'); for (const i of ds.rows()) if (ds.cat[c].codes[i] === s) v++; return { c, r, v }; }).sort((a, b) => b.v - a.v);
  out.push({ icone: 'prioridade', titulo: 'Critérios de prioridade',
    texto: `<b>${fPct(k.pPrio)}</b> dos aprovados atendem a pelo menos um critério de prioridade. O mais frequente é <b>${crit[0].r}</b> (${fPct(crit[0].v / n)}); o menos frequente, <b>${crit[4].r}</b> (${fPct(crit[4].v / n)}).`,
    regra: 'Campo "prioridade" = SIM (confere com a presença de ao menos um dos 5 critérios p1–p5 em todos os registros da base).' });
  const od = origemDestino(ds);
  if (od.comOrigem) {
    const f = od.fluxos[0];
    out.push({ icone: 'fluxo', titulo: 'Deslocamento intermunicipal',
      texto: `<b>${fPct(1 - od.local / od.comOrigem)}</b> dos aprovados moram em município diferente do empreendimento.` + (f ? ` Maior fluxo: ${nm(f.o)} → ${nm(f.d)} (${fInt(f.n)}).` : ''),
      regra: 'Compara o município de residência (cadastro) com o município do empreendimento. Maior fluxo = par origem→destino distintos com mais registros.', acao: { rotulo: 'Ver origem × destino', rota: 'territorio' } });
  }
  out.push({ icone: 'renda', titulo: 'Perfil de renda', texto: `<b>${fPct(k.pInf)}</b> dos responsáveis têm renda informal. Mediana da renda familiar: <b>${k.medRenda == null ? '—' : 'R$ ' + fInt(k.medRenda)}</b>.`,
    regra: 'Tipo de renda do responsável (formal/informal). Mediana calculada apenas sobre rendas válidas (exclui valores vazios, inferiores a R$ ' + fInt(par.renda_familiar_minima_plausivel) + ' ou gravados como data).' });
  const bSem = bit(ds, 'sem_atualizacao'); let sem = 0, inc = 0; const bI = INCONSIST(ds);
  const porAl = new Map(); ds.alertas.filter(a => a.tipo === 'inconsistencia').forEach(a => porAl.set(a.bit, 0));
  for (const i of ds.rows()) { const a = ds.num.alertas[i]; if (a & (1 << bSem)) sem++; if (a & bI) { inc++; for (const b of porAl.keys()) if (a & (1 << b)) porAl.set(b, porAl.get(b) + 1); } }
  if (sem) out.push({ icone: 'atencao', titulo: 'Cadastros sem atualização', texto: `<b>${fInt(sem)}</b> cadastros (${fPct(sem / n)}) não são atualizados há mais de 12 meses (referência: ${fDia(ds.refDia)}).`,
    regra: `Data de atualização anterior a ${par.dias_sem_atualizacao} dias da data de referência da base (maior data de atualização).`, acao: { rotulo: 'Ver registros', fn: () => aplica('__alerta', bSem) } });
  if (inc) { const top = [...porAl].sort((a, b) => b[1] - a[1])[0];
    out.push({ icone: 'atencao', titulo: 'Inconsistências nos dados', texto: `<b>${fInt(inc)}</b> registros (${fPct(inc / n)}) têm ao menos uma inconsistência. Principal: <b>${ds.alertas[top[0]].rotulo}</b> (${fInt(top[1])}).`,
      regra: 'Regras de validação listadas na aba "Qualidade dos dados". Valores inválidos não são usados nos cálculos (renda, idade etc.), mas os registros são mantidos.', acao: { rotulo: 'Ver qualidade', rota: 'qualidade' } }); }
  return out;
}
