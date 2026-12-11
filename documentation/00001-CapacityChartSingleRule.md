# Especificação de Ajuste: Visão de Capacidade dos Profissionais (Alocações) → Regra Única da US4

> Gerado em: 11/12/2026 · Task: #35440 (Kyroon `e3ad389d`) · Análise de origem: #35439 · US4: #35431
> Alvo analisado: `public/js/modules/capacity-chart.js` (213 linhas) · Branch: `feature/disponibilidade-dias-uteis` (commit `befb26d`)
> Stack: SPA vanilla JS (ES Modules, sem build) + Firebase Firestore + Chart.js (CDN) · Testes: harness HTML em `public/tests/` (import maps + mocks)
> Módulo destino: `capacity_chart` (mantido) consumindo `availability` + `business_days`

---

## 1. Resumo

A aba **Alocações › Visão de Capacidade dos Profissionais** desenha um gráfico de barras horizontais (Chart.js) com o percentual médio de alocação de cada profissional num período (Mês Atual, Próximo Mês, Próximo Trimestre). Hoje o gráfico usa um **cálculo próprio** (`calculateProfessionalCapacity`), diferente da **regra única** da US4 implementada em `public/js/modules/availability.js` e `public/js/core/business-days.js`, já usada pelo Dashboard › Profissionais e pela Busca de Profissionais Disponíveis.

Este ajuste troca o cálculo do gráfico pela regra única e corrige as divergências **DV1, DV2, DV3, DV5 e DV6**. A divergência **DV4** fica **fora do escopo** por decisão do PO (11/12/2026): o período do gráfico continua incluindo os dias passados do mês.

| # | Hoje no gráfico | Passa a ser | Regra |
|---|---|---|---|
| DV1 | Dia útil = seg–sex | seg–sex **sem feriados nacionais** | RN-001 |
| DV2 | Soma alocações de projeto `Concluído` | Ignora essas alocações | RN-002 |
| DV3 | Exibe só `ativo === 'Sim'` (gráfico e filtro) | Exibe se `ativo !== 'Não'` | RN-003 |
| DV5 | Média do % diário **sem limite** | % de capacidade **limitado a 100%/dia**; sobrealocação mostrada pelo **pico** | RN-005, RN-006, RN-007 |
| DV6 | `parseInt(percentual)`; datas por `toISOString()` (UTC) | `Number` (aceita decimal); datas locais 00:00 | RN-008, RN-009 |
| DV4 | Período inclui dias passados | **Sem mudança** (decisão do PO) | RN-004 |

---

## 2. Arquivos Analisados

| Arquivo | Papel | Linhas |
|---|---|---|
| `public/js/modules/capacity-chart.js` | **Alvo.** Cálculo, ordenação, renderização Chart.js e filtro de profissionais | 1–213 |
| `public/js/modules/availability.js` | Regra única da US4 (funções puras): `prepararDados`, `criarJanela`, `alocacaoPorDiaUtil`, `capacidade`, `resumoEquipe` | 1–393 |
| `public/js/core/business-days.js` | Datas locais e dias úteis com feriados nacionais | 1–137 |
| `public/js/modules/dashboard.js` | Consumidor da regra única (cards + tabela) | 9–11, 314–330 |
| `public/js/modules/availability-search.js` | Consumidor da regra única (Busca) | 17–18, 64–90 |
| `public/js/state/app-state.js` | Getters do estado (`getProfissionais`, `getProjetos`, `getAlocacoes`) | 14–24 |
| `public/app.js` | Importa e dispara `populateCapacityFilters` / `renderCapacityChart` nos listeners do Firestore | 99–101, 228–229, 252 |
| `public/index.html` | Cabeçalho do gráfico, filtros de período/ordenação/profissional, canvas | 455–482 |
| `public/tests/mocks/app-state.mock.js` | Mock do estado para o harness (já expõe `getProjetos`) | 4–22 |
| `public/tests/availability.test.html` | Testes da regra única (inclui "alocação passada em projeto Concluído não gera aviso", L330) | 1–477 |
| `public/tests/us4-consistencia.test.html` | Consistência Dashboard × Busca; padrão de relógio simulado (`FakeDate`, L68–75) | 1–455 |

