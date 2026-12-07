// Gráficos em SVG (d3). Cada função recebe um contêiner e redesenha quando ele muda de largura.
import { fInt, fPct, trunc } from '../core/format.js';
import { tip } from './dom.js';

export const COR = {
  primaria: '#14365d', azul: '#2e6cb0', azulClaro: '#9dbbdd', azulPalido: '#dbe6f3',
  ambar: '#c9921a', verde: '#2f8a5b', vermelho: '#b8412f', cinza: '#8a94a3', cinzaClaro: '#e3e7ed', texto: '#1c2733',
  seq: ['#e8eff8', '#c3d6ec', '#93b5dc', '#5a8cc4', '#2e6cb0', '#14365d'],
};
const SVGNS = 'http://www.w3.org/2000/svg';

export function monta(el, desenha) {
  el.__desenha = desenha;
  if (!el.__ro) {
    el.__ro = new ResizeObserver(() => {
      const w = Math.floor(el.clientWidth);
      if (w && w !== el.__w) { el.__w = w; el.__desenha(w); }
    });
    el.__ro.observe(el);
  }
  const w = Math.floor(el.clientWidth);
  el.__w = w;
  if (w) desenha(w);
}
const svgBase = (el, w, hgt, rotulo) => {
  el.replaceChildren();
  return d3.select(el).append('svg').attr('width', w).attr('height', hgt).attr('viewBox', `0 0 ${w} ${hgt}`)
    .attr('role', 'img').attr('aria-label', rotulo || 'gráfico');
};
/** Ajusta o texto à largura disponível medindo o SVG (fallback: truncamento por caracteres). */
function cabe(sel, maxW) {
  sel.each(function () {
    const n = this; let t = n.textContent;
    if (!n.getComputedTextLength || n.getComputedTextLength() === 0) return;
    while (t.length > 1 && n.getComputedTextLength() > maxW) { t = t.slice(0, -1); n.textContent = t.trimEnd() + '…'; }
  });
}
const showTip = (html) => (ev) => tip.show(html, ev);

