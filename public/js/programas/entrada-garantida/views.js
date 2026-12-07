// Abas do Entrada Garantida. Cada `build(ctx)` devolve { el, update } — update é chamado a cada mudança de filtro.
import { h, painel, botao, vazio, tabela, abreGaveta, baixaCSV } from '../../ui/dom.js';
import * as G from '../../ui/charts.js';
import { fInt, fPct, fNum, fBRL, fDia, mesCurto, mesLongo, median, mean, esc } from '../../core/format.js';
import { faixaKpis, painelDestaques, painelEvolucao, painelComparacaoAnual, painelRankingMunicipios, painelComposicao, barraComposicao } from './blocos.js';
import { kpis, porMunicipio, porEmpreendimento, porConstrutora, origemDestino, faixas, bit } from './analises.js';

const pagina = (...paineis) => {
  const el = h('div', { class: 'pagina' }); const ps = [];
  for (const x of paineis.flat()) { if (!x) continue; el.append(x.el); ps.push(x); }
  return { el, update() { ps.forEach(p => p.update()); } };
};
const grade = (cls, ...ps) => ({ el: h('div', { class: 'grade ' + cls }, ps.map(p => p.el)), update() { ps.forEach(p => p.update()); } });
const sempre = (el) => ({ el, update() {} });
const regBotao = ctx => botao('Ver registros', () => ctx.ir('registros'), 'pequeno');
const graf = () => h('div', { class: 'graf' });

/** Painel de barras de uma dimensão categórica com clique = filtro. */
function painelDimensao(ctx, { titulo, sub, chave, ordem = 'valor', colunas: asColunas = false, curtos = {}, cor, ajuda, altura = 220, ocultaNulos = false }) {
  const { ds } = ctx; const p = painel({ titulo, sub, acoes: regBotao(ctx), ajuda }); const area = graf(); p.corpo.append(area);
  p.draw = () => {
    const { itens, nulos } = faixas(ds, chave);
    let it = ordem === 'valor' ? [...itens].sort((a, b) => b.valor - a.valor) : itens;
    if (!ds.size) { area.replaceChildren(); return vazio(area, 'Nenhum registro para os filtros selecionados.'); }
    it = it.filter(i => i.valor > 0 || (ds.filters[chave] || new Set()).has(i.chave));
    const opts = { total: ds.size - nulos, selecionados: ds.filters[chave], onClick: d => ds.toggle(chave, d.chave), cor, rotulo: titulo };
    const dados = it.map(i => ({ ...i, curto: curtos[i.rotulo] }));
    asColunas ? G.colunas(area, dados, { ...opts, altura }) : G.barrasH(area, dados, opts);
    const nota = p.corpo.querySelector('.nota-nulos'); if (nota) nota.remove();
    if (nulos && !ocultaNulos) p.corpo.append(h('p', { class: 'nota nota-nulos' }, `${fInt(nulos)} registros (${fPct(nulos / ds.size)}) sem preenchimento neste campo — percentuais calculados sobre os preenchidos.`));
  };
  return p;
}

// =====================================================================================  INDICADORES
export function indicadores(ctx) {
  const { ds } = ctx; const k = faixaKpis(ctx);
  const faixaEt = painelDimensao(ctx, { titulo: 'Faixa etária do responsável', chave: 'faixa_etaria', ordem: 'dict', colunas: true, altura: 230,
    curtos: { 'Menor de 18 anos': '< 18', 'Entre 18 e 24 anos': '18–24', 'Entre 25 e 30 anos': '25–30', 'Entre 31 e 39 anos': '31–39', 'Entre 40 e 49 anos': '40–49', 'Entre 50 e 59 anos': '50–59', 'Maiores que 60': '60+' },
    ajuda: 'Campo <code>resp_faixa_etaria</code> da planilha, sem recálculo. Registros sem faixa (idade inválida) são informados abaixo do gráfico.' });
  const prio = painel({ titulo: 'Critérios de prioridade', sub: 'Aprovados que atendem a cada critério (um aprovado pode atender a vários)', acoes: regBotao(ctx),
    ajuda: 'Contagem de registros com <code>p1</code>…<code>p5</code> = SIM. Clique em uma barra para filtrar por aquele critério.' });
  const aP = graf(); prio.corpo.append(aP);
  prio.draw = () => {
    const defs = [['p_mulher', 'Responsável do sexo feminino'], ['p_menor', 'Menor de idade no grupo familiar'], ['p_deficiencia', 'Pessoa com deficiência'], ['p_pbf_bpc', 'Bolsa Família e/ou BPC'], ['p_risco', 'Área de risco']];
    const it = defs.map(([c, r]) => { const code = ds.codeOf(c, 'Sim'); const { counts } = ds.countBy(c); return { chave: c, rotulo: r, valor: counts[code] }; }).sort((a, b) => b.valor - a.valor);
    const sel = new Set(defs.filter(([c]) => (ds.filters[c] || new Set()).has(ds.codeOf(c, 'Sim'))).map(([c]) => c));
    G.barrasH(aP, it, { total: ds.size, selecionados: sel, onClick: d => { const code = ds.codeOf(d.chave, 'Sim'); ds.toggle(d.chave, code); }, rotulo: 'Critérios de prioridade' });
  };
  const nCrit = painel({ titulo: 'Quantidade de critérios atendidos', sub: 'Por aprovado', ajuda: 'Soma de p1…p5 = SIM por registro (0 a 5).' });
  const aN = graf(); nCrit.corpo.append(aN);
  nCrit.draw = () => {
    const c = new Float64Array(6); for (const i of ds.rows()) c[ds.num.n_criterios[i]]++;
    G.colunas(aN, Array.from(c, (v, i) => ({ chave: i, rotulo: i === 0 ? 'Nenhum critério' : `${i} critério${i > 1 ? 's' : ''}`, curto: String(i), valor: v })), { total: ds.size, altura: 200, rotulo: 'Quantidade de critérios' });
  };
  const renda = painelDimensao(ctx, { titulo: 'Faixa de renda', sub: 'Em salários mínimos, conforme planilha', chave: 'faixa_renda', ordem: 'dict', ajuda: 'Campo <code>faixa_renda</code>. A faixa "Sem renda" é informada exatamente como consta na base.' });
  return pagina(k, painelDestaques(ctx), grade('g2', painelEvolucao(ctx), painelComparacaoAnual(ctx)), grade('g2', faixaEt, prio), grade('g3', nCrit, renda, painelComposicao(ctx)));
}

