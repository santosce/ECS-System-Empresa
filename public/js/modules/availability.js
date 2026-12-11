// ===== AVAILABILITY MODULE =====
// Cálculo ÚNICO de alocação, capacidade e disponibilidade dos profissionais.
// US4 (#35431) / task #35433 — reutilizado pelo Dashboard › Profissionais e
// pela Busca de Profissionais Disponíveis (R0: mesma regra, só muda a janela).
//
// Funções PURAS: sem DOM, sem Firestore e sem estado global. Recebem os dados
// (profissionais, alocações, projetos) e a janela de datas por parâmetro.
//
// Decisões do PO aplicadas:
// - D1   Disponibilidade é sempre de hoje em diante (início da janela = max(De, hoje)).
//        Exceção opt-in (#35440 / RN-004, DV4): `prepararDados({ incluirPassado: true })`
//        mantém alocações com fim < hoje — usado pela Visão de Capacidade, que exibe
//        também os dias passados do período. Padrão `false` (Dashboard e Busca, RN-011).
// - D1.1 Alocação em projeto "Concluído" (de hoje em diante; também as passadas com
//        `incluirPassado`): ignorada no cálculo e devolvida em `inconsistencias`
//        para as telas sinalizarem.
// - D2/D3 Parcial conta proporcionalmente (50% = 0,5 alocado + 0,5 disponível).
// - D4   Sobrealocação: % do dia sem limite para exibição; na capacidade, máx. 100%/dia.
// - D5/D6 Próxima disponibilidade e "Disponível até" calculadas dia útil a dia útil.
// - D7   Capacidade = 8h por dia útil (seg–sex, sem feriados nacionais).
// - D8   Cards usam o dia útil atual (ou o próximo dia útil).
// - D9   Datas às 00:00 local; a alocação inclui o dia de fim.
// - RN04 Registro inconsistente é ignorado com console.warn; nunca lança exceção.
//
// Uso típico:
//   const { profissionais, inconsistencias } = prepararDados({ profissionais, alocacoes, projetos, hoje });
//   const janela = janelaCards(hoje);               // Dashboard (cards)
//   const janela = criarJanela(de, ate, hoje);      // Busca
//   const resumo = resumoEquipe(profissionais, janela);

import {
    toISODateLocal,
    parseISODateLocal,
    toLocalMidnight,
    addDias,
    isDiaUtil,
    proximoDiaUtil,
    listarDiasUteis
} from '../core/business-days.js';

export const HORAS_POR_DIA = 8;
export const STATUS_PROJETO_CONCLUIDO = 'Concluído';
/** Limite de segurança (dias) para as varreduras dia a dia. */
const MAX_DIAS_VARREDURA = 3660;

// ===== HELPERS INTERNOS =====

function _warn(msg, id) {
    try { console.warn(`[availability] ${msg} (id: ${id ?? 'sem id'})`); } catch (_) { /* noop */ }
}

function _hoje(hoje) {
    return toLocalMidnight(hoje ?? new Date()) || toLocalMidnight(new Date());
}

function _percentualValido(valor) {
    if (valor === null || valor === undefined || valor === '' || typeof valor === 'boolean') return null;
    const n = typeof valor === 'number' ? valor : Number(String(valor).trim());
    if (!Number.isFinite(n) || n < 0) return null;
    return n;
}

function _alocacoesDe(prof) {
    return Array.isArray(prof?.alocacoes) ? prof.alocacoes : [];
}

/** % somado (sem limite) do profissional num dia (Date 00:00 local). */
function _percentualNoDia(prof, dia) {
    const t = dia.getTime();
    let soma = 0;
    for (const a of _alocacoesDe(prof)) {
        if (a.inicio.getTime() <= t && t <= a.fim.getTime()) soma += a.percentual;
    }
    return soma;
}

function _ultimoFim(prof) {
    let max = null;
    for (const a of _alocacoesDe(prof)) {
        if (!max || a.fim > max) max = a.fim;
    }
    return max;
}

function _sobrepoe(inc, janela) {
    if (!janela || janela.vazia) return false;
    const ini = parseISODateLocal(inc.dataInicio);
    const fim = parseISODateLocal(inc.dataFim);
    return !!ini && !!fim && ini <= janela.fim && fim >= janela.inicio;
}

// ===== PREPARAÇÃO DOS DADOS (RN04 + D1 + D1.1) =====