---

## 3. Regras de Negócio

| ID | Descrição | Origem (hoje / regra única) | Criticidade |
|---|---|---|---|
| RN-001 | Dia útil = seg–sex, excluindo feriados nacionais (DV1) | hoje: `capacity-chart.js` L25–30 · regra: `business-days.js` L92–99, L111–120 | alta |
| RN-002 | Alocação em projeto com status `Concluído` não entra no cálculo (DV2) | hoje: `capacity-chart.js` L20, L32–38 (sem filtro) · regra: `availability.js` L149–160 | alta |
| RN-003 | Profissional aparece se `ativo !== 'Não'` — inclusive sem o campo `ativo` (DV3) | hoje: `capacity-chart.js` L14 e L199 · regra: `availability.js` L121 | alta |
| RN-004 | Período do gráfico inclui dias passados (DV4 mantida). Mês Atual = dia 1 ao último dia; Próximo Mês; Próximo Trimestre = 3 meses a partir do próximo | `capacity-chart.js` L63–73 | alta |
| RN-005 | % de capacidade alocada = Σ min(% do dia, 100) ÷ dias úteis (limitado a 100%/dia) (DV5) | hoje: `capacity-chart.js` L38–43 · regra: `availability.js` L264–274 (`pctAlocado`) | alta |
| RN-006 | Sobrealocação exibida pelo **pico** diário (`pctPico`) e indicador `sobrealocado` (% do dia > 100) (DV5) | regra: `availability.js` L266–267 | alta |
| RN-007 | Desvio usado em ordenação e status do tooltip | hoje: `capacity-chart.js` L49, L84–97, L151–156 | média |
| RN-008 | Percentual aceita decimal (`Number`); valor não numérico/negativo é ignorado com `console.warn` (DV6) | hoje: `capacity-chart.js` L38 (`parseInt`) · regra: `availability.js` L52–57, L141–142 | média |
| RN-009 | Datas sempre às 00:00 local, nunca UTC (DV6) | hoje: `capacity-chart.js` L75–76 (`toISOString`) · regra: `business-days.js` L14–45 | média |
| RN-010 | Registro inconsistente (sem nome, data inválida, fim < início) é ignorado com `console.warn`; nunca lança exceção | regra: `availability.js` L115–143 | média |
| RN-011 | Dashboard e Busca continuam com D1 (só de hoje em diante) — o ajuste não pode alterar o comportamento padrão de `prepararDados` | `availability.js` L144; `dashboard.js` L316; `availability-search.js` L75 | alta |

### Detalhamento

#### RN-001 — Dia útil com feriados nacionais (DV1)
- **Hoje**: `if (dow === 0 || dow === 6) continue;` — feriado conta como dia útil e dilui a média.
- **Passa a ser**: dias da janela obtidos por `alocacaoPorDiaUtil` (que usa `listarDiasUteis`/`isDiaUtil`).
- **Bordas**: feriado móvel (Carnaval, Sexta-feira Santa, Corpus Christi); Próximo Trimestre que cruza o ano (feriados do ano seguinte, cache por ano em `business-days.js` L85–90); período sem dia útil → 0 dias, 0%.
- **Exemplo**: dezembro/2026 tem **22** dias úteis (23 dias de seg–sex menos 25/12). Profissional 100% no mês: hoje = 96% (2.200 ÷ 23); depois = **100%**.

#### RN-002 — Projeto Concluído ignorado (DV2)
- **Hoje**: soma todas as alocações do profissional, de qualquer projeto.
- **Passa a ser**: mesmo critério D1.1 de `prepararDados` (`projeto?.status === STATUS_PROJETO_CONCLUIDO` → alocação vai para `inconsistencias` e não para `alocacoes`).
- **Bordas**: projeto inexistente (id órfão) → `projeto` = undefined → alocação **conta** (comportamento atual da regra única, mantido). O gráfico não exibe as `inconsistencias` (fora do escopo; ver §11).

