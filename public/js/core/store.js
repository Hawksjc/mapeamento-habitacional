// Camada de dados: carrega o dataset colunar de um programa e executa filtros combináveis.
// A interface nunca lê o JSON diretamente — só usa esta classe.
import { diaDeMes } from './format.js';

export async function carregaPrograma(base) {
  let meta, raw;
  if (base === 'data/entrada-garantida/') {
    try {
      const response = await fetch('/api/entrada-garantida', { cache: 'no-store' });
      if (!response.ok) {
        const detalhe = await response.json().catch(() => ({}));
        throw new Error(detalhe.erro || `API Entrada Garantida (${response.status})`);
      }
      ({ meta, dataset: raw } = await response.json());
    } catch (err) {
      // Mantém a execução local sem backend; em produção, exige a base persistida.
      if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw err;
      [meta, raw] = await Promise.all([
        fetch(base + 'meta.json').then(r => { if (!r.ok) throw new Error(`meta.json (${r.status})`); return r.json(); }),
        fetch(base + 'dataset.json').then(r => { if (!r.ok) throw new Error(`dataset.json (${r.status})`); return r.json(); }),
      ]);
    }
  } else {
    [meta, raw] = await Promise.all([
      fetch(base + 'meta.json').then(r => { if (!r.ok) throw new Error(`meta.json (${r.status})`); return r.json(); }),
      fetch(base + 'dataset.json').then(r => { if (!r.ok) throw new Error(`dataset.json (${r.status})`); return r.json(); }),
    ]);
  }
  return new Dataset(raw, meta);
}

export class Dataset {
  constructor(raw, meta) {
    this.meta = meta;
    this.n = raw.n;
    this.dims = raw.dims;
    this.num = {};
    for (const k in raw.num) this.num[k] = Float64Array.from(raw.num[k], v => v == null ? NaN : v);
    this.cat = {};
    for (const k in raw.cat) this.cat[k] = { dict: raw.cat[k].dict, codes: Int32Array.from(raw.cat[k].codes) };
    const munNomes = raw.dims.municipios.map(m => m.nome);
    this.cat.mun_emp.dict = munNomes;
    this.cat.mun_orig.dict = munNomes;
    const emps = raw.dims.empreendimentos;
    this.cat.emp = { dict: emps.map(e => e.nome), codes: Int32Array.from(raw.num.emp) };
    this.cat.construtora = {
      dict: raw.dims.construtoras,
      codes: Int32Array.from(raw.num.emp, c => c >= 0 ? emps[c].construtora : -1),
    };
    this.anomalias = new Map();
    for (const [i, cod, campo, v] of raw.anomalias) {
      if (!this.anomalias.has(i)) this.anomalias.set(i, []);
      this.anomalias.get(i).push({ cod, campo, valor: v });
    }
    this.alertas = meta.alertas;
    this.filters = {};          // chave -> Set de códigos
    this.periodo = null;        // [diaIni, diaFim]
    this.alertaFiltro = null;   // Set de bits (registro passa se tiver qualquer um)
    this.busca = '';            // id (texto)
    this.listeners = new Set();
    this.mask = new Uint8Array(this.n);
    this.size = this.n;
    const dias = this.num.dia_cadastro;
    this.diaMin = dias.reduce((a, v) => Math.min(a, v), Infinity);
    this.diaMax = dias.reduce((a, v) => Math.max(a, v), -Infinity);
    this.refDia = diaDeMes(meta.periodo.data_referencia.slice(0, 7), false) + (+meta.periodo.data_referencia.slice(8) - 1);
    this._recompute(false);
  }

  // ---------- filtros
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit() { this.listeners.forEach(fn => fn()); }
  setFilter(key, set) {
    if (!set || set.size === 0) delete this.filters[key]; else this.filters[key] = new Set(set);
    this._recompute();
  }
  toggle(key, code) {
    const s = new Set(this.filters[key] || []);
    s.has(code) ? s.delete(code) : s.add(code);
    this.setFilter(key, s);
  }
  setPeriodo(p) { this.periodo = p; this._recompute(); }
  setAlertaFiltro(bits) { this.alertaFiltro = bits && bits.size ? new Set(bits) : null; this._recompute(); }
  setBusca(t) { this.busca = (t || '').trim(); this._recompute(); }
  limpar() { this.filters = {}; this.periodo = null; this.alertaFiltro = null; this.busca = ''; this._recompute(); }
  get ativos() {
    return Object.keys(this.filters).length + (this.periodo ? 1 : 0) + (this.alertaFiltro ? 1 : 0) + (this.busca ? 1 : 0);
  }

