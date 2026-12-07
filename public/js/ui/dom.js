// Helpers de DOM, tooltip, painel, gaveta (drawer), tabela ordenável e exportação CSV.
import { esc, fInt } from '../core/format.js';

export function h(tag, attrs, ...filhos) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) el.append(f.nodeType ? f : document.createTextNode(f));
  return el;
}

// ---------- tooltip
let tipEl;
export const tip = {
  show(html, ev) {
    if (!tipEl) { tipEl = h('div', { class: 'tooltip', role: 'tooltip' }); document.body.append(tipEl); }
    tipEl.innerHTML = html; tipEl.style.display = 'block';
    const pad = 14, w = tipEl.offsetWidth, hh = tipEl.offsetHeight;
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + w > innerWidth - 8) x = ev.clientX - w - pad;
    if (y + hh > innerHeight - 8) y = ev.clientY - hh - pad;
    tipEl.style.left = Math.max(4, x) + 'px'; tipEl.style.top = Math.max(4, y) + 'px';
  },
  hide() { if (tipEl) tipEl.style.display = 'none'; },
};

// ---------- painel: bloco com título, nota e ações. `draw` é reexecutado a cada mudança de filtro.
export function painel({ titulo, sub, acoes, classe = '', ajuda }) {
  const corpo = h('div', { class: 'painel-corpo' });
  const cab = h('header', { class: 'painel-cab' },
    h('div', null, h('h3', null, titulo), sub ? h('p', { class: 'sub' }, sub) : null),
    h('div', { class: 'painel-acoes' }, acoes || null));
  const el = h('section', { class: 'painel ' + classe }, cab, corpo,
    ajuda ? h('details', { class: 'regra' }, h('summary', null, 'Como é calculado'), h('p', { html: ajuda })) : null);
  const p = { el, corpo, cab, draw: () => {}, update() { try { p.draw(); } catch (e) { erroNoPainel(corpo, e); } } };
  return p;
}
export function erroNoPainel(corpo, e) {
  console.error(e);
  corpo.innerHTML = `<div class="estado erro">Não foi possível desenhar este indicador.<br><small>${esc(e.message)}</small></div>`;
}
export const vazio = (corpo, msg = 'Nenhum registro para os filtros selecionados.') => { corpo.innerHTML = `<div class="estado">${esc(msg)}</div>`; };

export function botao(txt, onclick, classe = '') { return h('button', { type: 'button', class: 'btn ' + classe, onclick }, txt); }

// ---------- gaveta lateral
export function abreGaveta(titulo, conteudo) {
  fechaGaveta();
  const fundo = h('div', { class: 'gaveta-fundo', onclick: fechaGaveta });
  const g = h('aside', { class: 'gaveta', role: 'dialog', 'aria-label': titulo },
    h('header', null, h('h3', null, titulo), h('button', { class: 'btn-icone', 'aria-label': 'Fechar', onclick: fechaGaveta }, '×')),
    h('div', { class: 'gaveta-corpo' }, conteudo));
  fundo.dataset.g = g.dataset.g = '1';
  document.body.append(fundo, g);
  requestAnimationFrame(() => { fundo.classList.add('on'); g.classList.add('on'); });
  document.addEventListener('keydown', escFecha);
}
const escFecha = e => { if (e.key === 'Escape') fechaGaveta(); };
export function fechaGaveta() {
  document.querySelectorAll('[data-g]').forEach(n => n.remove());
  document.removeEventListener('keydown', escFecha);
}