/** Ranking / distribuição horizontal. itens: [{chave,rotulo,valor,extra?}] */
export function barrasH(el, itens, { total, onClick, selecionados, cor = COR.azul, fmt = fInt, rotulo = 'gráfico de barras', larguraRotulo, altLinha = 26, tooltip } = {}) {
  monta(el, w => {
    const lr = larguraRotulo || Math.min(Math.round(w * 0.42), 230);
    const mR = 112, H = itens.length * altLinha + 4;
    const svg = svgBase(el, w, Math.max(H, 30), rotulo);
    const max = d3.max(itens, d => d.valor) || 1;
    const x = d3.scaleLinear().domain([0, max]).range([0, Math.max(10, w - lr - mR)]);
    const sel = selecionados && selecionados.size ? selecionados : null;
    itens.forEach((d, i) => {
      const y = i * altLinha + 2;
      const ativo = !sel || sel.has(d.chave);
      const g = svg.append('g').attr('transform', `translate(0,${y})`).style('cursor', onClick ? 'pointer' : 'default')
        .attr('tabindex', onClick ? 0 : null).attr('role', onClick ? 'button' : null).attr('aria-label', `${d.rotulo}: ${fmt(d.valor)}`);
      g.append('rect').attr('x', 0).attr('y', 0).attr('width', w).attr('height', altLinha - 2).attr('fill', 'transparent').attr('class', 'hit');
      cabe(g.append('text').attr('x', lr - 8).attr('y', (altLinha - 2) / 2).attr('dy', '0.34em').attr('text-anchor', 'end')
        .attr('class', 'lbl').attr('opacity', ativo ? 1 : 0.5).text(d.rotulo), lr - 12);
      g.append('rect').attr('x', lr).attr('y', 3).attr('height', altLinha - 8).attr('width', Math.max(d.valor > 0 ? 1 : 0, x(d.valor)))
        .attr('fill', d.cor || cor).attr('opacity', ativo ? 1 : 0.35);
      const pct = total ? ` · ${fPct(d.valor / total)}` : '';
      g.append('text').attr('x', lr + x(d.valor) + 6).attr('y', (altLinha - 2) / 2).attr('dy', '0.34em').attr('class', 'val')
        .text(fmt(d.valor) + pct);
      g.on('mousemove', ev => tip.show(tooltip ? tooltip(d) : `<b>${d.rotulo}</b><br>${fmt(d.valor)}${total ? ' (' + fPct(d.valor / total) + ')' : ''}`, ev))
        .on('mouseleave', () => tip.hide());
      if (onClick) {
        g.on('click', () => onClick(d)).on('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onClick(d); } });
      }
    });
  });
}

/** Colunas verticais para categorias ordenadas. itens: [{chave,rotulo,curto?,valor}] */
export function colunas(el, itens, { total, onClick, selecionados, cor = COR.azul, altura = 220, fmt = fInt, rotulo = 'gráfico de colunas' } = {}) {
  monta(el, w => {
    const m = { t: 22, r: 6, b: 38, l: 6 };
    const svg = svgBase(el, w, altura, rotulo);
    const x = d3.scaleBand().domain(itens.map((_, i) => i)).range([m.l, w - m.r]).padding(0.22);
    const y = d3.scaleLinear().domain([0, d3.max(itens, d => d.valor) || 1]).range([altura - m.b, m.t]);
    const sel = selecionados && selecionados.size ? selecionados : null;
    svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', altura - m.b).attr('y2', altura - m.b).attr('stroke', COR.cinzaClaro);
    itens.forEach((d, i) => {
      const ativo = !sel || sel.has(d.chave);
      const g = svg.append('g').style('cursor', onClick ? 'pointer' : 'default');
      g.append('rect').attr('x', x(i)).attr('width', x.bandwidth()).attr('y', y(d.valor)).attr('height', Math.max(0, altura - m.b - y(d.valor)))
        .attr('fill', d.cor || cor).attr('opacity', ativo ? 1 : 0.35);
      g.append('text').attr('x', x(i) + x.bandwidth() / 2).attr('y', y(d.valor) - 5).attr('text-anchor', 'middle').attr('class', 'val').text(fmt(d.valor));
      const partes = (d.curto || d.rotulo).split('\n');
      partes.forEach((p, k) => g.append('text').attr('x', x(i) + x.bandwidth() / 2).attr('y', altura - m.b + 15 + k * 13).attr('text-anchor', 'middle').attr('class', 'lbl small').text(p));
      g.append('rect').attr('x', x(i) - 3).attr('width', x.bandwidth() + 6).attr('y', 0).attr('height', altura).attr('fill', 'transparent')
        .on('mousemove', ev => tip.show(`<b>${d.rotulo.replace('\n', ' ')}</b><br>${fmt(d.valor)}${total ? ' (' + fPct(d.valor / total) + ')' : ''}`, ev))
        .on('mouseleave', () => tip.hide())
        .on('click', () => onClick && onClick(d));
    });
  });
}

/** Colunas empilhadas. cats:[{rotulo, partes:{chave:valor}}], chaves:[{chave,rotulo,cor}] */
export function colunasEmpilhadas(el, cats, chaves, { altura = 240, rotulo = 'colunas empilhadas' } = {}) {
  monta(el, w => {
    const m = { t: 12, r: 6, b: 38, l: 40 };
    const svg = svgBase(el, w, altura, rotulo);
    const tot = cats.map(c => d3.sum(chaves, k => c.partes[k.chave] || 0));
    const x = d3.scaleBand().domain(cats.map((_, i) => i)).range([m.l, w - m.r]).padding(0.22);
    const y = d3.scaleLinear().domain([0, d3.max(tot) || 1]).nice().range([altura - m.b, m.t]);
    svg.append('g').attr('class', 'eixo').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat(fInt).tickSize(-(w - m.l - m.r))).call(g => g.select('.domain').remove());
    cats.forEach((c, i) => {
      let acc = 0;
      chaves.forEach(k => {
        const v = c.partes[k.chave] || 0;
        svg.append('rect').attr('x', x(i)).attr('width', x.bandwidth()).attr('y', y(acc + v)).attr('height', Math.max(0, y(acc) - y(acc + v))).attr('fill', k.cor)
          .on('mousemove', ev => tip.show(`<b>${c.rotulo.replace('\n', ' ')}</b><br>${k.rotulo}: ${fInt(v)} (${fPct(tot[i] ? v / tot[i] : 0)})`, ev)).on('mouseleave', () => tip.hide());
        acc += v;
      });
      (c.curto || c.rotulo).split('\n').forEach((p, j) => svg.append('text').attr('x', x(i) + x.bandwidth() / 2).attr('y', altura - m.b + 15 + j * 13).attr('text-anchor', 'middle').attr('class', 'lbl small').text(p));
    });
  });
}

