// Painel lateral de filtros (multisseleção combinável, com contagens por faceta) e barra de filtros ativos.
import { h } from './dom.js';
import { fInt, mesLongo, diaDeMes } from '../core/format.js';

export function criaFiltros(ds, defs) {
  const abertos = new Set(['periodo', 'mun_emp']);
  const buscas = {};
  const secoes = [];
  const raiz = h('div', { class: 'filtros' });
  const cab = h('div', { class: 'filtros-cab' },
    h('h2', null, 'Filtros'),
    h('button', { class: 'link', type: 'button', onclick: () => ds.limpar() }, 'Limpar tudo'));
  raiz.append(cab);

  // ---------- período
  const meses = [...ds.cat.mes_cad.dict].sort();
  const mk = (id) => h('select', { id, 'aria-label': id === 'p-de' ? 'Período — de' : 'Período — até', onchange: aplicaPeriodo },
    meses.map(m => h('option', { value: m }, mesLongo(m))));
  const selDe = mk('p-de'), selAte = mk('p-ate');
  function aplicaPeriodo() {
    let de = selDe.value, ate = selAte.value;
    if (de > ate) { [de, ate] = [ate, de]; }
    const cheio = de === meses[0] && ate === meses[meses.length - 1];
    ds.setPeriodo(cheio ? null : [diaDeMes(de), diaDeMes(ate, true)]);
  }
  const preset = (rot, de, ate) => h('button', { class: 'btn pequeno', type: 'button', onclick: () => { selDe.value = de; selAte.value = ate; aplicaPeriodo(); } }, rot);
  const ultimo = meses[meses.length - 1];
  const ano = a => [meses.find(m => m.startsWith(a)), [...meses].reverse().find(m => m.startsWith(a))];
  const m12 = meses[Math.max(0, meses.length - 12)];
  const anos = [...new Set(meses.map(m => m.slice(0, 4)))];
  const bP = h('div', { class: 'secao-corpo' },
    h('div', { class: 'periodo' }, h('label', null, 'De', selDe), h('label', null, 'Até', selAte)),
    h('div', { class: 'presets' }, preset('Tudo', meses[0], ultimo), preset('12 meses', m12, ultimo),
      ...anos.map(a => { const [d, f] = ano(a); return preset(a, d, f); })));
  raiz.append(secao('Período de cadastro', 'periodo', bP).el);

  // ---------- grupos de filtros categóricos
  for (const g of defs) {
    raiz.append(h('div', { class: 'grupo-rot' }, g.grupo));
    for (const it of g.itens) {
      const lista = h('div', { class: 'opcoes' });
      const busca = it.busca ? h('input', { type: 'search', placeholder: 'Buscar…', 'aria-label': 'Buscar em ' + it.rotulo, oninput: e => { buscas[it.chave] = e.target.value.toLowerCase(); desenhaLista(it, lista); } }) : null;
      const corpo = h('div', { class: 'secao-corpo' }, busca, lista);
      const s = secao(it.rotulo, it.chave, corpo, () => desenhaLista(it, lista));
      s.it = it; s.lista = lista;
      secoes.push(s); raiz.append(s.el);
    }
  }
  // ---------- alertas de qualidade
  const listaAl = h('div', { class: 'opcoes' });
  const sAl = secao('Alertas de qualidade', '__alertas', h('div', { class: 'secao-corpo' }, listaAl), desenhaAlertas);
  raiz.append(h('div', { class: 'grupo-rot' }, 'Qualidade dos dados'), sAl.el);

  function secao(rot, chave, corpo, aoAbrir) {
    const badge = h('span', { class: 'badge' });
    const btn = h('button', { type: 'button', class: 'secao-cab', 'aria-expanded': abertos.has(chave) ? 'true' : 'false' }, h('span', null, rot), badge, h('span', { class: 'seta', 'aria-hidden': 'true' }, '▾'));
    const el = h('div', { class: 'secao' + (abertos.has(chave) ? ' aberta' : '') }, btn, corpo);
    btn.addEventListener('click', () => {
      const ab = el.classList.toggle('aberta'); btn.setAttribute('aria-expanded', ab);
      ab ? abertos.add(chave) : abertos.delete(chave);
      if (ab && aoAbrir) aoAbrir();
    });
    const obj = { el, badge, chave, aoAbrir };
    return obj;
  }

  function desenhaLista(it, lista) {
    const { dict } = ds.cat[it.chave];
    const { counts } = ds.countBy(it.chave, true);
    const sel = ds.filters[it.chave] || new Set();
    const termo = buscas[it.chave] || '';
    let itens = dict.map((rot, code) => ({ rot, code, n: counts[code] }));
    if (it.ordem !== 'dict') itens.sort((a, b) => b.n - a.n || a.rot.localeCompare(b.rot, 'pt-BR'));
    itens = itens.filter(o => (o.n > 0 || sel.has(o.code)) && o.rot.toLowerCase().includes(termo));
    const LIM = 60, corte = itens.length > LIM;
    lista.replaceChildren(...[...itens.slice(0, LIM).map(o => h('label', { class: 'opcao' + (o.n === 0 ? ' zero' : '') },
      h('input', { type: 'checkbox', checked: sel.has(o.code), onchange: () => ds.toggle(it.chave, o.code) }),
      h('span', { class: 'rot', title: o.rot }, o.rot), h('span', { class: 'n' }, fInt(o.n)))),
      corte ? h('div', { class: 'mais' }, `Mostrando ${LIM} de ${fInt(itens.length)} — refine a busca.`) : null,
      !itens.length ? h('div', { class: 'mais' }, 'Sem opções para os filtros atuais.') : null].filter(Boolean));
  }
  function desenhaAlertas() {
    const contagem = ds.alertas.map(a => {
      let n = 0; for (let i = 0; i < ds.n; i++) if (ds._passa(i, null) && (ds.num.alertas[i] & (1 << a.bit))) n++; return n;
    });
    const sel = ds.alertaFiltro || new Set();
    listaAl.replaceChildren(h('div', { class: 'mais' }, 'Mostra registros com qualquer um dos alertas marcados.'),
      ...ds.alertas.map((a, k) => h('label', { class: 'opcao' }, h('input', {
        type: 'checkbox', checked: sel.has(a.bit),
        onchange: e => { const s = new Set(ds.alertaFiltro || []); e.target.checked ? s.add(a.bit) : s.delete(a.bit); ds.setAlertaFiltro(s); } }),
        h('span', { class: 'rot', title: a.descricao }, a.rotulo), h('span', { class: 'n' }, fInt(contagem[k])))));
  }

  function refresh() {
    // período
    if (ds.periodo) {
      const m = d => { const x = new Date(d * 864e5); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`; };
      selDe.value = m(ds.periodo[0]); selAte.value = m(ds.periodo[1]);
    } else { selDe.value = meses[0]; selAte.value = ultimo; }
    for (const s of secoes) {
      const n = (ds.filters[s.it.chave] || new Set()).size;
      s.badge.textContent = n ? n : ''; s.badge.style.display = n ? '' : 'none';
      if (s.el.classList.contains('aberta')) desenhaLista(s.it, s.lista);
    }
    const na = ds.alertaFiltro ? ds.alertaFiltro.size : 0;
    sAl.badge.textContent = na || ''; sAl.badge.style.display = na ? '' : 'none';
    if (sAl.el.classList.contains('aberta')) desenhaAlertas();
  }
  // abre listas iniciais
  secoes.filter(s => abertos.has(s.chave)).forEach(s => desenhaLista(s.it, s.lista));
  ds.subscribe(refresh);
  refresh();
  return { el: raiz, refresh };
}

/** Barra com os filtros ativos (removíveis) e contagem de registros. */
export function criaChips(ds, defs) {
  const rotulos = {}; defs.forEach(g => g.itens.forEach(i => rotulos[i.chave] = i.rotulo));
  const el = h('div', { class: 'chips' });
  function desenha() {
    const chips = [];
    for (const k in ds.filters) for (const c of ds.filters[k])
      chips.push(chip(`${rotulos[k] || k}: ${ds.label(k, c)}`, () => ds.toggle(k, c)));
    if (ds.periodo) chips.push(chip(`Período: ${fmtD(ds.periodo[0])} a ${fmtD(ds.periodo[1])}`, () => ds.setPeriodo(null)));
    if (ds.alertaFiltro) chips.push(chip('Alertas: ' + [...ds.alertaFiltro].map(b => ds.alertas[b].rotulo).join(', '), () => ds.setAlertaFiltro(null)));
    if (ds.busca) chips.push(chip('ID contém: ' + ds.busca, () => ds.setBusca('')));
    const nós = [h('span', { class: 'contagem' }, h('b', null, fInt(ds.size)), ` de ${fInt(ds.n)} registros`), ...chips];
    if (chips.length > 1) nós.push(h('button', { class: 'link', type: 'button', onclick: () => ds.limpar() }, 'Limpar tudo'));
    el.replaceChildren(...nós);
  }
  const fmtD = d => { const x = new Date(d * 864e5); return mesLongo(`${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`); };
  const chip = (txt, rm) => h('span', { class: 'chip' }, txt, h('button', { type: 'button', 'aria-label': 'Remover filtro', onclick: rm }, '×'));
  ds.subscribe(desenha); desenha();
  return { el };
}
