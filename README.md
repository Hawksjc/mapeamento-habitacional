# Inteligência Habitacional — DPH

Plataforma web da Diretoria de Políticas Habitacionais. Primeiro módulo: **Entrada Garantida**.
Arquitetura pronta para novos programas (Reforma no Lar, MCMV, Retomada de Obras, Execução Direta, Cheque Esperança…) sem reconstruir o sistema.

## Como executar

Requisitos: **Python 3.9+** (para servir o app; não há `npm install` — o único componente externo, o d3.js, já está em `public/vendor/`).

| Sistema | Comando |
|---|---|
| Windows | duplo clique em `iniciar.bat` |
| Linux / macOS | `./iniciar.sh` |
| Qualquer um | `python serve.py` e abrir http://localhost:8080 |

> Não abra `index.html` direto do disco: o navegador bloqueia a leitura dos dados. Use o servidor acima.
> Para publicar a versão com sincronização automática na Vercel, publique a raiz deste projeto (não apenas `public/`). O site continua estático, mas o módulo Entrada Garantida consulta uma API Python e um cache persistente no Supabase. A execução local continua usando o JSON já incluído no ZIP.

## Atualização da base Entrada Garantida (Vercel + Supabase)

**Fonte oficial:** planilha Google Sheets publicada em CSV (URL em `etl/config/entrada-garantida.json`, chave `fonte_csv_url`; opcionalmente sobrescrita pela variável `FONTE_CSV_URL`).

**Fluxo:** Google Sheets (CSV) → `api/entrada-garantida.py` baixa → ETL Python (`etl/programas/entrada_garantida.py`) → Supabase (`entrada_garantida_cache`, 1 linha JSONB) → `GET /api/entrada-garantida` → painel.

| Rota | Uso |
|---|---|
| `GET /api/entrada-garantida` | Dados do painel (gzip). 503 se ainda não houve sincronização. |
| `GET /api/entrada-garantida?status=1` | Estado da sincronização (última com sucesso, última falha e motivo). |
| `GET` + `Authorization: Bearer CRON_SECRET` | Chamada do Vercel Cron (diária, 06:00 UTC). |
| `POST` + `Authorization: Bearer CRON_SECRET` | Sincronização manual. `?force=1` aceita uma queda brusca no nº de linhas. |

**Variáveis de ambiente (Vercel → Settings → Environment Variables):** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`. Opcional: `FONTE_CSV_URL`. A chave service_role só é usada no backend.

**Segurança dos dados:** a base só é substituída quando download + ETL + validações terminam sem erro. Qualquer falha atualiza apenas `meta.sincronizacao` (status, motivo, etapa, data) e preserva o `dataset`. Se a planilha vier com menos de 50% das linhas da base atual, a troca é recusada (409) até `?force=1`.

**Erros:** o motivo real aparece na resposta (campos `etapa` e `erro`), em `meta.sincronizacao.ultimo_erro` e nos Runtime Logs da Vercel (com traceback).

**Execução local:** continua aceitando `.xlsx` em `dados/entrada-garantida/` (`pip install -r requirements.txt openpyxl` e `python etl/build.py entrada-garantida`).

O ETL valida as colunas obrigatórias e o `id` único; se algo estiver errado, ele interrompe e diz o motivo. **Nenhum registro é descartado**: valores impossíveis são sinalizados como alertas e excluídos apenas dos cálculos afetados.

Arquivos opcionais em `dados/entrada-garantida/` (somente execução local): `oferta_unidades.csv` com colunas `id_empreendimento,unidades_disponibilizadas`.

Parâmetros e regras (valor do subsídio, limites de plausibilidade, prazo de "sem atualização") ficam em `etl/config/entrada-garantida.json`.

## Estrutura

```
iniciar.bat / iniciar.sh / serve.py   execução local
etl/                                   camada de dados (Python)
  build.py                             executa o ETL de todos os programas em etl/config/
  core.py                              utilitários comuns
  config/<programa>.json               parâmetros por programa
  programas/<programa>.py              leitura e tratamento da planilha de cada programa
dados/<programa>/                      planilhas de origem (não distribuídas no ZIP)
public/                                aplicação (site estático)
  index.html, css/app.css
  data/programas.json                  registro de programas -> alimenta a navegação
  data/<programa>/{dataset,meta}.json  dados gerados pelo ETL
  geo/pe-municipios.json               malha municipal de PE (geodata-br, CC0)
etl/geo/pe-municipios.json             cópia da malha usada pelo ETL na Vercel (public/ não vai para a função)
  js/core/                             store.js (dados + filtros) e format.js
  js/ui/                               gráficos (charts.js), filtros, tabela, gaveta
  js/programas/<programa>/             abas e análises do programa (index.js declara tudo)