  _passa(i, pula) {
    for (const k in this.filters) {
      if (k === pula) continue;
      if (!this.filters[k].has(this.cat[k].codes[i])) return false;
    }
    if (pula !== '__periodo' && this.periodo) {
      const d = this.num.dia_cadastro[i];
      if (d < this.periodo[0] || d > this.periodo[1]) return false;
    }
    if (this.alertaFiltro) {
      const a = this.num.alertas[i]; let ok = false;
      for (const b of this.alertaFiltro) if (a & (1 << b)) { ok = true; break; }
      if (!ok) return false;
    }
    if (this.busca && !String(this.num.id[i]).includes(this.busca)) return false;
    return true;
  }
  _recompute(emit = true) {
    let n = 0;
    for (let i = 0; i < this.n; i++) { const p = this._passa(i) ? 1 : 0; this.mask[i] = p; n += p; }
    this.size = n;
    if (emit) this._emit();
  }

  // ---------- consultas
  /** Itera os índices dos registros que passam nos filtros. */
  *rows() { for (let i = 0; i < this.n; i++) if (this.mask[i]) yield i; }
  /** Contagem por categoria. `ignorarProprio` => contagem de facetas (outros filtros aplicados). */
  countBy(key, ignorarProprio = false) {
    const { dict, codes } = this.cat[key];
    const counts = new Float64Array(dict.length); let nulos = 0;
    for (let i = 0; i < this.n; i++) {
      if (ignorarProprio ? !this._passa(i, key) : !this.mask[i]) continue;
      const c = codes[i]; c < 0 ? nulos++ : counts[c]++;
    }
    return { counts, nulos };
  }
  /** Lista ordenada [{code,label,n}] */
  ranking(key, { ignorarProprio = false, ordem = 'valor' } = {}) {
    const { counts } = this.countBy(key, ignorarProprio);
    const lista = Array.from(counts, (n, code) => ({ code, label: this.cat[key].dict[code], n }));
    return ordem === 'valor' ? lista.sort((a, b) => b.n - a.n) : lista;
  }
  label(key, code) { return this.cat[key].dict[code]; }
  codeOf(key, label) { return this.cat[key].dict.indexOf(label); }
  nulos(key) { return this.countBy(key).nulos; }

  /** Contagem mensal contínua (ano-mês) do período completo da base. */
  mensal(maskFn) {
    const { dict, codes } = this.cat.mes_cad;
    const meses = [...dict].sort();
    const pos = new Map(dict.map((m, i) => [i, meses.indexOf(m)]));
    const out = meses.map(m => ({ mes: m, n: 0 }));
    for (let i = 0; i < this.n; i++) {
      if (!(maskFn ? maskFn(i) : this.mask[i])) continue;
      const c = codes[i]; if (c >= 0) out[pos.get(c)].n++;
    }
    // preenche meses sem cadastro entre o primeiro e o último
    const [y0, m0] = meses[0].split('-').map(Number), [y1, m1] = meses[meses.length - 1].split('-').map(Number);
    const cheio = []; const mp = new Map(out.map(o => [o.mes, o.n]));
    for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1); m === 12 ? (y++, m = 1) : m++) {
      const k = `${y}-${String(m).padStart(2, '0')}`; cheio.push({ mes: k, n: mp.get(k) || 0 });
    }
    return cheio;
  }

  alertasDoRegistro(i) {
    const a = this.num.alertas[i];
    return this.alertas.filter(r => a & (1 << r.bit));
  }
  get programa() { return this.meta.programa; }
  get municipios() { return this.dims.municipios; }
  get empreendimentos() { return this.dims.empreendimentos; }
}
