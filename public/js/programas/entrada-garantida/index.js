// Módulo do programa Entrada Garantida: declara filtros, abas e o resumo executivo da Visão Geral.
// Para incluir um novo programa, crie uma pasta irmã com um index.js neste formato e rode o ETL correspondente.
import { h, painel } from '../../ui/dom.js';
import { faixaKpis, painelDestaques, painelEvolucao, painelRankingMunicipios, painelComposicao } from './blocos.js';
import * as V from './views.js';


export default {
  id: 'entrada-garantida',
  filtros: [
    { grupo: 'Território', itens: [
      { chave: 'mun_emp', rotulo: 'Município do empreendimento', busca: true },
      { chave: 'mun_orig', rotulo: 'Município de origem', busca: true },
      { chave: 'bairro', rotulo: 'Bairro de origem', busca: true }] },
    { grupo: 'Empreendimento', itens: [
      { chave: 'emp', rotulo: 'Empreendimento', busca: true },
      { chave: 'construtora', rotulo: 'Construtora', busca: true },
      { chave: 'status_obra', rotulo: 'Situação da obra', ordem: 'dict' }] },
    { grupo: 'Beneficiário', itens: [
      { chave: 'faixa_etaria', rotulo: 'Faixa etária', ordem: 'dict' },
      { chave: 'sexo', rotulo: 'Sexo do responsável' },
      { chave: 'faixa_renda', rotulo: 'Faixa de renda', ordem: 'dict' },
      { chave: 'renda_tipo', rotulo: 'Tipo de renda' },
      { chave: 'prioridade', rotulo: 'Atende prioridade', ordem: 'dict' },
      { chave: 'p_risco', rotulo: 'Critério: área de risco', ordem: 'dict' },
      { chave: 'p_mulher', rotulo: 'Critério: responsável mulher', ordem: 'dict' },
      { chave: 'p_deficiencia', rotulo: 'Critério: pessoa com deficiência', ordem: 'dict' },
      { chave: 'p_pbf_bpc', rotulo: 'Critério: Bolsa Família / BPC', ordem: 'dict' },
      { chave: 'p_menor', rotulo: 'Critério: menor de idade', ordem: 'dict' },
      { chave: 'propriedade', rotulo: 'Condição do imóvel atual' }] },
    { grupo: 'Cadastro', itens: [{ chave: 'status_form', rotulo: 'Status do formulário' }] },
  ],
  abas: [
    { id: 'indicadores', rotulo: 'Indicadores', build: V.indicadores },
    { id: 'territorio', rotulo: 'Território', build: V.territorio },
    { id: 'beneficiarios', rotulo: 'Beneficiários', build: V.beneficiarios },
    { id: 'empreendimentos', rotulo: 'Empreendimentos', build: V.empreendimentos },
    { id: 'qualidade', rotulo: 'Qualidade dos dados', build: V.qualidade },
    { id: 'registros', rotulo: 'Registros', build: V.registros },
  ],
  /** Resumo executivo usado na Visão Geral. */
  resumo(ctx) {
    const k = faixaKpis(ctx), d = painelDestaques(ctx), ev = painelEvolucao(ctx), rk = painelRankingMunicipios(ctx), comp = painelComposicao(ctx);
    const el = h('div', { class: 'pagina' }, k.el, h('div', { class: 'grade g2m' }, d.el, h('div', { class: 'coluna' }, ev.el, h('div', { class: 'grade g2 interna' }, rk.el, comp.el))));
    const ps = [k, d, ev, rk, comp];
    return { el, update: () => ps.forEach(p => p.update()) };
  },
};