/** Barras horizontais empilhadas (comparação de composição). linhas:[{rotulo, partes:{chave:valor}, chave?}] */
export function empilhadasH(el, linhas, chaves, { onClick, rotulo = 'barras empilhadas', altLinha = 26, percentual = false } = {}) {
  monta(el, w => {
    const lr = Math.min(Math.round(w * 0.34), 200), mR = 60, H = linhas.length * altLinha + 4;
    const svg = svgBase(el, w, H, rotulo);
    const tot = linhas.map(l => d3.sum(chaves, k => l.partes[k.chave] || 0));
    const max = percentual ? 1 : (d3.max(tot) || 1);
    const x = d3.scaleLinear().domain([0, max]).range([0, w - lr - mR]);
    linhas.forEach((l, i) => {
      const g = svg.append('g').attr('transform', `translate(0,${i * altLinha + 2})`).style('cursor', onClick ? 'pointer' : 'default');
      cabe(g.append('text').attr('x', lr - 8).attr('y', (altLinha - 2) / 2).attr('dy', '0.34em').attr('text-anchor', 'end').attr('class', 'lbl').text(l.rotulo), lr - 12);
      let acc = 0;
      chaves.forEach(k => {
        const v = l.partes[k.chave] || 0, vv = percentual ? (tot[i] ? v / tot[i] : 0) : v;
        g.append('rect').attr('x', lr + x(acc)).attr('y', 3).attr('height', altLinha - 8).attr('width', Math.max(0, x(vv))).attr('fill', k.cor)
          .on('mousemove', ev => tip.show(`<b>${l.rotulo}</b><br>${k.rotulo}: ${fInt(v)} (${fPct(tot[i] ? v / tot[i] : 0)})`, ev)).on('mouseleave', () => tip.hide());
        acc += vv;
      });
      g.append('text').attr('x', lr + x(acc) + 6).attr('y', (altLinha - 2) / 2).attr('dy', '0.34em').attr('class', 'val').text(fInt(tot[i]));
      if (onClick) g.append('rect').attr('width', lr).attr('height', altLinha - 2).attr('fill', 'transparent').on('click', () => onClick(l));
    });
  });
}