/**
 * Valida e normaliza os dados brutos do state, anexando a cada profissional
 * as alocações válidas que contam no cálculo.
 *
 * @param {object} dados
 * @param {Array}  dados.profissionais  registros de Profissionais
 * @param {Array}  dados.alocacoes      registros de Alocações
 * @param {Array}  dados.projetos       registros de Projetos
 * @param {Date|string} [dados.hoje]    data de hoje (default: new Date())
 * @param {boolean} [dados.incluirInativos=false] inclui profissionais com ativo === 'Não'
 * @param {boolean} [dados.incluirPassado=false] mantém alocações que terminam antes de hoje
 *   (desliga o descarte D1). Usado pela Visão de Capacidade (#35440 / RN-004); a regra D1.1
 *   continua valendo: alocação passada em projeto Concluído vai para `inconsistencias`.
 * @returns {{ profissionais: Array, inconsistencias: Array }}
 *   profissionais: cópias rasas com `alocacoes: [{ id, projetoId, projetoNome, inicio, fim, percentual }]`
 *   e `inconsistencias` (D1.1) próprias. Por padrão, alocações que terminam antes de hoje são
 *   descartadas (D1); com `incluirPassado: true` elas são mantidas.
 */
export function prepararDados({ profissionais = [], alocacoes = [], projetos = [], hoje, incluirInativos = false, incluirPassado = false } = {}) {
    const ref = _hoje(hoje);
    const resultado = { profissionais: [], inconsistencias: [] };

    const projetosPorId = new Map();
    for (const p of Array.isArray(projetos) ? projetos : []) {
        if (p && p.id !== undefined && p.id !== null) projetosPorId.set(p.id, p);
    }

    const profsPorId = new Map();
    for (const prof of Array.isArray(profissionais) ? profissionais : []) {
        try {
            if (!prof || typeof prof !== 'object') { _warn('Profissional inválido ignorado', null); continue; }
            if (typeof prof.nome !== 'string' || prof.nome.trim() === '') {
                _warn('Profissional sem nome ignorado', prof.id);
                continue;
            }
            if (!incluirInativos && prof.ativo === 'Não') continue;
            const copia = { ...prof, alocacoes: [], inconsistencias: [] };
            profsPorId.set(prof.id, copia);
            resultado.profissionais.push(copia);
        } catch (e) {
            _warn(`Erro ao processar profissional: ${e?.message}`, prof?.id);
        }
    }

    for (const a of Array.isArray(alocacoes) ? alocacoes : []) {
        try {
            if (!a || typeof a !== 'object') { _warn('Alocação inválida ignorada', null); continue; }
            const prof = profsPorId.get(a.profissionalId);
            if (!prof) continue; // profissional inativo, sem nome ou inexistente

            const inicio = parseISODateLocal(a.dataInicio);
            const fim = parseISODateLocal(a.dataFim);
            if (!inicio || !fim) { _warn('Alocação com data fora de yyyy-MM-dd ignorada', a.id); continue; }
            if (fim < inicio) { _warn('Alocação com data fim anterior ao início ignorada', a.id); continue; }

            const percentual = _percentualValido(a.percentual);
            if (percentual === null) { _warn('Alocação com percentual não numérico ignorada', a.id); continue; }

            if (!incluirPassado && fim < ref) continue; // D1: passado não conta (salvo incluirPassado)

            const projeto = projetosPorId.get(a.projetoId);
            const projetoNome = projeto?.nome || '';

            if (projeto?.status === STATUS_PROJETO_CONCLUIDO) { // D1.1
                const inc = {
                    profissionalId: a.profissionalId,
                    projetoId: a.projetoId,
                    projetoNome,
                    dataInicio: a.dataInicio,
                    dataFim: a.dataFim
                };
                prof.inconsistencias.push(inc);
                resultado.inconsistencias.push(inc);
                continue;
            }

            prof.alocacoes.push({ id: a.id, projetoId: a.projetoId, projetoNome, inicio, fim, percentual });
        } catch (e) {
            _warn(`Erro ao processar alocação: ${e?.message}`, a?.id);
        }
    }

    return resultado;
}

// ===== DATAS E JANELAS (D1 / D8 / D9) =====

/** D8/D9: hoje, se for dia útil; senão, o próximo dia útil (00:00 local). */
export function dataReferenciaCards(hoje) {
    return proximoDiaUtil(_hoje(hoje));
}

/**
 * D1: janela de cálculo com início = max(De, hoje) e fim = Até (inclusive).
 * `vazia` = true quando não há dias a considerar (ex.: Até < hoje ou data inválida).
 * @returns {{ inicio: Date|null, fim: Date|null, vazia: boolean }}
 */