#### RN-003 — Profissional sem campo `ativo` (DV3)
- **Hoje**: `getProfissionais().filter(p => p.ativo === 'Sim')` no gráfico (L14) e no filtro (L199).
- **Passa a ser**: gráfico usa a lista devolvida por `prepararDados` (exclui só `ativo === 'Não'`, L121); o filtro aplica o mesmo critério `p.ativo !== 'Não'`.
- **Bordas**: profissional sem `nome` é descartado por `prepararDados` (RN-010) — no filtro também deve ser descartado para manter coerência (hoje `a.nome.localeCompare` lançaria `TypeError` em L200).

#### RN-004 — Período inclui dias passados (DV4 mantida)
- **Comportamento** (sem mudança funcional): `current` = 1º ao último dia do mês de hoje; `next` = mês seguinte inteiro; `quarter` = 3 meses completos a partir do mês seguinte.
- **Técnica**: a janela é montada **diretamente** como `{ inicio, fim, vazia: false }` (Dates 00:00 local) — **não** usar `criarJanela`, que aplica `max(De, hoje)` (L183–190).
- **Ponto crítico**: `prepararDados` descarta alocações com `fim < hoje` (L144, D1). O gráfico precisa de um parâmetro opcional que desligue esse descarte (ver §8). Sem isso, os dias passados do Mês Atual aparecem com 0%.

#### RN-005 — % de capacidade limitado a 100%/dia (DV5)
- **Fórmula** (já em `capacidade().pctAlocado`): `Σ 8h × min(%dia, 100) ÷ 100 ÷ (diasÚteis × 8h) × 100`.
- **Exibição**: 1 casa decimal (mesmo padrão `_arred1` do Dashboard) — necessário para o Cenário 5 (50,5%). Hoje `Math.round` (L43) arredonda para inteiro.

#### RN-006 — Sobrealocação pelo pico (DV5)
- **Barra azul** = `pctAlocado` (0–100).
- **Barra vermelha** = `max(pctPico − 100, 0)` — excedente do pico diário acima de 100%.
- **Indicador** = `sobrealocado` (algum dia útil com % > 100). Dia com exatamente 100% **não** é sobrealocação (teste existente em `availability.test.html` L238).
- **Atenção visual**: com eixo `stacked: true` (L168, L185), a vermelha começa onde a azul termina. Ex.: Cenário 4 → azul 75% + vermelha 50% = barra até 125%, embora o pico seja 150%. O tooltip deve explicitar os dois números (ver RN-007). Representação alternativa só com acordo do PO (§11, item R-3).

#### RN-007 — Desvio para ordenação e status
- **Hoje**: `deviation = média − 100` (L49); ordenações em L84–97; status do tooltip por faixas em L151–156.
- **Problema**: com o limite de 100%/dia, `pctAlocado − 100` nunca é positivo, e as ordenações "Superalocação"/status "Superalocado" deixariam de funcionar.
- **Regra proposta** (sugestão a validar pelo PO na revisão): `deviation = sobrealocado ? (pctPico − 100) : (pctAlocado − 100)`.
  - `deviation` (Maior Desvio): `|deviation|` desc — mantém.
  - `name`: `localeCompare` — mantém.
  - `overallocation`: `deviation` desc — sobrealocados primeiro, pelo tamanho do pico.
  - `underallocation`: `deviation` asc — mais disponíveis primeiro.
  - Faixas de status do tooltip (L151–156) mantidas sobre o novo `deviation`.
- **Tooltip**: `Capacidade alocada: {pctAlocado}%`, `Pico diário: {pctPico}%` (só quando `sobrealocado`), `Desvio: ±{deviation}%`, status.

#### RN-008 — Percentual decimal (DV6)
- `parseInt('50.5')` = 50 → passa a valer 50,5 via `_percentualValido` (`Number`). `'abc'`, negativo, vazio ou boolean → alocação ignorada com `console.warn` (hoje viraria 0 silenciosamente).