/** Linhas/área sobre rótulos categóricos (meses). series:[{nome,cor,valores:[n|null],tracejada?}] */
export function linhas(el, rotulos, series, { area = false, altura = 260, fmt = fInt, marcarExtremos = true, tickCada, rotulo = 'gráfico de linhas', rotuloTip, parcialIdx = null } = {}) {
  monta(el, w => {
    const m = { t: series.length > 1 ? 30 : 16, r: 14, b: 26, l: 42 };
    const svg = svgBase(el, w, altura, rotulo);
    const x = d3.scalePoint().domain(rotulos.map((_, i) => i)).range([m.l, w - m.r]).padding(0.1);
    const vmax = d3.max(series, s => d3.max(s.valores.filter(v => v != null))) || 1;
    const y = d3.scaleLinear().domain([0, vmax]).nice().range([altura - m.b, m.t]);
    svg.append('g').attr('class', 'eixo').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(fInt).tickSize(-(w - m.l - m.r))).call(g => g.select('.domain').remove());
    const passo = tickCada || Math.max(1, Math.ceil(rotulos.length / Math.max(2, Math.floor((w - m.l) / 56))));
    svg.append('g').attr('class', 'eixo x').attr('transform', `translate(0,${altura - m.b})`)
      .call(d3.axisBottom(x).tickValues(rotulos.map((_, i) => i).filter(i => i % passo === 0)).tickFormat(i => rotulos[i]).tickSize(4));
    series.forEach(s => {
      const pts = s.valores.map((v, i) => v == null ? null : [x(i), y(v)]);
      const def = (d, i) => s.valores[i] != null;
      if (area) svg.append('path').datum(s.valores).attr('d', d3.area().defined(def).x((d, i) => x(i)).y0(y(0)).y1(d => y(d))).attr('fill', s.cor).attr('opacity', 0.14);
      const lim = parcialIdx == null ? Infinity : parcialIdx;
      svg.append('path').datum(s.valores).attr('d', d3.line().defined((d, i) => def(d, i) && i < lim).x((d, i) => x(i)).y(d => y(d))).attr('fill', 'none').attr('stroke', s.cor)
        .attr('stroke-width', 2).attr('stroke-dasharray', s.tracejada ? '4 3' : null);
      if (parcialIdx != null) svg.append('path').datum(s.valores).attr('d', d3.line().defined((d, i) => def(d, i) && i >= lim - 1).x((d, i) => x(i)).y(d => y(d))).attr('fill', 'none')
        .attr('stroke', s.cor).attr('stroke-width', 2).attr('stroke-dasharray', '4 3').attr('opacity', 0.7);
      if (marcarExtremos && series.length === 1) {
        const vs = s.valores.map((v, i) => [v, i]).filter(a => a[0] != null);
        const mx = d3.greatest(vs.filter(a => parcialIdx == null || a[1] < parcialIdx), a => a[0]);
        if (mx) {
          svg.append('circle').attr('cx', x(mx[1])).attr('cy', y(mx[0])).attr('r', 3.5).attr('fill', s.cor);
          svg.append('text').attr('x', Math.min(Math.max(x(mx[1]), m.l + 16), w - 20)).attr('y', y(mx[0]) - 8).attr('text-anchor', 'middle').attr('class', 'val').text(fmt(mx[0]));
        }
      }
    });
    const guia = svg.append('line').attr('y1', m.t).attr('y2', altura - m.b).attr('stroke', COR.cinza).attr('stroke-dasharray', '3 3').style('display', 'none');
    const dots = svg.append('g');
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', w - m.l - m.r).attr('height', altura - m.t - m.b).attr('fill', 'transparent')
      .on('mousemove', ev => {
        const [mx] = d3.pointer(ev);
        const idx = d3.minIndex(rotulos, (_, i) => Math.abs(x(i) - mx));
        guia.style('display', null).attr('x1', x(idx)).attr('x2', x(idx));
        dots.selectAll('circle').remove();
        series.forEach(s => { if (s.valores[idx] != null) dots.append('circle').attr('cx', x(idx)).attr('cy', y(s.valores[idx])).attr('r', 3.5).attr('fill', s.cor); });
        tip.show(`<b>${rotuloTip ? rotuloTip(idx) : rotulos[idx]}</b>` + series.map(s => `<br><span class="dot" style="background:${s.cor}"></span>${s.nome ? s.nome + ': ' : ''}${s.valores[idx] == null ? '—' : fmt(s.valores[idx])}`).join(''), ev);
      }).on('mouseleave', () => { guia.style('display', 'none'); dots.selectAll('circle').remove(); tip.hide(); });
    if (series.length > 1) {
      // legenda direta
      series.forEach((s, k) => {
        svg.append('rect').attr('x', m.l + 4 + k * 74).attr('y', 8).attr('width', 10).attr('height', 3).attr('fill', s.cor);
        svg.append('text').attr('x', m.l + 18 + k * 74).attr('y', 13).attr('class', 'lbl small').text(s.nome);
      });
    }
  });
}