export function criarJanela(de, ate, hoje) {
    const ref = _hoje(hoje);
    const ini = toLocalMidnight(de) || ref;
    const fim = toLocalMidnight(ate);
    const inicio = ini < ref ? ref : ini;
    if (!fim || fim < inicio) return { inicio, fim: fim || null, vazia: true };
    return { inicio, fim, vazia: false };
}

/** Janela dos cards do Dashboard: um único dia, a data de referência (D8). */
export function janelaCards(hoje) {
    const ref = dataReferenciaCards(hoje);
    return { inicio: ref, fim: ref, vazia: false };
}

/**
 * Validação do período da Busca (D1): De não pode ser anterior a hoje e Até ≥ De.
 * @returns {{ valido: boolean, mensagem: string }}
 */
export function validarPeriodoBusca(de, ate, hoje) {
    const ref = _hoje(hoje);
    const ini = toLocalMidnight(de);
    const fim = toLocalMidnight(ate);
    if (!ini || !fim) return { valido: false, mensagem: 'Informe as datas De e Até.' };
    if (ini < ref) return { valido: false, mensagem: 'A data De não pode ser anterior a hoje.' };
    if (fim < ini) return { valido: false, mensagem: 'A data Até não pode ser anterior à data De.' };
    return { valido: true, mensagem: '' };
}

// ===== CÁLCULOS =====

/**
 * % somado do profissional em cada dia útil da janela, SEM limite (D4 — exibição).
 * @returns {Array<{ data: string, percentual: number }>}
 */
export function alocacaoPorDiaUtil(prof, janela) {
    try {
        if (!prof || !janela || janela.vazia) return [];
        return listarDiasUteis(janela.inicio, janela.fim)
            .map(dia => ({ data: toISODateLocal(dia), percentual: _percentualNoDia(prof, dia) }));
    } catch (e) {
        _warn(`Erro em alocacaoPorDiaUtil: ${e?.message}`, prof?.id);
        return [];
    }
}

function _capacidadeVazia() {
    return {
        diasUteis: 0,
        horasPrevistas: 0,
        horasAlocadas: 0,
        horasDisponiveis: 0,
        pessoasEqAlocadas: 0,
        pessoasEqDisponiveis: 0,
        pctAlocado: 0,
        pctPico: 0,
        sobrealocado: false,
        inconsistencias: []
    };
}

/**
 * Capacidade do profissional na janela (D2/D3/D4/D7):
 * - horasPrevistas = dias úteis × 8h
 * - horasAlocadas  = Σ 8h × min(% do dia, 100%)
 * - pessoasEq*     = horas ÷ (dias úteis × 8h)
 * - pctAlocado     = horasAlocadas ÷ horasPrevistas × 100 (limitado a 100%/dia)
 * - pctPico        = maior % diário SEM limite (para exibir sobrealocação)
 * - sobrealocado   = algum dia útil com % > 100
 * - inconsistencias = alocações em projeto Concluído (D1.1) que tocam a janela
 */
export function capacidade(prof, janela) {
    const cap = _capacidadeVazia();
    try {
        if (!prof) return cap;
        cap.inconsistencias = (Array.isArray(prof.inconsistencias) ? prof.inconsistencias : [])
            .filter(inc => _sobrepoe(inc, janela));

        const dias = alocacaoPorDiaUtil(prof, janela);
        cap.diasUteis = dias.length;
        cap.horasPrevistas = dias.length * HORAS_POR_DIA;
        for (const { percentual } of dias) {
            cap.horasAlocadas += HORAS_POR_DIA * Math.min(percentual, 100) / 100;
            if (percentual > cap.pctPico) cap.pctPico = percentual;
            if (percentual > 100) cap.sobrealocado = true;
        }
        cap.horasDisponiveis = cap.horasPrevistas - cap.horasAlocadas;
        if (cap.horasPrevistas > 0) {
            cap.pessoasEqAlocadas = cap.horasAlocadas / cap.horasPrevistas;
            cap.pessoasEqDisponiveis = cap.horasDisponiveis / cap.horasPrevistas;
            cap.pctAlocado = cap.pessoasEqAlocadas * 100;
        }
    } catch (e) {
        _warn(`Erro em capacidade: ${e?.message}`, prof?.id);
    }
    return cap;
}

/**
 * Soma das capacidades da equipe na janela (cards do Dashboard e totais da Busca).
 * Alocados + Disponíveis (pessoas-equivalentes) = totalProfissionais quando há dia útil.
 * @returns {{ totalProfissionais, diasUteis, horasPrevistas, horasAlocadas, horasDisponiveis,
 *   pessoasEqAlocadas, pessoasEqDisponiveis, pctAlocado, pctDisponivel, sobrealocados,
 *   inconsistencias, porProfissional: Array<{ profissional, capacidade }> }}
 */