#### RN-009 — Datas locais (DV6)
- `startDate.toISOString().split('T')[0]` (L75–76) converte para UTC: em fuso UTC−3 funciona por acaso (00:00 local = 03:00 UTC), mas falha em fusos positivos. Passa a usar `Date` 00:00 local (`toLocalMidnight`) na janela e `parseISODateLocal` nas alocações (já feito por `prepararDados`).

#### RN-011 — Sem regressão no Dashboard e na Busca
- O novo parâmetro de `prepararDados` tem padrão `false` → chamadas em `dashboard.js` L316 e `availability-search.js` L75 ficam idênticas. Nenhum outro consumidor de `prepararDados` foi localizado (`grep` em `public/**/*.js`).

---

## 4. Acesso a Dados

Não há acesso direto a Firestore no alvo: os dados vêm do estado global já carregado pelos listeners de `app.js`.

| ID | Tipo | Recurso | Arquivo | Linha | Descrição |
|---|---|---|---|---|---|
| DATA-001 | Getter de estado | `profissionais` | `capacity-chart.js` | L14, L198 | `getProfissionais()` |
| DATA-002 | Getter de estado | `alocacoes` | `capacity-chart.js` | L20 | `getAlocacoes()` |
| DATA-003 | Getter de estado (**novo no alvo**) | `projetos` | `app-state.js` | L18 | `getProjetos()` — necessário para DV2 |
| DATA-004 | Listener Firestore (gatilho) | `profissionais`, `alocacoes` | `app.js` | L217–229, L244–252 | Disparam `populateCapacityFilters()` / `renderCapacityChart()` |

### Detalhamento
- **DATA-001/002 (literal)**:
  ```js
  // Source: public/js/modules/capacity-chart.js L14, L20, L198-200
  let profissionais = getProfissionais().filter(p => p.ativo === 'Sim');
  const alocacoes = getAlocacoes().filter(a => a.profissionalId === prof.id);
  const profissionais = getProfissionais()
      .filter(p => p.ativo === 'Sim')
      .sort((a, b) => a.nome.localeCompare(b.nome));
  ```
- **DATA-003**: o import de `capacity-chart.js` (L5) passa a incluir `getProjetos`.
- **DATA-004 — observação**: o listener de **projetos** (`app.js` L234–242) **não** chama `renderCapacityChart()`. Com DV2, mudar o status de um projeto para `Concluído` passa a alterar o gráfico, mas ele só é redesenhado no próximo evento de profissionais/alocações ou ao trocar um filtro. **Recomendação**: acrescentar `renderCapacityChart();` nesse listener (baixo risco).

---

## 5. Funcionalidades

| # | Funcionalidade | Regras (RN) | Dados (DATA) |
|---|---|---|---|
| F1 | Calcular capacidade por profissional no período | RN-001, 002, 003, 004, 005, 006, 008, 009, 010 | DATA-001, 002, 003 |
| F2 | Ordenar (Maior Desvio, Nome, Superalocação, Subalocação) | RN-007 | — (sobre F1) |
| F3 | Renderizar barras azul/vermelha + tooltip | RN-005, 006, 007 | — (sobre F1) |
| F4 | Popular filtro Profissional | RN-003, RN-010 | DATA-001 |
| F5 | Redesenhar ao mudar dados | RN-002 | DATA-004 |
| F6 | Preservar Dashboard e Busca | RN-011 | — |

---

## 6. Mapa de Naming (origem → destino)

| Origem | Destino | Tipo |
|---|---|---|
| `calculateProfessionalCapacity(startDate, endDate, profissionalId)` (privada) | `calculateProfessionalCapacity({ profissionais, alocacoes, projetos, periodo, profissionalId, hoje })` (**exportada**, pura) | função |
| período inline em `renderCapacityChart` (L63–73) | `buildCapacityWindow(periodo, hoje)` (exportada, pura) | função |
| `allocation` (média sem limite) | `allocation` = `pctAlocado` (1 casa) | propriedade |
| — | `peak` = `pctPico` | propriedade |
| — | `overallocated` = `sobrealocado` | propriedade |
| `deviation` | `deviation` (regra RN-007) | propriedade |
| — | `incluirPassado` (parâmetro de `prepararDados`) | parâmetro |