/** Histograma. bins:[{x0,x1,n}] */
export function histograma(el, bins, { altura = 200, fmtX = v => v, cor = COR.azul, marcas = [], rotulo = 'histograma' } = {}) {
  monta(el, w => {
    const m = { t: 14, r: 8, b: 28, l: 40 };
    const svg = svgBase(el, w, altura, rotulo);
    const x = d3.scaleLinear().domain([bins[0].x0, bins[bins.length - 1].x1]).range([m.l, w - m.r]);
    const y = d3.scaleLinear().domain([0, d3.max(bins, b => b.n) || 1]).nice().range([altura - m.b, m.t]);
    svg.append('g').attr('class', 'eixo').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat(fInt).tickSize(-(w - m.l - m.r))).call(g => g.select('.domain').remove());
    svg.append('g').attr('class', 'eixo x').attr('transform', `translate(0,${altura - m.b})`).call(d3.axisBottom(x).ticks(Math.max(3, Math.floor(w / 90))).tickFormat(fmtX));
    bins.forEach(b => svg.append('rect').attr('x', x(b.x0) + 0.5).attr('width', Math.max(1, x(b.x1) - x(b.x0) - 1)).attr('y', y(b.n)).attr('height', altura - m.b - y(b.n)).attr('fill', cor)
      .on('mousemove', ev => tip.show(`<b>${fmtX(b.x0)} a ${fmtX(b.x1)}</b><br>${fInt(b.n)} registros`, ev)).on('mouseleave', () => tip.hide()));
    marcas.forEach(mk => {
      if (mk.v < x.domain()[0] || mk.v > x.domain()[1]) return;
      svg.append('line').attr('x1', x(mk.v)).attr('x2', x(mk.v)).attr('y1', m.t).attr('y2', altura - m.b).attr('stroke', mk.cor || COR.ambar).attr('stroke-width', 1.5).attr('stroke-dasharray', '4 3');
      svg.append('text').attr('x', x(mk.v) + 4).attr('y', m.t + 8).attr('class', 'lbl small').attr('fill', mk.cor || COR.ambar).text(mk.rotulo);
    });
  });
}

/** Mapa coroplético. valores: Map(geo_id -> valor). */
export function mapa(el, geo, valores, { onClick, selecionados, nomes, fmt = fInt, altura = 420, rotuloMetrica = 'aprovados' } = {}) {
  monta(el, w => {
    const svg = svgBase(el, w, altura, 'mapa de Pernambuco');
    // Fernando de Noronha (2605459) fica ~350 km a leste e reduziria o mapa continental; fora da base do programa.
    geo = { ...geo, features: geo.features.filter(f => f.properties.id !== '2605459') };
    const proj = d3.geoMercator().fitExtent([[4, 4], [w - 4, altura - 40]], geo);
    const path = d3.geoPath(proj);
    const vals = [...valores.values()].filter(v => v > 0).sort((a, b) => a - b);
    const cortes = vals.length ? [0.2, 0.4, 0.6, 0.8].map(q => Math.max(1, Math.round(d3.quantile(vals, q)))) : [1, 2, 3, 4];
    const cor = v => !v ? '#f1f3f6' : COR.seq[1 + d3.bisect(cortes, v)];
    const sel = selecionados && selecionados.size ? selecionados : null;
    svg.append('g').selectAll('path').data(geo.features).join('path').attr('d', path)
      .attr('fill', f => cor(valores.get(f.properties.id) || 0)).attr('stroke', '#fff').attr('stroke-width', 0.6)
      .attr('opacity', f => !sel || sel.has(f.properties.id) ? 1 : 0.45)
      .style('cursor', onClick ? 'pointer' : 'default')
      .on('mousemove', (ev, f) => { const v = valores.get(f.properties.id) || 0; tip.show(`<b>${nomes?.get(f.properties.id) || f.properties.name}</b><br>${fmt(v)} ${rotuloMetrica}`, ev); })
      .on('mouseleave', () => tip.hide())
      .on('click', (ev, f) => onClick && onClick(f.properties.id));
    if (sel) svg.append('g').selectAll('path').data(geo.features.filter(f => sel.has(f.properties.id))).join('path').attr('d', path).attr('fill', 'none').attr('stroke', COR.ambar).attr('stroke-width', 2).attr('pointer-events', 'none');
    // legenda em 3 colunas x 2 linhas
    const lg = svg.append('g').attr('transform', `translate(8,${altura - 30})`);
    const faixas = [[0, 0], [1, cortes[0]], [cortes[0] + 1, cortes[1]], [cortes[1] + 1, cortes[2]], [cortes[2] + 1, cortes[3]], [cortes[3] + 1, null]];
    const cw = (w - 16) / 3;
    faixas.forEach((f, i) => {
      const ex = (i % 3) * cw, ey = Math.floor(i / 3) * 15;
      lg.append('rect').attr('x', ex).attr('y', ey).attr('width', 14).attr('height', 10).attr('fill', i === 0 ? '#f1f3f6' : COR.seq[i]).attr('stroke', '#d4d9e1').attr('stroke-width', 0.5);
      lg.append('text').attr('x', ex + 19).attr('y', ey + 9).attr('class', 'lbl small').text(i === 0 ? 'sem aprovados' : i === 5 ? `${fInt(f[0])} ou mais` : (f[0] === f[1] ? fInt(f[0]) : `${fInt(f[0])} a ${fInt(f[1])}`));
    });
  });
}

