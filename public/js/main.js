// Inicialização, registro de programas, navegação por hash e composição da página.
import { carregaPrograma } from './core/store.js';
import { h, fechaGaveta } from './ui/dom.js';
import { criaFiltros, criaChips } from './ui/filtros.js';
import { fDia } from './core/format.js';

const $ = s => document.querySelector(s);
const raiz = $('#conteudo'), nav = $('#nav-principal'), trilho = $('#trilho');
const estado = { programas: new Map(), cache: new Map(), rota: null };

function erroTela(titulo, detalhe) {
  raiz.replaceChildren(h('div', { class: 'estado erro grande' }, h('h2', null, titulo), h('p', null, detalhe),
    h('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'Tentar novamente')));
}

async function inicia() {
  if (location.protocol === 'file:') {
    return erroTela('Abra o sistema por um servidor local', 'Os navegadores bloqueiam a leitura de dados quando a página é aberta diretamente do disco. Execute "iniciar.bat" (Windows) ou "./iniciar.sh" (Linux/macOS) e acesse http://localhost:8080.');
  }
  let reg;
  try {
    reg = await fetch('data/programas.json').then(r => { if (!r.ok) throw new Error('data/programas.json não encontrado (' + r.status + ')'); return r.json(); });
  } catch (e) { return erroTela('Não foi possível carregar o registro de programas', e.message + ' — execute o ETL (python etl/build.py) para gerar os dados.'); }
  const ativos = reg.programas.filter(p => p.status === 'ativo');
  await Promise.all(ativos.map(async p => {
    try {
      const mod = (await import('./' + p.modulo)).default;
      const ds = await carregaPrograma(p.dados);
      estado.programas.set(p.id, { ...p, mod, ds, ctx: null });
    } catch (e) { console.error(e); estado.programas.set(p.id, { ...p, erro: e }); }
  }));
  if (![...estado.programas.values()].some(p => p.ds)) {
    return erroTela('Nenhum programa pôde ser carregado', [...estado.programas.values()].map(p => `${p.nome}: ${p.erro?.message}`).join(' | '));
  }
  for (const p of estado.programas.values()) if (p.ds) p.ds.subscribe(() => { if (estado.rota?.programa === p.id || (estado.rota?.geral && p === programaDaGeral())) atualiza(); });
  window.addEventListener('hashchange', roteia);
  $('#btn-filtros').addEventListener('click', () => document.body.classList.toggle('trilho-aberto'));
  roteia();
}

const programaDaGeral = () => { const l = [...estado.programas.values()].filter(p => p.ds); return l.length === 1 ? l[0] : null; };

function parseRota() {
  const [, a, b] = (location.hash || '#/geral').split('/');
  if (!a || a === 'geral') return { geral: true };
  const p = estado.programas.get(a);
  if (!p || !p.ds) return { geral: true, invalida: true };
  const aba = p.mod.abas.find(x => x.id === b) || p.mod.abas[0];
  return { programa: a, aba: aba.id };
}

function montaNav() {
  const r = estado.rota;
  nav.replaceChildren(
    h('a', { href: '#/geral', class: r.geral ? 'on' : '', 'aria-current': r.geral ? 'page' : null }, 'Visão Geral'),
    ...[...estado.programas.values()].map(p => h('a', { href: p.ds ? `#/${p.id}` : '#/geral', class: r.programa === p.id ? 'on' : '', 'aria-current': r.programa === p.id ? 'page' : null, title: p.erro ? 'Falha ao carregar: ' + p.erro.message : null }, p.nome)));
}

function contexto(p) {
  if (p.ctx) return p.ctx;
  const ir = aba => { location.hash = `#/${p.id}/${aba}`; };
  p.ctx = { ds: p.ds, programa: p, ir,
    aplicaEIr: (chave, cod) => { chave === '__alerta' ? p.ds.setAlertaFiltro(new Set([cod])) : p.ds.setFilter(chave, new Set([cod])); ir('registros'); } };
  return p.ctx;
}

function roteia() {
  estado.rota = parseRota();
  fechaGaveta();
  document.body.classList.remove('trilho-aberto');
  montaNav();
  const r = estado.rota, prog = r.geral ? programaDaGeral() : estado.programas.get(r.programa);
  // trilho de filtros (um por programa)
  trilho.replaceChildren();
  document.body.classList.toggle('sem-trilho', !prog);
  let cab;
  if (prog) {
    if (!prog.filtros) { prog.filtros = criaFiltros(prog.ds, prog.mod.filtros); prog.chips = criaChips(prog.ds, prog.mod.filtros); }
    trilho.append(prog.filtros.el);
  }
  const chaveView = r.geral ? 'geral' : `${r.programa}/${r.aba}`;
  let view = estado.cache.get(chaveView);
  if (!view) {
    try {
      if (r.geral) view = { sec: [...estado.programas.values()].filter(p => p.ds).map(p => ({ p, v: p.mod.resumo(contexto(p)) })) };
      else view = { v: prog.mod.abas.find(a => a.id === r.aba).build(contexto(prog)) };
    } catch (e) { console.error(e); return erroTela('Erro ao montar a página', e.message); }
    estado.cache.set(chaveView, view);
  }
  const titulo = r.geral ? 'Visão Geral' : prog.mod.abas.find(a => a.id === r.aba).rotulo;
  const pm = prog?.ds.meta.periodo;
  const metaSync = prog?.ds.meta.sincronizacao;
  const infoBase = pm ? h('p', { class: 'fonte' }, `Cadastros de ${mes(pm.cadastro_min)} a ${mes(pm.cadastro_max)}`, h('br'), `Base atualizada até ${dataBR(pm.data_referencia)}`) : null;
  let controleSync = null;
  if (prog?.id === 'entrada-garantida' && !['localhost', '127.0.0.1'].includes(location.hostname)) {
    const ultima = metaSync?.ultima_sincronizacao ? new Date(metaSync.ultima_sincronizacao).toLocaleString('pt-BR') : 'Ainda não sincronizada';
    const falhaEm = metaSync?.ultima_tentativa ? new Date(metaSync.ultima_tentativa).toLocaleString('pt-BR') : null;
    const estadoSync = metaSync?.status === 'erro'
      ? `Última tentativa${falhaEm ? ' (' + falhaEm + ')' : ''} falhou${metaSync.ultimo_erro ? ': ' + metaSync.ultimo_erro : ''}. Dados anteriores preservados.`
      : 'Sincronização automática ativa.';
    controleSync = h('div', { class: 'sync-controle' },
      h('span', { class: 'sync-status' }, `Última sincronização: ${ultima}. ${estadoSync}`),
      h('button', { class: 'btn sync-btn', type: 'button', onclick: async ev => {
        const token = prompt('Informe o CRON_SECRET configurado nas variáveis de ambiente da Vercel para autorizar a atualização manual:');
        if (!token) return;
        ev.currentTarget.disabled = true;
        ev.currentTarget.textContent = 'Atualizando…';
        try {
          const resp = await fetch('/api/entrada-garantida', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
          const result = await resp.json().catch(() => ({}));
          if (!resp.ok) throw new Error(result.erro || `Erro ${resp.status}`);
          alert(`Base atualizada com sucesso: ${result.registros.toLocaleString('pt-BR')} registros.`);
          location.reload();
        } catch (err) {
          alert(err.message || 'Não foi possível atualizar a base.');
          ev.currentTarget.disabled = false;
          ev.currentTarget.textContent = 'Atualizar agora';
        }
      } }, 'Atualizar agora'));
  }
  const cabecalho = h('div', { class: 'pag-cab' },
    h('div', null, h('h1', null, r.geral ? 'Visão Geral' : prog.nome), h('p', { class: 'sub' }, r.geral ? 'Panorama executivo dos programas da Diretoria' : prog.descricao)),
    h('div', { class: 'pag-info' }, infoBase, controleSync));
  const subnav = !r.geral ? h('nav', { class: 'subnav', 'aria-label': 'Seções do programa' }, prog.mod.abas.map(a => h('a', { href: `#/${prog.id}/${a.id}`, class: a.id === r.aba ? 'on' : '', 'aria-current': a.id === r.aba ? 'page' : null }, a.rotulo))) : null;
  const conteudo = r.geral ? (view.sec.length === 1 ? view.sec[0].v.el : h('div', null, view.sec.map(s => h('section', null, h('h2', { class: 'h-prog' }, s.p.nome), s.v.el)))) : view.v.el;
  raiz.replaceChildren(cabecalho, ...(subnav ? [subnav] : []), ...(prog ? [prog.chips.el] : []), conteudo);
  document.title = `${titulo} · Inteligência Habitacional — DPH`;
  atualiza();
  window.scrollTo({ top: 0 });
}
const dataBR = iso => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const mes = iso => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function atualiza() {
  const r = estado.rota; if (!r) return;
  const view = estado.cache.get(r.geral ? 'geral' : `${r.programa}/${r.aba}`); if (!view) return;
  (view.sec ? view.sec.map(s => s.v) : [view.v]).forEach(v => { try { v.update(); } catch (e) { console.error(e); } });
}

inicia();
