// Formatação pt-BR e utilidades de texto.
const nf = new Intl.NumberFormat('pt-BR');
export const fInt = v => (v == null || Number.isNaN(v)) ? '—' : nf.format(Math.round(v));
export const fNum = (v, d = 1) => (v == null || !Number.isFinite(v)) ? '—' :
  v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fPct = (v, d = 1) => (v == null || !Number.isFinite(v)) ? '—' : fNum(v * 100, d) + '%';
export const fBRL = v => (v == null || !Number.isFinite(v)) ? '—' :
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export const fBRLmi = v => (v == null || !Number.isFinite(v)) ? '—' :
  'R$ ' + fNum(v / 1e6, 1) + ' mi';
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const mesCurto = ym => { const [y, m] = ym.split('-'); return `${MES[+m - 1]}/${y.slice(2)}`; };
export const mesLongo = ym => { const [y, m] = ym.split('-'); return `${MES[+m - 1]}/${y}`; };
export const fDia = d => {
  if (d == null || Number.isNaN(d)) return '—';
  const x = new Date(d * 864e5);
  return `${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${x.getUTCFullYear()}`;
};
export const diaDeMes = (ym, fim = false) => {
  const [y, m] = ym.split('-').map(Number);
  return Math.round((fim ? Date.UTC(y, m, 0) : Date.UTC(y, m - 1, 1)) / 864e5);
};
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const median = arr => {
  const a = arr.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
export const mean = arr => { const a = arr.filter(Number.isFinite); return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null; };
export const trunc = (s, n) => s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s;