/** Matriz de calor. linhas/colunas: rótulos; m[i][j]: valor; destaque(i,j) => bool */
export function matriz(el, linhasR, colunasR, m, { destaque, rotuloLinhas = '', rotuloColunas = '', onClick } = {}) {
  monta(el, w => {
    const mg = { t: 100, l: Math.min(190, Math.round(w * 0.3)), r: 70, b: 4 };
    const cw = Math.max(18, (w - mg.l - mg.r) / colunasR.length), ch = 24;
    const H = mg.t + linhasR.length * ch + mg.b;
    const svg = svgBase(el, w, H, 'matriz de calor');
    const max = d3.max(m.flat()) || 1;
    const cor = d3.scaleSequentialSqrt([0, max], t => d3.interpolateRgb('#f3f6fa', COR.primaria)(t));
    colunasR.forEach((c, j) => svg.append('text').attr('transform', `translate(${mg.l + j * cw + cw / 2},${mg.t - 6}) rotate(-45)`).attr('class', 'lbl small').text(trunc(c, 18)));
    linhasR.forEach((r, i) => {
      cabe(svg.append('text').attr('x', mg.l - 6).attr('y', mg.t + i * ch + ch / 2).attr('dy', '0.34em').attr('text-anchor', 'end').attr('class', 'lbl small').text(r), mg.l - 10);
      colunasR.forEach((c, j) => {
        const v = m[i][j];
        const g = svg.append('g').style('cursor', onClick ? 'pointer' : 'default');
        g.append('rect').attr('x', mg.l + j * cw + 1).attr('y', mg.t + i * ch + 1).attr('width', cw - 2).attr('height', ch - 2).attr('fill', v ? cor(v) : '#f7f8fa')
          .attr('stroke', destaque && destaque(i, j) ? COR.ambar : 'none').attr('stroke-width', 1.6);
        if (v && cw >= 30) g.append('text').attr('x', mg.l + j * cw + cw / 2).attr('y', mg.t + i * ch + ch / 2).attr('dy', '0.34em').attr('text-anchor', 'middle').attr('class', 'lbl tiny')
          .attr('fill', Math.sqrt(v / max) > 0.5 ? '#fff' : COR.texto).text(fInt(v));
        g.on('mousemove', ev => tip.show(`<b>${r}</b> → <b>${c}</b><br>${fInt(v)} registros`, ev)).on('mouseleave', () => tip.hide())
          .on('click', () => onClick && onClick(i, j));
      });
    });
  });
}