> **Exceção consciente ao naming EN (R-14):** `incluirPassado` segue a convenção em português **já existente** em `availability.js` (`prepararDados`, `incluirInativos`, `hoje`). Misturar idiomas dentro da mesma assinatura seria pior do que manter o padrão do módulo. No `capacity-chart.js`, que já usa nomes em inglês, as novas funções são em inglês.

---

## 7. Onde Mexer

| Ação | Caminho | Papel | Cobre | Depende de |
|---|---|---|---|---|
| refatorar | `public/js/modules/availability.js` | Adicionar `incluirPassado = false` em `prepararDados` (L104) e condicionar o descarte D1 (L144) | RN-004, RN-011 | — |
| refatorar | `public/js/modules/capacity-chart.js` | Trocar o cálculo próprio pela regra única; janela do período; novo `deviation`; tooltip; filtro | RN-001…010 | passo 1 |
| refatorar | `public/index.html` (L455) | Texto do cabeçalho do gráfico | RN-005, RN-006 | passo 2 |
| refatorar | `public/app.js` (L234–242) | `renderCapacityChart()` no listener de projetos (recomendado) | RN-002 / DATA-004 | passo 2 |
| refatorar | `public/tests/availability.test.html` | Casos de `incluirPassado` (padrão `false` inalterado) | RN-004, RN-011 | passo 1 |
| criar | `public/tests/capacity-chart.test.html` | Harness do gráfico (cenários 1–6 + ordenação + filtro) | RN-001…010 | passo 2 |
| — | `public/tests/us4-consistencia.test.html`, `dashboard.test.html`, `availability-search.test.html` | **Somente reexecutar** (sem edição) | RN-011 | passos 1–2 |

**Summaries:**
- `availability.js` — *Summary:* módulo da regra única; ganha um parâmetro opcional para que telas com período histórico (o gráfico) recebam também alocações já encerradas.
- `capacity-chart.js` — *Summary:* passa a ser só "montar janela + chamar a regra única + ordenar + desenhar"; deixa de ter cálculo próprio.
- `index.html` — *Summary:* texto de legenda coerente com o novo significado das barras.
- `app.js` — *Summary:* garante que o gráfico reflita na hora a mudança de status de projeto.
- `capacity-chart.test.html` — *Summary:* testes automatizados do gráfico no harness HTML existente.

### Ordem de execução
1. `availability.js` — parâmetro `incluirPassado` + casos em `availability.test.html`; rodar `availability.test.html` (tudo verde, inclusive L330).
2. `capacity-chart.js` — novas funções puras exportadas e `renderCapacityChart`/`populateCapacityFilters` usando-as.
3. `capacity-chart.test.html` — cenários da §10.
4. `index.html` (cabeçalho) e `app.js` (listener de projetos).
5. Regressão: `us4-consistencia.test.html`, `availability.test.html`, `dashboard.test.html` (e `availability-search.test.html`).
6. Validação manual na tela (Mês Atual de dez/2026 com dados reais).

---

## 8. Contratos-alvo (assinaturas, sem implementação)

```js
// public/js/modules/availability.js
/**
 * @param {boolean} [dados.incluirPassado=false] true = NÃO descarta alocações com fim < hoje (D1).
 *   Usado só pelo gráfico de capacidade (DV4). Dashboard e Busca mantêm o padrão.
 *   D1.1 continua: alocação em projeto Concluído vai para `inconsistencias` (também as passadas, quando true).
 */
export function prepararDados({ profissionais, alocacoes, projetos, hoje, incluirInativos = false, incluirPassado = false } = {})
```