// ---------- tabela ordenável, pesquisável e paginada
export function tabela({ colunas, linhas, tamPagina = 15, busca, textoBusca, aoClicar, ordemInicial, vazioMsg, destaque }) {
  let ord = ordemInicial || null, pag = 0, termo = '';
  const raiz = h('div', { class: 'tabela-wrap' });
  const barra = busca ? h('div', { class: 'tabela-barra' },
    h('input', { type: 'search', placeholder: busca, 'aria-label': busca, oninput: e => { termo = e.target.value.toLowerCase(); pag = 0; desenha(); } })) : null;
  const caixa = h('div', { class: 'tabela-scroll' });
  const rodape = h('div', { class: 'tabela-rodape' });
  raiz.append(...(barra ? [barra] : []), caixa, rodape);

  function desenha() {
    let l = linhas;
    if (termo && textoBusca) l = l.filter(r => textoBusca(r).toLowerCase().includes(termo));
    if (ord) {
      const c = colunas.find(c => c.chave === ord.chave); const f = c.valor || (r => r[c.chave]);
      const dir = ord.dir === 'asc' ? 1 : -1;
      l = [...l].sort((a, b) => {
        const x = f(a), y = f(b);
        if (x == null || (typeof x === 'number' && Number.isNaN(x))) return 1;
        if (y == null || (typeof y === 'number' && Number.isNaN(y))) return -1;
        return (typeof x === 'string' ? x.localeCompare(y, 'pt-BR') : x - y) * dir;
      });
    }
    const total = l.length, paginas = Math.max(1, Math.ceil(total / tamPagina));
    pag = Math.min(pag, paginas - 1);
    const vis = l.slice(pag * tamPagina, (pag + 1) * tamPagina);
    const thead = h('thead', null, h('tr', null, colunas.map(c => h('th', {
      class: (c.num ? 'num ' : '') + (ord && ord.chave === c.chave ? 'ord-' + ord.dir : ''), scope: 'col', title: c.dica || null,
      'aria-sort': ord && ord.chave === c.chave ? (ord.dir === 'asc' ? 'ascending' : 'descending') : 'none',
      onclick: () => { ord = { chave: c.chave, dir: ord && ord.chave === c.chave && ord.dir === 'desc' ? 'asc' : 'desc' }; desenha(); },
    }, c.rotulo))));
    const tbody = h('tbody', null, vis.map(r => {
      const tr = h('tr', { class: (aoClicar ? 'clicavel ' : '') + (destaque && destaque(r) ? 'sel' : ''), tabindex: aoClicar ? 0 : null,
        onclick: aoClicar ? () => aoClicar(r) : null,
        onkeydown: aoClicar ? e => { if (e.key === 'Enter') aoClicar(r); } : null });
      colunas.forEach(c => {
        const v = c.valor ? c.valor(r) : r[c.chave];
        const td = h('td', { class: c.num ? 'num' : '' });
        const txt = c.fmt ? c.fmt(v, r) : v;
        if (c.html) td.innerHTML = c.html(v, r); else td.textContent = txt ?? '—';
        tr.append(td);
      });
      return tr;
    }));
    caixa.replaceChildren(h('table', { class: 'tabela' }, thead, tbody));
    if (!vis.length) caixa.append(h('div', { class: 'estado' }, vazioMsg || 'Nenhum resultado.'));
    rodape.replaceChildren(
      h('span', null, total ? `${fInt(pag * tamPagina + 1)}–${fInt(pag * tamPagina + vis.length)} de ${fInt(total)}` : '0 resultados'),
      h('span', { class: 'pager' },
        h('button', { class: 'btn pequeno', disabled: pag === 0, onclick: () => { pag--; desenha(); } }, '‹ Anterior'),
        h('span', null, `Página ${pag + 1} de ${paginas}`),
        h('button', { class: 'btn pequeno', disabled: pag >= paginas - 1, onclick: () => { pag++; desenha(); } }, 'Próxima ›')));
  }
  desenha();
  return { el: raiz, redesenha: desenha, set linhas(v) { linhas = v; pag = 0; desenha(); } };
}

export function baixaCSV(nome, cabecalho, linhas) {
  const cel = v => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const txt = '﻿' + [cabecalho, ...linhas].map(l => l.map(cel).join(';')).join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' })), download: nome });
  document.body.append(a); a.click(); a.remove();
}
