// Blocos reutilizáveis (usados na Visão Geral e na página do programa).
import { h, painel, botao, vazio } from '../../ui/dom.js';
import * as G from '../../ui/charts.js';
import { fInt, fPct, fBRL, fBRLmi, fNum, mesCurto, mesLongo } from '../../core/format.js';
import { kpis, destaques, faixas } from './analises.js';

const SVG_ICON = {
  territorio: 'M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5z',
  tendencia: 'M3 17l6-6 4 4 8-8v5h2V3h-9v2h5l-6 6-4-4-8 8z',
  pico: 'M3 20h18v-2H3v2zm2-4h3V9H5v7zm5 0h3V4h-3v12zm5 0h3v-5h-3v5z',
  obra: 'M3 21h18v-2H3v2zM5 19V9l7-5 7 5v10h-5v-5h-4v5H5z',
  prioridade: 'M12 17.3l6.2 3.7-1.6-7L22 9.2l-7.2-.6L12 2 9.2 8.6 2 9.2l5.4 4.8-1.6 7z',
  fluxo: 'M4 12l4-4v3h8V8l4 4-4 4v-3H8v3l-4-4z',
  renda: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15v1h-2v-1.1c-1.2-.2-2-.9-2.1-2H11c.1.4.5.7 1.2.7.8 0 1.3-.3 1.3-.8 0-.6-.4-.8-1.5-1.1-1.4-.4-2.6-.9-2.6-2.3 0-1 .8-1.8 2-2V7h2v1.1c1 .2 1.8.9 1.9 1.9H13.3c-.1-.4-.5-.6-1.1-.6-.7 0-1.1.3-1.1.7 0 .5.4.7 1.6 1 1.4.4 2.5.9 2.5 2.3 0 1.1-.8 1.9-2.1 2.1z',
  atencao: 'M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z',
};
export const icone = n => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="${SVG_ICON[n] || SVG_ICON.pico}"/></svg>`;

export function faixaKpis(ctx) {
  const { ds } = ctx;
  const el = h('div', { class: 'kpis', role: 'list' });
  function draw() {
    const k = kpis(ds), tot = ds.n, par = ds.meta.parametros;
    const cel = (rot, val, sub, dica) => h('div', { class: 'kpi', role: 'listitem', title: dica || null },
      h('div', { class: 'kpi-rot' }, rot), h('div', { class: 'kpi-val' }, val), h('div', { class: 'kpi-sub' }, sub || ' '));
    const itens = [
      cel('Aprovados', fInt(k.n), ds.size === tot ? 'base completa' : `${fPct(k.n / tot)} da base`),
      cel('Subsídio estimado', fBRLmi(k.subsidio), `${fInt(k.n)} × ${fBRL(par.subsidio_unitario)}`, par.subsidio_origem),
      cel('Municípios', fInt(k.municipios), 'com empreendimento'),
      cel('Empreendimentos', fInt(k.empreendimentos), `${fInt(k.construtoras)} construtoras`),
      cel('Obra concluída', fPct(k.pConc, 1), `${fInt(k.conc)} aprovados`),
      cel('Atendem prioridade', fPct(k.pPrio, 1), `${fInt(k.prio)} aprovados`),
      cel('Mulheres responsáveis', fPct(k.pMul, 1), `${fInt(k.mul)} aprovados`),
    ];
    if (k.oferta != null) itens.splice(1, 0, cel('Unidades disponibilizadas', fInt(k.oferta), `saldo: ${fInt(k.saldo)}`, 'Fonte: oferta_unidades.csv'));
    el.replaceChildren(...itens);
  }
  return { el, update: draw, draw };
}

export function painelDestaques(ctx) {
  const p = painel({ titulo: 'Destaques automáticos', sub: 'Gerados por regras e cálculos sobre os filtros atuais. Cada item informa a regra aplicada.', classe: 'destaques' });
  p.draw = () => {
    const lista = destaques(ctx.ds, ctx.aplicaEIr);
    if (!lista.length) return vazio(p.corpo);
    p.corpo.replaceChildren(h('ul', { class: 'destaques-lista' }, lista.map(d => h('li', null,
      h('span', { class: 'ic ' + (d.icone === 'atencao' ? 'warn' : ''), html: icone(d.icone) }),
      h('div', null, h('h4', null, d.titulo), h('p', { html: d.texto }),
        h('div', { class: 'li-acoes' },
          d.acao ? h('button', { class: 'link', type: 'button', onclick: () => d.acao.fn ? d.acao.fn() : ctx.ir(d.acao.rota) }, d.acao.rotulo + ' →') : null,
          h('details', { class: 'regra' }, h('summary', null, 'Regra'), h('p', null, d.regra))))))));
  };
  return p;
}

export function painelEvolucao(ctx, { comparativo = false } = {}) {
  const { ds } = ctx; let modo = 'mensal';
  const sel = h('div', { class: 'segmentado', role: 'group', 'aria-label': 'Tipo de série' },
    ['mensal', 'acumulado'].map(m => h('button', { type: 'button', class: m === modo ? 'on' : '', onclick: e => { modo = m; sel.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); p.update(); } }, m === 'mensal' ? 'Mensal' : 'Acumulado')));
  const p = painel({ titulo: 'Evolução dos cadastros aprovados', sub: 'Por data de cadastro', acoes: sel,
    ajuda: 'Contagem de registros por mês de <code>data_cadastro</code>. Acumulado = soma progressiva dos meses exibidos. O mês da data de referência da base está em curso e aparece tracejado (parcial).' });
  const area = h('div', { class: 'graf' }); p.corpo.append(area);
  p.draw = () => {
    const s = ds.mensal(); let acc = 0;
    const vals = s.map(x => modo === 'mensal' ? x.n : (acc += x.n));
    if (!ds.size) { area.innerHTML = '<div class="estado">Nenhum registro para os filtros selecionados.</div>'; return; }
    if (area.querySelector('.estado')) area.replaceChildren();
    const refMes = ds.meta.periodo.data_referencia.slice(0, 7), pIdx = s.findIndex(x => x.mes === refMes);
    G.linhas(area, s.map(x => mesCurto(x.mes)), [{ nome: modo === 'mensal' ? 'Aprovados' : 'Acumulado', cor: G.COR.primaria, valores: vals }],
      { area: true, altura: 260, rotulo: 'Evolução mensal dos cadastros', parcialIdx: pIdx >= 0 ? pIdx : null, rotuloTip: i => mesLongo(s[i].mes) + (i === pIdx ? ' (mês em curso, parcial)' : '') });
  };
  return p;
}

export function painelComparacaoAnual(ctx) {
  const { ds } = ctx;
  const p = painel({ titulo: 'Comparação entre anos', sub: 'Cadastros por mês do ano, uma linha por ano',
    ajuda: 'Mesmo mês em anos diferentes. O ano corrente (e 2023, iniciado em julho) aparecem parciais; meses sem dado ficam em branco.' });
  const area = h('div', { class: 'graf' }); p.corpo.append(area);
  p.draw = () => {
    const s = ds.mensal(), anos = [...new Set(s.map(x => x.mes.slice(0, 4)))];
    const cores = ['#9aa5b4', G.COR.azulClaro, G.COR.azul, G.COR.primaria, G.COR.ambar];
    const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const refMes = ds.meta.periodo.data_referencia.slice(0, 7);
    const series = anos.map((a, k) => ({ nome: a, cor: cores[(k + cores.length - anos.length) % cores.length],
      valores: meses.map((_, m) => { const x = s.find(y => y.mes === `${a}-${String(m + 1).padStart(2, '0')}`); return x && x.mes <= refMes && x.mes < refMes ? x.n : null; }) }));
    if (!ds.size) { area.innerHTML = '<div class="estado">Nenhum registro para os filtros selecionados.</div>'; return; }
    if (area.querySelector('.estado')) area.replaceChildren();
    G.linhas(area, meses, series, { altura: 260, marcarExtremos: false, tickCada: 1, rotulo: 'Comparação anual' });
  };
  return p;
}

export function painelRankingMunicipios(ctx, { n = 10, chave = 'mun_emp', titulo = 'Municípios com mais aprovados', sub = 'Município do empreendimento · clique para filtrar' } = {}) {
  const { ds } = ctx;
  const p = painel({ titulo, sub, acoes: botao('Ver registros', () => ctx.ir('registros'), 'pequeno') });
  const area = h('div', { class: 'graf' }); p.corpo.append(area);
  p.draw = () => {
    const rk = ds.ranking(chave).filter(r => r.n > 0);
    if (!rk.length) return vazio(p.corpo);
    if (!area.isConnected) p.corpo.replaceChildren(area);
    G.barrasH(area, rk.slice(0, n).map(r => ({ chave: r.code, rotulo: r.label, valor: r.n })), { total: ds.size, selecionados: ds.filters[chave], onClick: d => ds.toggle(chave, d.chave), rotulo: titulo });
  };
  return p;
}

/** Composição em barra única de 100%: partes [{rotulo,valor,cor}] */
export function barraComposicao(partes, rotulo) {
  const tot = partes.reduce((s, x) => s + x.valor, 0);
  if (!tot) return h('div', { class: 'estado' }, 'Sem dados.');
  return h('div', { class: 'comp' }, h('div', { class: 'comp-titulo' }, rotulo),
    h('div', { class: 'comp-barra', role: 'img', 'aria-label': rotulo + ': ' + partes.map(p => `${p.rotulo} ${fPct(p.valor / tot)}`).join(', ') },
      partes.map(p => h('span', { style: `flex:${p.valor};background:${p.cor}`, title: `${p.rotulo}: ${fInt(p.valor)}` }))),
    h('div', { class: 'comp-leg' }, partes.map(p => h('span', null, h('i', { style: `background:${p.cor}` }), `${p.rotulo} `, h('b', null, fPct(p.valor / tot)), ` (${fInt(p.valor)})`))));
}

export function painelComposicao(ctx) {
  const { ds } = ctx;
  const p = painel({ titulo: 'Composição dos aprovados', sub: 'Proporções dentro dos filtros atuais' });
  p.draw = () => {
    const c = (k, rot) => { const { itens } = faixas(ds, k); return itens.filter(i => i.valor > 0).map(i => ({ rotulo: i.rotulo, valor: i.valor, cor: rot[i.rotulo] || G.COR.cinza })); };
    p.corpo.replaceChildren(
      barraComposicao(c('status_obra', { 'Obra em andamento': G.COR.azulClaro, 'Obra concluída': G.COR.primaria }), 'Situação da obra da unidade'),
      barraComposicao(c('prioridade', { 'Sim': G.COR.primaria, 'Não': G.COR.azulClaro }), 'Atende a algum critério de prioridade'),
      barraComposicao(c('renda_tipo', { 'Formal': G.COR.primaria, 'Informal': G.COR.azulClaro }), 'Tipo de renda do responsável'),
      barraComposicao(c('sexo', { 'Feminino': G.COR.primaria, 'Masculino': G.COR.azulClaro }), 'Sexo do responsável'));
  };
  return p;
}