```js
// public/js/modules/capacity-chart.js
/** Janela do período do gráfico (RN-004), Dates 00:00 local, SEM max(De, hoje).
 * @param {'current'|'next'|'quarter'} periodo  @param {Date} [hoje=new Date()]
 * @returns {{ inicio: Date, fim: Date, vazia: false }} */
export function buildCapacityWindow(periodo, hoje)

/** Capacidade por profissional pela regra única (pura, sem DOM).
 * Usa prepararDados({ ..., incluirPassado: true }) + capacidade(prof, janela).
 * @returns {Array<{ id, name, allocation, peak, overallocated, deviation }>}
 *   allocation = pctAlocado (1 casa); peak = pctPico; overallocated = sobrealocado;
 *   deviation = overallocated ? peak - 100 : allocation - 100 (RN-007) */
export function calculateProfessionalCapacity({ profissionais, alocacoes, projetos, periodo, profissionalId = null, hoje })

export function renderCapacityChart()      // assinatura inalterada (lê filtros do DOM e o state)
export function populateCapacityFilters()  // assinatura inalterada; critério ativo !== 'Não' e nome válido
export function initializeCapacityChart()  // inalterada
```

Datasets Chart.js:
- `Capacidade alocada (até 100%/dia)` → `allocation` (azul `#3b82f6`).
- `Pico acima de 100%` → `Math.max(peak - 100, 0)` (vermelho `#ef4444`).

Cabeçalho (`index.html` L455), sugestão: *"Barras azuis = capacidade alocada (até 100% por dia útil) | Barras vermelhas = excedente do pico diário acima de 100%"*.

---

## 9. Entidades / Models

| Origem | Uso no ajuste | Propriedades-chave |
|---|---|---|
| Profissional (Firestore `profissionais`) | entrada de `prepararDados` | `id`, `nome`, `ativo` (`'Sim'`/`'Não'`/ausente) |
| Alocação (Firestore `alocacoes`) | entrada de `prepararDados` | `id`, `profissionalId`, `projetoId`, `dataInicio`, `dataFim` (`yyyy-MM-dd`), `percentual` (string/number) |
| Projeto (Firestore `projetos`) | **novo** no gráfico (DV2) | `id`, `nome`, `status` (`'Concluído'`) |
| Saída `capacidade()` | base da barra | `pctAlocado`, `pctPico`, `sobrealocado`, `diasUteis` |

---

## 10. Checklist de Implementação e Testes

### Implementação
- [ ] `prepararDados`: parâmetro `incluirPassado = false`; L144 vira condicional; JSDoc atualizado.
- [ ] `capacity-chart.js`: import de `prepararDados`, `capacidade` (`availability.js`), `toLocalMidnight` (`business-days.js`) e `getProjetos`.
- [ ] `buildCapacityWindow` substitui L60–76 (sem `toISOString`).
- [ ] `calculateProfessionalCapacity` pura e exportada; filtro por `profissionalId` aplicado após `prepararDados`.
- [ ] `allocation` com 1 casa decimal; `deviation` conforme RN-007; datasets azul/vermelho conforme §8.
- [ ] Tooltip com capacidade alocada, pico (se sobrealocado), desvio e status.
- [ ] `populateCapacityFilters`: `ativo !== 'Não'` e nome válido.
- [ ] `index.html` L455: texto do cabeçalho.
- [ ] `app.js`: `renderCapacityChart()` no listener de projetos.

### Testes — `public/tests/capacity-chart.test.html` (novo; mesmo padrão de `us4-consistencia.test.html`: import map de mocks + `FakeDate` com hoje = sex 11/12/2026)
Testar as funções puras exportadas (não depende do Chart.js). Se `renderCapacityChart` for exercitado, criar stub de `globalThis.Chart` que capture `config.data`.