export function resumoEquipe(profs, janela) {
    const resumo = {
        totalProfissionais: 0,
        diasUteis: 0,
        horasPrevistas: 0,
        horasAlocadas: 0,
        horasDisponiveis: 0,
        pessoasEqAlocadas: 0,
        pessoasEqDisponiveis: 0,
        pctAlocado: 0,
        pctDisponivel: 0,
        sobrealocados: 0,
        inconsistencias: [],
        porProfissional: []
    };
    try {
        const lista = Array.isArray(profs) ? profs.filter(Boolean) : [];
        resumo.diasUteis = janela && !janela.vazia ? listarDiasUteis(janela.inicio, janela.fim).length : 0;
        for (const prof of lista) {
            const cap = capacidade(prof, janela);
            resumo.totalProfissionais++;
            resumo.horasPrevistas += cap.horasPrevistas;
            resumo.horasAlocadas += cap.horasAlocadas;
            resumo.horasDisponiveis += cap.horasDisponiveis;
            resumo.pessoasEqAlocadas += cap.pessoasEqAlocadas;
            resumo.pessoasEqDisponiveis += cap.pessoasEqDisponiveis;
            if (cap.sobrealocado) resumo.sobrealocados++;
            resumo.inconsistencias.push(...cap.inconsistencias);
            resumo.porProfissional.push({ profissional: prof, capacidade: cap });
        }
        if (resumo.horasPrevistas > 0) {
            resumo.pctAlocado = resumo.horasAlocadas / resumo.horasPrevistas * 100;
            resumo.pctDisponivel = resumo.horasDisponiveis / resumo.horasPrevistas * 100;
        }
    } catch (e) {
        _warn(`Erro em resumoEquipe: ${e?.message}`, null);
    }
    return resumo;
}

/**
 * D5: primeiro dia útil a partir de dataRef (inclusive; normalmente hoje) em
 * que o profissional tem % somado < 100. Considera intervalos entre alocações
 * e o término de cada uma.
 * @returns {Date|null} null se dataRef for inválida.
 */
export function proximaDisponibilidade(prof, dataRef) {
    try {
        let dia = proximoDiaUtil(_hoje(dataRef));
        if (!dia) return null;
        const ultimoFim = _ultimoFim(prof);
        for (let i = 0; i < MAX_DIAS_VARREDURA; i++) {
            if (!ultimoFim || dia > ultimoFim) return proximoDiaUtil(dia);
            if (isDiaUtil(dia) && _percentualNoDia(prof, dia) < 100) return dia;
            dia = addDias(dia, 1);
        }
        _warn('proximaDisponibilidade excedeu o limite de varredura', prof?.id);
        return null;
    } catch (e) {
        _warn(`Erro em proximaDisponibilidade: ${e?.message}`, prof?.id);
        return null;
    }
}

/**
 * D6: a partir da próxima disponibilidade (≥ dataRef), último dia útil antes do
 * próximo dia útil em que o profissional volta a ficar 100% (ou mais) alocado.
 * @returns {Date|null} null quando fica disponível sem data de término
 *   (nenhuma alocação futura o ocupa 100%) ou em caso de dado inválido.
 */
export function disponivelAte(prof, dataRef) {
    try {
        const inicio = proximaDisponibilidade(prof, dataRef);
        if (!inicio) return null;
        const ultimoFim = _ultimoFim(prof);
        let ultimoDisponivel = inicio;
        let dia = addDias(inicio, 1);
        for (let i = 0; i < MAX_DIAS_VARREDURA; i++) {
            if (!ultimoFim || dia > ultimoFim) return null;
            if (isDiaUtil(dia)) {
                if (_percentualNoDia(prof, dia) >= 100) return ultimoDisponivel;
                ultimoDisponivel = dia;
            }
            dia = addDias(dia, 1);
        }
        return null;
    } catch (e) {
        _warn(`Erro em disponivelAte: ${e?.message}`, prof?.id);
        return null;
    }
}

export default {
    HORAS_POR_DIA,
    STATUS_PROJETO_CONCLUIDO,
    prepararDados,
    dataReferenciaCards,
    criarJanela,
    janelaCards,
    validarPeriodoBusca,
    alocacaoPorDiaUtil,
    capacidade,
    resumoEquipe,
    proximaDisponibilidade,
    disponivelAte
};