// =====================================================================================  TERRITÓRIO
export function territorio(ctx) {
  const { ds } = ctx; let geo = null, modo = 'mun_emp';
  const porGeo = new Map(ds.municipios.map((m, i) => [m.geo_id, i]));
  const nomes = new Map(ds.municipios.map(m => [m.geo_id, m.nome]));
  const seg = h('div', { class: 'segmentado', role: 'group', 'aria-label': 'Base territorial' },
    [['mun_emp', 'Município do empreendimento'], ['mun_orig', 'Município de origem']].map(([k, r]) => h('button', { type: 'button', class: k === modo ? 'on' : '', onclick: e => { modo = k; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); mapaP.update(); rank.update(); } }, r)));
  const mapaP = painel({ titulo: 'Distribuição territorial dos aprovados', sub: 'Clique em um município para filtrar', acoes: seg,
    ajuda: 'Município do empreendimento = onde a unidade será entregue. Município de origem = residência do responsável no cadastro. Malha: IBGE via geodata-br (CC0). Os filtros do próprio recorte territorial não são aplicados ao realce, apenas ao valor.' });
  const aM = graf(); aM.style.minHeight = '380px'; mapaP.corpo.append(aM);
  mapaP.draw = async () => {
    if (!geo) { aM.innerHTML = '<div class="estado">Carregando malha geográfica…</div>'; try { geo = await fetch('geo/pe-municipios.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }); } catch (e) { aM.innerHTML = `<div class="estado erro">Não foi possível carregar a malha geográfica (geo/pe-municipios.json).</div>`; return; } }
    const { counts } = ds.countBy(modo); const v = new Map();
    ds.municipios.forEach((m, i) => { if (m.geo_id && counts[i]) v.set(m.geo_id, counts[i]); });
    const sel = new Set([...(ds.filters[modo] || [])].map(c => ds.municipios[c].geo_id));
    G.mapa(aM, geo, v, { altura: 380, selecionados: sel, nomes, onClick: id => ds.toggle(modo, porGeo.get(id)), rotuloMetrica: 'aprovados' });
  };
  const rank = painel({ titulo: 'Ranking de municípios', sub: 'Todos os municípios com aprovados' });
  const aR = graf(); aR.className = 'graf rolavel'; rank.corpo.append(aR);
  rank.draw = () => {
    const rk = ds.ranking(modo).filter(r => r.n > 0 || (ds.filters[modo] || new Set()).has(r.code));
    if (!rk.length) return vazio(aR);
    G.barrasH(aR, rk.map(r => ({ chave: r.code, rotulo: r.label, valor: r.n })), { total: ds.size, selecionados: ds.filters[modo], onClick: d => ds.toggle(modo, d.chave), altLinha: 24 });
  };

  // comparação entre municípios
  const comp = painel({ titulo: 'Comparação entre municípios', sub: 'Município do empreendimento · clique na linha para filtrar · clique no cabeçalho para ordenar', acoes: regBotao(ctx),
    ajuda: '<b>% prioridade</b>: registros com prioridade = SIM. <b>% obra concluída</b>: situação da unidade. <b>% moram no município</b>: município de origem = município do empreendimento. <b>Mediana de renda</b>: renda do grupo familiar válida.' });
  let tb = null;
  comp.draw = () => {
    const l = porMunicipio(ds, 'mun_emp');
    if (!l.length) return vazio(comp.corpo);
    const cols = [
      { chave: 'nome', rotulo: 'Município' }, { chave: 'n', rotulo: 'Aprovados', num: true, fmt: fInt },
      { chave: 'part', rotulo: '% do total', num: true, valor: r => r.n / ds.size, fmt: v => fPct(v) },
      { chave: 'pPrio', rotulo: '% prioridade', num: true, fmt: v => fPct(v) }, { chave: 'pMul', rotulo: '% mulheres', num: true, fmt: v => fPct(v) },
      { chave: 'pConc', rotulo: '% obra concluída', num: true, fmt: v => fPct(v) }, { chave: 'pLocal', rotulo: '% moram no município', num: true, fmt: v => fPct(v) },
      { chave: 'medRenda', rotulo: 'Mediana de renda', num: true, fmt: v => v == null ? '—' : fBRL(v) }];
    const mk = () => tabela({ colunas: cols, linhas: l, tamPagina: 12, busca: 'Buscar município…', textoBusca: r => r.nome, ordemInicial: { chave: 'n', dir: 'desc' },
      aoClicar: r => ds.toggle('mun_emp', r.cod), destaque: r => (ds.filters.mun_emp || new Set()).has(r.cod) });
    if (!tb) { tb = mk(); comp.corpo.append(tb.el); } else tb.linhas = l;
  };

  // origem x destino
  const od = painel({ titulo: 'Origem × destino', sub: 'Onde moram (linhas) × onde estão os empreendimentos (colunas) — 10 maiores de cada',
    ajuda: 'Cruza <code>cidade</code> (residência no cadastro) com <code>empreendimento_cidade</code>. Contorno âmbar = mesmo município. Mostra apenas os 10 maiores municípios de origem e de destino dentro dos filtros.' });
  const aO = graf(), notaO = h('p', { class: 'nota' }); od.corpo.append(aO, notaO);
  od.draw = () => {
    const r = origemDestino(ds, 10, 10);
    if (!r.comOrigem) return vazio(aO);
    G.matriz(aO, r.O.map(o => ds.municipios[o].nome), r.D.map(d => ds.municipios[d].nome), r.m, { destaque: (i, j) => r.O[i] === r.D[j] });
    notaO.textContent = `${fPct(r.local / r.comOrigem)} dos aprovados moram no mesmo município do empreendimento; ${fPct(1 - r.local / r.comOrigem)} vêm de outro município.`;
  };
  const fl = painel({ titulo: 'Maiores fluxos intermunicipais', sub: 'Pares origem → destino (municípios diferentes)' });
  const aF = graf(); fl.corpo.append(aF);
  fl.draw = () => {
    const r = origemDestino(ds); const top = r.fluxos.slice(0, 12);
    if (!top.length) return vazio(aF);
    G.barrasH(aF, top.map(f => ({ chave: f.o + '-' + f.d, rotulo: `${ds.municipios[f.o].nome} → ${ds.municipios[f.d].nome}`, valor: f.n })), { total: r.comOrigem, larguraRotulo: 250, onClick: d => { const [o, de] = d.chave.split('-').map(Number); ds.setFilter('mun_orig', new Set([o])); ds.setFilter('mun_emp', new Set([de])); } });
  };
  const bairros = painel({ titulo: 'Bairros de origem', sub: '15 bairros com mais aprovados (use o filtro de município para detalhar)', ajuda: 'Campo <code>bairro</code> do cadastro, padronizado em caixa de título. Bairros homônimos de municípios diferentes são somados — filtre o município de origem para evitar.' });
  const aB = graf(); bairros.corpo.append(aB);
  bairros.draw = () => {
    const rk = ds.ranking('bairro').filter(r => r.n > 0).slice(0, 15);
    if (!rk.length) return vazio(aB);
    G.barrasH(aB, rk.map(r => ({ chave: r.code, rotulo: r.label, valor: r.n })), { total: ds.size, selecionados: ds.filters.bairro, onClick: d => ds.toggle('bairro', d.chave), cor: G.COR.azulClaro });
  };
  return pagina(grade('g2m', mapaP, rank), comp, grade('g2', od, fl), bairros);
}

// =====================================================================================  BENEFICIÁRIOS
export function beneficiarios(ctx) {
  const { ds } = ctx;
  const sexIdade = painel({ titulo: 'Perfil etário por sexo do responsável', ajuda: 'Cruzamento de <code>resp_faixa_etaria</code> × <code>resp_sexo</code>.' });
  const aS = graf(); sexIdade.corpo.append(aS);
  sexIdade.draw = () => {
    const fe = ds.cat.faixa_etaria, sx = ds.cat.sexo, cur = { 'Menor de 18 anos': '< 18', 'Entre 18 e 24 anos': '18–24', 'Entre 25 e 30 anos': '25–30', 'Entre 31 e 39 anos': '31–39', 'Entre 40 e 49 anos': '40–49', 'Entre 50 e 59 anos': '50–59', 'Maiores que 60': '60+' };
    const cats = fe.dict.map(f => ({ rotulo: f, curto: cur[f] || f, partes: {} }));
    for (const i of ds.rows()) { const a = fe.codes[i], b = sx.codes[i]; if (a < 0 || b < 0) continue; const k = sx.dict[b]; cats[a].partes[k] = (cats[a].partes[k] || 0) + 1; }
    G.colunasEmpilhadas(aS, cats, [{ chave: 'Feminino', rotulo: 'Feminino', cor: G.COR.primaria }, { chave: 'Masculino', rotulo: 'Masculino', cor: G.COR.azulClaro }], { rotulo: 'Faixa etária por sexo' });
  };
  const hist = painel({ titulo: 'Distribuição da renda familiar', sub: 'Renda do grupo familiar, em R$ (faixas de R$ 100)', ajuda: 'Campo <code>renda_grupo_familiar</code>. Exclui valores vazios, inferiores a R$ 500 ou gravados como data na planilha (veja "Qualidade dos dados"). A linha tracejada indica a mediana.' });
  const aH = graf(), notaH = h('p', { class: 'nota' }); hist.corpo.append(aH, notaH);
  hist.draw = () => {
    const v = []; for (const i of ds.rows()) { const r = ds.num.renda_familiar[i]; if (!Number.isNaN(r)) v.push(r); }
    if (!v.length) return vazio(aH);
    const lo = Math.floor(Math.min(...v) / 100) * 100, hi = Math.ceil((Math.max(...v) + 1) / 100) * 100;
    const bins = d3.bin().domain([lo, hi]).thresholds(d3.range(lo + 100, hi, 100))(v).map(b => ({ x0: b.x0, x1: b.x1, n: b.length }));
    const med = median(v);
    G.histograma(aH, bins, { fmtX: x => fInt(x), marcas: [{ v: med, rotulo: 'mediana R$ ' + fInt(med) }] });
    notaH.textContent = `${fInt(v.length)} registros com renda válida (${fPct(v.length / ds.size)}) · mediana ${fBRL(med)} · média ${fBRL(mean(v))}.`;
  };
  const tipoRenda = painelDimensao(ctx, { titulo: 'Tipo de renda do responsável', chave: 'renda_tipo', ajuda: 'Campo <code>resp_renda_tipo</code>.' });
  const crit = painel({ titulo: 'Combinação de critérios de prioridade', sub: 'Quantos aprovados atendem a dois critérios ao mesmo tempo (diagonal = total do critério)', ajuda: 'Matriz 5×5 com contagem de registros em que ambos os critérios = SIM.' });
  const aC = graf(); crit.corpo.append(aC);
  crit.draw = () => {
    const defs = [['p_mulher', 'Mulher responsável'], ['p_menor', 'Menor de idade'], ['p_deficiencia', 'Deficiência'], ['p_pbf_bpc', 'PBF / BPC'], ['p_risco', 'Área de risco']];
    const s = defs.map(([c]) => ds.codeOf(c, 'Sim')), m = defs.map(() => defs.map(() => 0));
    for (const i of ds.rows()) for (let a = 0; a < 5; a++) { if (ds.cat[defs[a][0]].codes[i] !== s[a]) continue; for (let b = 0; b < 5; b++) if (ds.cat[defs[b][0]].codes[i] === s[b]) m[a][b]++; }
    G.matriz(aC, defs.map(d => d[1]), defs.map(d => d[1]), m, { destaque: (i, j) => i === j });
  };

  // moradia atual
  const mor = painel({ titulo: 'Moradia atual dos aprovados', sub: 'Bloco de condição de moradia — preenchido apenas em parte dos cadastros', ajuda: 'Campos <code>cond_*</code>. Esse bloco não é preenchido em todos os cadastros (veja a taxa de preenchimento na aba Qualidade). Todos os percentuais abaixo consideram somente quem respondeu.' });
  const corpoMor = h('div', { class: 'grade g3 interna' }); mor.corpo.append(corpoMor);
  mor.draw = () => {
    const { nulos } = ds.countBy('esgoto');
    const resp = ds.size - nulos;
    const dim = (k, rot) => { const { itens, nulos: nl } = faixas(ds, k); return { rot, itens: itens.filter(i => i.valor > 0), n: ds.size - nl }; };
    const bloco = (k, rot) => { const d = dim(k, rot); const a = graf(); const w = h('div', { class: 'mini' }, h('h4', null, rot, h('span', { class: 'n' }, ` n = ${fInt(d.n)}`)), a);
      setTimeout(() => d.itens.length && G.barrasH(a, d.itens.sort((x, y) => y.valor - x.valor), { total: d.n, altLinha: 22, larguraRotulo: 120 }), 0); return w; };
    corpoMor.replaceChildren(bloco('propriedade', 'Condição do imóvel'), bloco('construcao', 'Tipo de construção'), bloco('esgoto', 'Possui esgoto'),
      bloco('lixo', 'Coleta de lixo'), bloco('energia', 'Energia elétrica'), bloco('agua', 'Abastecimento de água'));
    mor.corpo.querySelector('.nota')?.remove();
    mor.corpo.append(h('p', { class: 'nota' }, `${fInt(resp)} de ${fInt(ds.size)} aprovados (${fPct(ds.size ? resp / ds.size : 0)}) responderam ao bloco de moradia.`));
  };
  // aluguel
  const alu = painel({ titulo: 'Comprometimento da renda com aluguel', sub: 'Aluguel ÷ renda familiar, entre quem paga aluguel e tem ambos os valores válidos', ajuda: 'Considera registros com <code>cond_valor_aluguel</code> &gt; 0 e renda familiar válida. Valores inválidos de aluguel (datas, negativos, &gt; R$ 5.000) são excluídos. Referência comum de "ônus excessivo": acima de 30% da renda.' });
  const aA = graf(), notaA = h('p', { class: 'nota' }); alu.corpo.append(aA, notaA);
  alu.draw = () => {
    const f = [0, 0, 0, 0], r = []; let tot = 0; const al = [];
    for (const i of ds.rows()) { const a = ds.num.aluguel[i], rf = ds.num.renda_familiar[i]; if (!(a > 0) || Number.isNaN(rf) || rf <= 0) continue; const p = a / rf; tot++; al.push(a); f[p < 0.15 ? 0 : p < 0.3 ? 1 : p < 0.5 ? 2 : 3]++; }
    if (!tot) return vazio(aA, 'Sem registros com aluguel e renda válidos para os filtros.');
    G.colunas(aA, [['Até 15%', '< 15%'], ['15% a 30%', '15–30%'], ['30% a 50%', '30–50%'], ['Mais de 50%', '> 50%']].map(([r, c], k) => ({ chave: k, rotulo: r, curto: c, valor: f[k], cor: k >= 2 ? G.COR.ambar : G.COR.azul })), { total: tot, altura: 200 });
    notaA.textContent = `n = ${fInt(tot)} · ${fPct((f[2] + f[3]) / tot)} comprometem mais de 30% da renda · aluguel mediano ${fBRL(median(al))}.`;
  };
  const ben = painel({ titulo: 'Benefícios recebidos', sub: 'Aprovados que declaram receber (entre os que responderam)', ajuda: 'Campos <code>cond_bpc</code>, <code>cond_bolsa_familia</code> e <code>cond_outro_beneficio</code>. "Outro benefício" é texto livre; foi classificado como "Não" quando a resposta é negativa (NÃO, NAO, NENHUM…) e "Sim" nos demais casos.' });
  const aBn = graf(); ben.corpo.append(aBn);
  ben.draw = () => {
    const it = [['bpc', 'BPC'], ['bolsa_familia', 'Bolsa Família'], ['outro_beneficio', 'Outro benefício'], ['adaptacao', 'Adaptação p/ deficiência']].map(([k, r]) => {
      const { counts, nulos } = ds.countBy(k); return { chave: k, rotulo: `${r} (n=${fInt(ds.size - nulos)})`, valor: counts[ds.codeOf(k, 'Sim')] || 0, base: ds.size - nulos }; });
    G.barrasH(aBn, it, { fmt: v => fInt(v), tooltip: d => `<b>${d.rotulo}</b><br>${fInt(d.valor)} (${fPct(d.base ? d.valor / d.base : 0)} dos que responderam)` });
  };
  return pagina(grade('g2', sexIdade, hist), grade('g2', tipoRenda, crit), mor, grade('g2', alu, ben));
}

// =====================================================================================  EMPREENDIMENTOS
export function empreendimentos(ctx) {
  const { ds } = ctx; const oferta = ds.meta.tem_oferta;
  const tab = painel({ titulo: 'Empreendimentos', sub: 'Clique na linha para abrir o detalhamento', acoes: [botao('Exportar CSV', () => exporta(), 'pequeno')],
    ajuda: '<b>% prioridade</b> e <b>% obra concluída</b> sobre os aprovados do empreendimento. <b>Sem atualização &gt;12m</b>: cadastros com última atualização há mais de 12 meses da data de referência.' + (oferta ? ' <b>Saldo</b> = unidades disponibilizadas − aprovados.' : '') });
  let tb = null, linhas = [];
  const cols = [
    { chave: 'nome', rotulo: 'Empreendimento' }, { chave: 'mun', rotulo: 'Município' }, { chave: 'construtora', rotulo: 'Construtora' },
    { chave: 'n', rotulo: 'Aprovados', num: true, fmt: fInt },
    ...(oferta ? [{ chave: 'oferta', rotulo: 'Unid. disponibilizadas', num: true, fmt: fInt }, { chave: 'saldo', rotulo: 'Saldo', num: true, fmt: fInt }] : []),
    { chave: 'pPrio', rotulo: '% prioridade', num: true, fmt: v => fPct(v) }, { chave: 'pConc', rotulo: '% obra concluída', num: true, fmt: v => fPct(v) },
    { chave: 'pSem', rotulo: 'Sem atualização >12m', num: true, fmt: v => fPct(v) }, { chave: 'fim', rotulo: 'Último cadastro', num: true, fmt: v => fDia(v) }];
  function exporta() { baixaCSV('empreendimentos.csv', ['id', 'empreendimento', 'municipio', 'construtora', 'aprovados', '%prioridade', '%obra concluida', '%sem atualizacao 12m', 'primeiro cadastro', 'ultimo cadastro'],
    linhas.map(r => [r.id, r.nome, r.mun, r.construtora, r.n, fNum(r.pPrio * 100, 1), fNum(r.pConc * 100, 1), fNum(r.pSem * 100, 1), fDia(r.ini), fDia(r.fim)])); }
  tab.draw = () => {
    linhas = porEmpreendimento(ds);
    if (!linhas.length) return vazio(tab.corpo);
    if (!tb) { tb = tabela({ colunas: cols, linhas, tamPagina: 12, busca: 'Buscar empreendimento, município ou construtora…', textoBusca: r => `${r.nome} ${r.mun} ${r.construtora} ${r.id}`, ordemInicial: { chave: 'n', dir: 'desc' },
      aoClicar: r => detalhe(ctx, r.cod), destaque: r => (ds.filters.emp || new Set()).has(r.cod) }); tab.corpo.append(tb.el); } else tb.linhas = linhas;
  };
  const cons = painel({ titulo: 'Construtoras', sub: '15 com mais aprovados · clique para filtrar', ajuda: 'Soma dos aprovados dos empreendimentos de cada construtora (<code>empreendimento_empresa</code>, nomes idênticos agrupados).' });
  const aC = graf(); cons.corpo.append(aC);
  cons.draw = () => {
    const l = porConstrutora(ds).sort((a, b) => b.n - a.n);
    if (!l.length) return vazio(aC);
    const t = l.slice(0, 15), tot = l.reduce((s, x) => s + x.n, 0);
    G.barrasH(aC, t.map(x => ({ chave: x.cod, rotulo: x.nome, valor: x.n, nEmps: x.nEmps })), { total: tot, larguraRotulo: 230, selecionados: ds.filters.construtora, onClick: d => ds.toggle('construtora', d.chave),
      tooltip: d => `<b>${d.rotulo}</b><br>${fInt(d.valor)} aprovados · ${fInt(d.nEmps)} empreendimento(s)` });
    cons.corpo.querySelector('.nota')?.remove();
    cons.corpo.append(h('p', { class: 'nota' }, `${fInt(l.length)} construtoras · as 5 maiores concentram ${fPct(l.slice(0, 5).reduce((s, x) => s + x.n, 0) / tot)} dos aprovados.`));
  };
  const obra = painel({ titulo: 'Situação da obra por município', sub: '12 municípios com mais aprovados', ajuda: 'Registros por município do empreendimento, separados pela situação da unidade (obra em andamento × concluída).' });
  const aOb = graf(); obra.corpo.append(aOb);
  obra.draw = () => {
    const cC = ds.codeOf('status_obra', 'Obra concluída'), cA = ds.codeOf('status_obra', 'Obra em andamento'), m = new Map();
    for (const i of ds.rows()) { const c = ds.cat.mun_emp.codes[i]; if (c < 0) continue; const o = m.get(c) || { a: 0, c: 0 }; ds.cat.status_obra.codes[i] === cC ? o.c++ : o.a++; m.set(c, o); }
    const l = [...m].sort((a, b) => (b[1].a + b[1].c) - (a[1].a + a[1].c)).slice(0, 12);
    if (!l.length) return vazio(aOb);
    G.empilhadasH(aOb, l.map(([c, o]) => ({ rotulo: ds.municipios[c].nome, partes: { a: o.a, c: o.c } })), [{ chave: 'a', rotulo: 'Obra em andamento', cor: G.COR.azulClaro }, { chave: 'c', rotulo: 'Obra concluída', cor: G.COR.primaria }]);
  };
  const leg = h('p', { class: 'nota' }, h('i', { class: 'sw', style: `background:${G.COR.azulClaro}` }), ' Obra em andamento   ', h('i', { class: 'sw', style: `background:${G.COR.primaria}` }), ' Obra concluída'); obra.corpo.append(leg);

  const atencao = painel({ titulo: 'Pontos de atenção', sub: 'Empreendimentos que merecem verificação (regras abaixo)', ajuda: '<b>Sem atualização:</b> empreendimentos com ≥ 20 aprovados e maior proporção de cadastros sem atualização há mais de 12 meses. <b>Inconsistências:</b> maior número de registros com ao menos uma inconsistência de dados. <b>Obra concluída:</b> maior número de aprovados vinculados a unidades com obra concluída.' });
  atencao.draw = () => {
    const l = porEmpreendimento(ds);
    const lista = (tit, arr, fmtV) => h('div', { class: 'atencao-col' }, h('h4', null, tit), arr.length ? h('ol', null, arr.map(r => h('li', null, h('button', { class: 'link', type: 'button', onclick: () => detalhe(ctx, r.cod) }, r.nome), h('span', { class: 'mut' }, ` · ${r.mun} · ${fmtV(r)}`)))) : h('p', { class: 'nota' }, 'Nenhum caso.'));
    atencao.corpo.replaceChildren(h('div', { class: 'grade g3 interna' },
      lista('Maior proporção sem atualização >12m', l.filter(r => r.n >= 20 && r.pSem > 0).sort((a, b) => b.pSem - a.pSem).slice(0, 6), r => `${fPct(r.pSem, 0)} de ${fInt(r.n)}`),
      lista('Mais registros com inconsistências', l.filter(r => r.inc > 0).sort((a, b) => b.inc - a.inc).slice(0, 6), r => `${fInt(r.inc)} de ${fInt(r.n)}`),
      lista('Mais aprovados em obra concluída', l.filter(r => r.conc > 0).sort((a, b) => b.conc - a.conc).slice(0, 6), r => `${fInt(r.conc)} de ${fInt(r.n)}`)));
  };
  return pagina(tab, grade('g2', cons, obra), atencao);
}

function detalhe(ctx, cod) {
  const { ds } = ctx; const e = ds.empreendimentos[cod];
  // estatísticas do empreendimento SEM os demais filtros: visão completa do empreendimento
  const idx = []; for (let i = 0; i < ds.n; i++) if (ds.cat.emp.codes[i] === cod) idx.push(i);
  const cnt = (k, lab) => { const c = ds.codeOf(k, lab); return idx.filter(i => ds.cat[k].codes[i] === c).length; };
  const n = idx.length, corpo = h('div', { class: 'detalhe' });
  const m = new Map(); idx.forEach(i => { const k = ds.cat.mes_cad.dict[ds.cat.mes_cad.codes[i]]; m.set(k, (m.get(k) || 0) + 1); });
  const meses = [...m].sort((a, b) => a[0].localeCompare(b[0]));
  const rendas = idx.map(i => ds.num.renda_familiar[i]).filter(Number.isFinite);
  corpo.append(
    h('p', { class: 'sub' }, `${ds.municipios[e.mun].nome} · ${e.construtora >= 0 ? ds.dims.construtoras[e.construtora] : '—'} · código ${e.id}`),
    h('p', { class: 'nota' }, 'Resumo completo do empreendimento, independente dos filtros ativos.'),
    h('div', { class: 'kpis mini' }, [['Aprovados', fInt(n)], ['Prioridade', fPct(n ? cnt('prioridade', 'Sim') / n : null)], ['Obra concluída', fPct(n ? cnt('status_obra', 'Obra concluída') / n : null)], ['Mediana renda', rendas.length ? fBRL(median(rendas)) : '—']]
      .map(([r, v]) => h('div', { class: 'kpi' }, h('div', { class: 'kpi-rot' }, r), h('div', { class: 'kpi-val' }, v)))),
    ...(e.oferta != null ? [h('p', null, `Unidades disponibilizadas: ${fInt(e.oferta)} · saldo: ${fInt(e.oferta - n)}`)] : []),
    barraComposicao(['Entre 18 e 24 anos', 'Entre 25 e 30 anos', 'Entre 31 e 39 anos', 'Entre 40 e 49 anos', 'Entre 50 e 59 anos'].map((f, k) => ({ rotulo: f.replace('Entre ', '').replace(' anos', ''), valor: cnt('faixa_etaria', f), cor: G.COR.seq[k + 1] || G.COR.primaria })), 'Faixa etária (18 a 59 anos)'),
    h('h4', null, 'Cadastros por mês'));
  const g = graf(); corpo.append(g);
  corpo.append(h('div', { class: 'acoes' }, botao('Filtrar por este empreendimento', () => { ds.setFilter('emp', new Set([cod])); document.querySelector('.gaveta .btn-icone')?.click(); }),
    botao('Ver registros', () => { ds.setFilter('emp', new Set([cod])); document.querySelector('.gaveta .btn-icone')?.click(); ctx.ir('registros'); }, 'primario')));
  abreGaveta(e.nome, corpo);
  if (meses.length) G.linhas(g, meses.map(x => mesCurto(x[0])), [{ nome: 'Aprovados', cor: G.COR.primaria, valores: meses.map(x => x[1]) }], { area: true, altura: 180 });
}

// =====================================================================================  QUALIDADE
export function qualidade(ctx) {
  const { ds } = ctx;
  const regras = painel({ titulo: 'Regras de validação', sub: 'Inconsistências corrigem/excluem o valor do cálculo; situações são pontos de atenção. Nenhum registro é removido.', ajuda: 'Cada regra é aplicada na carga dos dados (etl/programas/entrada_garantida.py) e os parâmetros ficam em etl/config/entrada-garantida.json. A contagem abaixo respeita os filtros ativos.' });
  let tb = null;
  regras.draw = () => {
    const l = ds.alertas.map(a => { let n = 0; for (const i of ds.rows()) if (ds.num.alertas[i] & (1 << a.bit)) n++; return { ...a, n, p: ds.size ? n / ds.size : 0 }; });
    const cols = [{ chave: 'rotulo', rotulo: 'Regra' }, { chave: 'tipo', rotulo: 'Tipo', fmt: v => v === 'inconsistencia' ? 'Inconsistência' : 'Situação' }, { chave: 'n', rotulo: 'Registros', num: true, fmt: fInt },
      { chave: 'p', rotulo: '% dos filtrados', num: true, fmt: v => fPct(v) }, { chave: 'descricao', rotulo: 'Como é identificado' }];
    if (!tb) { tb = tabela({ colunas: cols, linhas: l, tamPagina: 20, ordemInicial: { chave: 'n', dir: 'desc' }, aoClicar: r => { ds.setAlertaFiltro(new Set([r.bit])); ctx.ir('registros'); } }); regras.corpo.append(tb.el, h('p', { class: 'nota' }, 'Clique em uma regra para ver os registros correspondentes.')); }
    else tb.linhas = l;
  };
  const completude = painel({ titulo: 'Preenchimento dos campos', sub: '% de registros com valor, dentro dos filtros', ajuda: 'Campos vazios por tipo de formulário: o bloco de moradia (<code>cond_*</code>) não consta em todos os cadastros.' });
  const aCp = graf(); completude.corpo.append(aCp);
  completude.draw = () => {
    if (!ds.size) return vazio(aCp);
    const campos = [['propriedade', 'Condição do imóvel'], ['esgoto', 'Esgoto'], ['procedencia', 'Procedência (urbana/rural)'], ['construcao', 'Tipo de construção'], ['outro_beneficio', 'Outro benefício'], ['renda_tipo_conj', 'Tipo de renda do cônjuge'], ['faixa_etaria', 'Faixa etária'], ['bairro', 'Bairro']];
    const it = campos.map(([k, r]) => ({ chave: k, rotulo: r, valor: 1 - ds.countBy(k).nulos / ds.size }));
    const num = [['renda_familiar', 'Renda familiar válida'], ['renda_comprovada', 'Renda comprovada válida'], ['aluguel', 'Valor do aluguel'], ['idade', 'Idade válida']].map(([k, r]) => { let v = 0; for (const i of ds.rows()) if (!Number.isNaN(ds.num[k][i])) v++; return { chave: k, rotulo: r, valor: v / ds.size }; });
    G.barrasH(aCp, [...it, ...num].sort((a, b) => a.valor - b.valor), { fmt: v => fPct(v, 0), cor: G.COR.azul, tooltip: d => `<b>${d.rotulo}</b><br>${fPct(d.valor)} preenchido` });
  };
  const serie = painel({ titulo: 'Preenchimento do bloco de moradia por mês de cadastro', sub: '% dos cadastros do mês com resposta sobre esgoto', ajuda: 'Mostra quando o formulário deixou de coletar o bloco de moradia na maior parte dos cadastros — relevante para interpretar os indicadores de moradia atual.' });
  const aSr = graf(); serie.corpo.append(aSr);
  serie.draw = () => {
    const tot = new Map(), com = new Map(), { dict, codes } = ds.cat.mes_cad;
    for (const i of ds.rows()) { const k = dict[codes[i]]; tot.set(k, (tot.get(k) || 0) + 1); if (ds.cat.esgoto.codes[i] >= 0) com.set(k, (com.get(k) || 0) + 1); }
    const ms = [...tot.keys()].sort(); if (!ms.length) return vazio(aSr);
    G.linhas(aSr, ms.map(mesCurto), [{ nome: 'Preenchido', cor: G.COR.primaria, valores: ms.map(k => (com.get(k) || 0) / tot.get(k) * 100) }], { fmt: v => fNum(v, 0) + '%', altura: 220, marcarExtremos: false, rotuloTip: i => mesLongo(ms[i]) });
  };
  const nota = painel({ titulo: 'Notas de conferência com a fonte', classe: 'notas' });
  const f = ds.meta.fonte, pe = ds.meta.periodo;
  nota.draw = () => nota.corpo.replaceChildren(h('ul', { class: 'notas-lista' },
    h('li', null, `Arquivo de origem: ${f.arquivo} — ${fInt(f.linhas_lidas)} linhas e ${f.colunas} colunas lidas, ${fInt(ds.n)} registros carregados (nenhum descartado). Processado em ${new Date(f.processado_em).toLocaleString('pt-BR')}.`),
    h('li', null, `Cadastros de ${fDia(Date.UTC(+pe.cadastro_min.slice(0, 4), +pe.cadastro_min.slice(5, 7) - 1, +pe.cadastro_min.slice(8)) / 864e5)} a ${fDia(Date.UTC(+pe.cadastro_max.slice(0, 4), +pe.cadastro_max.slice(5, 7) - 1, +pe.cadastro_max.slice(8)) / 864e5)}; data de referência da base (maior atualização): ${fDia(ds.refDia)}.`),
    h('li', null, 'Todos os registros da planilha têm "Validação da CEHAB" = Aprovado com Subsídio; por isso o total de aprovados é o total de registros.'),
    h('li', null, 'Renda gravada como data: valores de renda que o Excel converteu automaticamente em data (ex.: digitação com ponto/vírgula) não são recuperáveis com segurança e ficam fora dos cálculos de renda. Recomenda-se corrigir na origem.'),
    h('li', null, 'Município de origem e empreendimentos: nomes são padronizados (acentos e caixa) sem alterar o sentido. São Caetano na planilha corresponde a "São Caitano" na malha do IBGE.'),
    h('li', null, 'Dados pessoais (nome, CPF, endereço, CEP) não são carregados no sistema; o registro é identificado pelo ID do cadastro.'),
    h('li', null, 'Indicadores do BI não presentes na planilha (ex.: unidades disponibilizadas/disponíveis) não são exibidos, a menos que o arquivo dados/entrada-garantida/oferta_unidades.csv seja fornecido.'),
    h('li', null, 'Subsídio estimado = aprovados × R$ 20.000, valor derivado do BI atual (R$ 612.200.000 ÷ 30.610). Confirmar o valor unitário em etl/config/entrada-garantida.json.')));
  return pagina(regras, grade('g2', completude, serie), nota);
}

// =====================================================================================  REGISTROS
export function registros(ctx) {
  const { ds } = ctx;
  const bus = h('input', { type: 'search', placeholder: 'Buscar por ID do cadastro…', 'aria-label': 'Buscar por ID', oninput: e => { clearTimeout(bus._t); bus._t = setTimeout(() => ds.setBusca(e.target.value.replace(/\D/g, '')), 250); } });
  const p = painel({ titulo: 'Registros', sub: 'Registros que compõem os indicadores filtrados · clique em uma linha para ver todos os campos', acoes: [bus, botao('Exportar CSV', () => exporta(), 'pequeno')] });
  let tb = null, lista = [];
  const C = ds.cat, N = ds.num;
  const val = (k, i) => { const c = C[k].codes[i]; return c < 0 ? null : C[k].dict[c]; };
  const cols = [
    { chave: 'id', rotulo: 'ID', num: true, valor: i => N.id[i], fmt: v => v },
    { chave: 'dc', rotulo: 'Cadastro', valor: i => N.dia_cadastro[i], fmt: fDia }, { chave: 'da', rotulo: 'Atualização', valor: i => N.dia_atualizacao[i], fmt: fDia },
    { chave: 'mun', rotulo: 'Município (emp.)', valor: i => val('mun_emp', i) }, { chave: 'emp', rotulo: 'Empreendimento', valor: i => val('emp', i) },
    { chave: 'org', rotulo: 'Município de origem', valor: i => val('mun_orig', i) }, { chave: 'fe', rotulo: 'Faixa etária', valor: i => val('faixa_etaria', i) },
    { chave: 'sx', rotulo: 'Sexo', valor: i => val('sexo', i) }, { chave: 'rf', rotulo: 'Renda familiar', num: true, valor: i => N.renda_familiar[i], fmt: v => Number.isNaN(v) ? '—' : fBRL(v) },
    { chave: 'pr', rotulo: 'Critérios', num: true, valor: i => N.n_criterios[i], fmt: v => v },
    { chave: 'ob', rotulo: 'Obra', valor: i => val('status_obra', i) },
    { chave: 'al', rotulo: 'Alertas', num: true, valor: i => ds.alertasDoRegistro(i).length, html: (v) => v ? `<span class="tag warn">${v}</span>` : '' }];
  p.draw = () => {
    lista = Array.from(ds.rows());
    p.cab.querySelector('.sub').textContent = `${fInt(lista.length)} registros · clique em uma linha para ver todos os campos`;
    if (!tb) { tb = tabela({ colunas: cols, linhas: lista, tamPagina: 20, ordemInicial: { chave: 'dc', dir: 'desc' }, aoClicar: i => ficha(ctx, i) }); p.corpo.append(tb.el); } else tb.linhas = lista;
  };
  function exporta() {
    const campos = ['id', 'data_cadastro', 'data_atualizacao', 'municipio_empreendimento', 'empreendimento', 'construtora', 'municipio_origem', 'bairro', 'faixa_etaria', 'sexo', 'faixa_renda', 'renda_familiar', 'prioridade', 'n_criterios', 'situacao_obra', 'alertas'];
    baixaCSV('registros_filtrados.csv', campos, lista.map(i => [N.id[i], fDia(N.dia_cadastro[i]), fDia(N.dia_atualizacao[i]), val('mun_emp', i), val('emp', i), val('construtora', i), val('mun_orig', i), val('bairro', i), val('faixa_etaria', i), val('sexo', i), val('faixa_renda', i), Number.isNaN(N.renda_familiar[i]) ? '' : N.renda_familiar[i], val('prioridade', i), N.n_criterios[i], val('status_obra', i), ds.alertasDoRegistro(i).map(a => a.rotulo).join(' | ')]));
  }
  return pagina(p);
}

function ficha(ctx, i) {
  const { ds } = ctx, C = ds.cat, N = ds.num;
  const v = k => { const c = C[k].codes[i]; return c < 0 ? '—' : C[k].dict[c]; };
  const nv = (k, f = x => fInt(x)) => Number.isNaN(N[k][i]) ? '—' : f(N[k][i]);
  const sec = (t, linhas) => h('section', { class: 'ficha-sec' }, h('h4', null, t), h('dl', null, linhas.flatMap(([r, x]) => [h('dt', null, r), h('dd', null, x)])));
  const al = ds.alertasDoRegistro(i), an = ds.anomalias.get(i) || [];
  const corpo = h('div', { class: 'ficha' },
    al.length ? h('div', { class: 'ficha-alertas' }, h('h4', null, 'Alertas'), h('ul', null, al.map(a => { const o = an.filter(x => x.cod === a.codigo).map(x => `${x.campo}: ${x.valor ?? 'vazio'}`).join('; ');
      return h('li', null, h('b', null, a.rotulo), o ? h('span', { class: 'mut' }, ` — valor original → ${o}`) : null); }))) : h('p', { class: 'nota' }, 'Nenhum alerta de qualidade neste registro.'),
    sec('Cadastro', [['ID', N.id[i]], ['Cadastro', fDia(N.dia_cadastro[i])], ['Última atualização', fDia(N.dia_atualizacao[i])], ['Formulário', v('status_form')], ['Análise de crédito aprovada', v('credito')], ['Validação CEHAB', v('validacao')]]),
    sec('Empreendimento', [['Empreendimento', v('emp')], ['Município', v('mun_emp')], ['Construtora', v('construtora')], ['Situação da obra', v('status_obra')]]),
    sec('Responsável', [['Faixa etária', v('faixa_etaria')], ['Idade (válida)', nv('idade')], ['Sexo', v('sexo')], ['Tipo de renda', v('renda_tipo')], ['Renda do cônjuge', v('renda_tipo_conj')], ['Faixa de renda', v('faixa_renda')], ['Renda familiar (válida)', nv('renda_familiar', fBRL)], ['Renda comprovada (válida)', nv('renda_comprovada', fBRL)]]),
    sec('Prioridade', [['Atende prioridade', v('prioridade')], ['Área de risco', v('p_risco')], ['Responsável mulher', v('p_mulher')], ['Deficiência', v('p_deficiencia')], ['PBF / BPC', v('p_pbf_bpc')], ['Menor de idade', v('p_menor')]]),
    sec('Moradia atual', [['Município de origem', v('mun_orig')], ['Bairro', v('bairro')], ['Condição do imóvel', v('propriedade')], ['Procedência', v('procedencia')], ['Aluguel', nv('aluguel', fBRL)], ['Quartos / cômodos', `${nv('quartos')} / ${nv('comodos')}`], ['Construção', v('construcao')], ['Energia', v('energia')], ['Água', v('agua')], ['Esgoto', v('esgoto')], ['Coleta de lixo', v('lixo')]]));
  abreGaveta('Registro ' + N.id[i], corpo);
}