| # | Cenário (critério de aceite) | Dados | Esperado |
|---|---|---|---|
| T1 | C1 — Feriado (DV1) | 100% de 01/12 a 31/12/2026; período `current` | `allocation` = 100 (22 dias úteis; antes 96) |
| T2 | C2 — Concluído (DV2) | 50% "Em Andamento" + 50% "Concluído", mês inteiro | `allocation` = 50 |
| T3 | C3 — Sem `ativo` (DV3) | profissional sem campo `ativo` | aparece em `calculateProfessionalCapacity` e em `populateCapacityFilters`; `ativo: 'Não'` não aparece |
| T4 | C4 — Sobrealocação parcial (DV5) | 150% em 01–15/12 (11 dias úteis) e 50% em 16–31/12 (11 dias úteis) | `allocation` = 75; `peak` = 150; `overallocated` = true; vermelha = 50; `deviation` = +50 (antes: média ≈ 98, sobrealocação escondida) |
| T5 | C5 — Decimal (DV6) | `percentual: '50.5'` no mês inteiro | `allocation` = 50,5 |
| T6 | C6 — Dias passados (DV4 mantida) | hoje 11/12; 100% de 01/12 a 10/12 | conta 8 dias úteis: `allocation` = 36,4 (8 ÷ 22) — **não** 0 |
| T7 | Janela | `current`/`next`/`quarter` com hoje 11/12/2026 | 01–31/12/2026; 01–31/01/2027; 01/01–31/03/2027 (00:00 local) |
| T8 | Ordenações | conjunto misto (sobre, sub, ideal) | `overallocation` põe sobrealocados primeiro; `underallocation` põe menor `deviation` primeiro; `name` alfabético |
| T9 | Robustez (RN-010) | percentual `'abc'`, data inválida, profissional sem nome | ignorados com `console.warn`, sem exceção |

### Testes — `public/tests/availability.test.html` (acréscimos)
- [ ] `incluirPassado` omitido → alocação com fim < hoje continua descartada (D1 inalterado).
- [ ] `incluirPassado: true` → alocação com fim < hoje é mantida em `alocacoes`.
- [ ] `incluirPassado: true` + projeto `Concluído` no passado → vai para `inconsistencias`, não para `alocacoes`.

### Regressão (C7)
- [ ] `us4-consistencia.test.html`, `availability.test.html`, `dashboard.test.html` e `availability-search.test.html`: 100% verdes, sem editar casos existentes.
- [ ] Verificação manual: Dashboard › Profissionais e Busca com os mesmos valores de antes do ajuste.

---

## 11. Observações e Riscos

| # | Risco / observação | Impacto | Mitigação |
|---|---|---|---|
| R-1 | Alterar `prepararDados` afeta Dashboard e Busca | alto | Parâmetro opcional com padrão `false`; testes de regressão (C7) |
| R-2 | Valores do gráfico mudam para todos (feriados, Concluído, limite 100%) | médio | Esperado pelo ajuste; comunicar aos usuários da tela |
| R-3 | Barra empilhada azul + vermelha não mostra o pico real (ex.: 75 + 50 = 125, pico 150) | médio | Tooltip com o pico explícito; outra representação (ex.: marcador do pico, barras não empilhadas) **só com acordo do PO** |
| R-4 | Regra de `deviation` (RN-007) é proposta desta análise | médio | ⚠️ Validar com o PO na revisão do step; se rejeitada, ajustar só a fórmula e T8 |
| R-5 | Listener de projetos não redesenha o gráfico | baixo | Acrescentar `renderCapacityChart()` em `app.js` (§7) |
| R-6 | `inconsistencias` (alocação em projeto Concluído) não aparecem no gráfico | baixo | Fora do escopo; o Dashboard já sinaliza |
| R-7 | Profissional sem `nome` passa a ser omitido (antes quebrava o `sort`) | baixo | Coerente com RN04 da US4 |
| R-8 | Merge na `dev` | médio | Implementar **nesta mesma branch** (`feature/disponibilidade-dias-uteis`) antes do merge, conforme a task |

**Fora do escopo:** DV4 (período continua incluindo dias passados — decisão do PO de 11/12/2026); mudanças em filtros, cores-base, layout da aba ou na Timeline.

---
> Documento de especificação — NÃO contém implementação. Revisar com o time antes de implementar (step 2 do workflow).