```

## Incluir um novo programa

1. `etl/config/<id>.json` + `etl/programas/<id_com_underscore>.py` com `build(raiz, cfg)` que grave `public/data/<id>/{dataset,meta}.json` e chame `registra_programa(...)`.
2. `public/js/programas/<id>/index.js` exportando `{ id, filtros, abas, resumo }` (modelo: Entrada Garantida).
3. `python etl/build.py <id>` — o programa aparece sozinho na navegação e na Visão Geral.

## Decisões e regras de cálculo

- **Aprovados** = registros da planilha (todos têm "Aprovado com Subsídio"). **Subsídio estimado** = aprovados × R$ 20.000.
- **Destaques automáticos**: cada um traz a regra aplicada (botão "Regra").
- **Mês em curso** (o da data de referência) aparece tracejado e fica fora do comparativo de ritmo.
- **Renda**: só entram nos cálculos valores válidos (ver aba *Qualidade dos dados*).
- **Privacidade (LGPD)**: nome, CPF, endereço, CEP e complemento **não são carregados** no app; os registros são identificados pelo ID do cadastro. O ZIP não inclui a planilha original.
- Gráficos: barras para rankings, colunas para faixas ordenadas, linhas para séries, histograma para renda, mapa coroplético para território, matrizes para cruzamentos. Cliques em barras, mapa e tabelas aplicam filtros combináveis.

## Pendências e limitações (dependem de informação externa)

1. **Unidades disponibilizadas / disponíveis** (KPI principal do BI atual): não existem na planilha. Fornecer `oferta_unidades.csv` para habilitar.
2. **Valor unitário do subsídio (R$ 20.000)**: deduzido do BI (R$ 612.200.000 ÷ 30.610). Confirmar com a DPH em `etl/config/entrada-garantida.json`.
3. **Divergência com o BI**: o BI de 03/12/2026 mostrava 30.610 aprovados; esta planilha tem 30.622 (12 a mais). Municípios conferidos batem (ex.: Abreu e Lima 289, Belo Jardim 449). Provável defasagem de atualização do BI — a planilha foi tomada como fonte. "Construtoras" (181 no BI × 162 aqui) e "Empreendimentos" (556 × 569) também diferem: o BI deve usar outro cadastro/critério.
4. **Renda gravada como data**: ~1.330 valores de renda foram convertidos em data pelo Excel na origem e não são recuperáveis com segurança; estão sinalizados. Corrigir na fonte.
5. **Bloco de moradia atual** (`cond_*`) é preenchido em só ~33% dos cadastros (e cada vez menos nos recentes); indicadores desse bloco consideram apenas quem respondeu.
6. **Unidade de "tempo no imóvel/município"** não está definida na planilha; esses campos só entram como regra de qualidade.
7. **Brasão oficial**: coloque `public/assets/marca-dph.svg` (ou troque o `<img>` em `index.html`) pelo brasão/identidade oficial; a marca atual é um símbolo genérico provisório.
8. Fernando de Noronha não é exibido no mapa (sem dados no programa).

Fontes de dados geográficos: [tbrugz/geodata-br](https://github.com/tbrugz/geodata-br) (CC0). d3.js © Mike Bostock (ISC).



## Publicação na Vercel com sincronização automática

### 1. Criar o armazenamento persistente no Supabase

1. Abra o projeto Supabase que será usado para este painel.
2. No **SQL Editor**, execute todo o arquivo `supabase-entrada-garantida.sql`.
3. Em **Project Settings → API**, copie a **Project URL** e a chave **service_role** (secret). A chave `service_role` fica somente no servidor; nunca a coloque no JavaScript, em `public/` ou em repositório público.

O cache guarda `dataset` e `meta` em uma única linha JSONB. Assim, uma sincronização válida substitui a versão anterior atomicamente. Se o download, a validação ou o processamento falhar, a base anterior continua disponível.

### 2. Configurar as variáveis na Vercel

Em **Project → Settings → Environment Variables**, cadastre para **Production** (e Preview, se desejar testar):

- `SUPABASE_URL`: URL do projeto Supabase.
- `SUPABASE_SERVICE_ROLE_KEY`: chave `service_role` do Supabase.
- `CRON_SECRET`: uma chave aleatória longa, com pelo menos 32 caracteres. Ela protege a rotina automática e a atualização manual.

Não use `SUPABASE_ANON_KEY` no lugar de `SUPABASE_SERVICE_ROLE_KEY` nesta função. Não inclua os valores reais no ZIP ou no Git.

### 3. Publicar

Conecte o repositório à Vercel e mantenha a **Root Directory** na pasta raiz `dph` (a pasta que contém `vercel.json`). Faça um deploy de produção. O arquivo `vercel.json` registra um Cron diário às 06:00 UTC (03:00 em Pernambuco/Brasília). Os Cron Jobs da Vercel executam apenas em produção.

### 4. Fazer a primeira sincronização

Depois do deploy e da criação da tabela, execute no terminal (substitua a URL do site e o segredo pelos valores reais; não compartilhe o segredo):

```bash
curl -X POST "https://SEU-DOMINIO.vercel.app/api/entrada-garantida" \
  -H "Authorization: Bearer SEU_CRON_SECRET"
```

A resposta deve conter `"ok": true`, o total de registros e o horário da sincronização. Depois disso, o painel passa a carregar a base persistida no Supabase. O botão **Atualizar agora** também poderá ser usado dentro do módulo.

### 5. Monitoramento e comportamento em falhas

- A tela mostra o horário da última sincronização bem-sucedida.
- Se uma tentativa falhar, o status informa a falha e a última base válida permanece disponível.
- O endpoint de leitura não expõe chaves; a chave `service_role` só existe na função Python.
- Alterar dados na planilha não exige novo deploy. Alterar código, configuração do cron ou variáveis de ambiente exige novo deploy quando a Vercel solicitar.

### Desenvolvimento local

`serve.py` continua servindo o JSON incluído em `public/data/entrada-garantida/` quando executado em `localhost`. Para testar a API e a persistência localmente, use a Vercel CLI e configure as três variáveis no ambiente local.
