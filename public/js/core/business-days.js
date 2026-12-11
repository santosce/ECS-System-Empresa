// ===== BUSINESS DAYS (DIAS ÚTEIS) =====
// Utilitário compartilhado de datas e dias úteis.
// Movido de modules/allocations.js (US4 #35431 / task #35433) para ser
// reaproveitado por allocations.js e pelo módulo de disponibilidade.
//
// Regras (US4 — D7/D9):
// - Dia útil = segunda a sexta, excluindo feriados nacionais.
// - Datas sempre às 00:00 no horário LOCAL (nunca UTC).
// - Funções puras: sem DOM e sem acesso ao Firestore.

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const _feriadosCache = new Map();

/** Formata uma Date como 'yyyy-MM-dd' usando o horário local. */
export function toISODateLocal(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Converte 'yyyy-MM-dd' em Date às 00:00 local.
 * Retorna null se a string não estiver no formato ou não for uma data real.
 */
export function parseISODateLocal(str) {
    if (typeof str !== 'string') return null;
    const match = ISO_DATE_RE.exec(str.trim());
    if (!match) return null;
    const ano = Number(match[1]);
    const mes = Number(match[2]);
    const dia = Number(match[3]);
    const date = new Date(ano, mes - 1, dia);
    if (date.getFullYear() !== ano || date.getMonth() !== mes - 1 || date.getDate() !== dia) return null;
    return date;
}

/** Normaliza Date | 'yyyy-MM-dd' para uma nova Date às 00:00 local (ou null se inválida). */
export function toLocalMidnight(value) {
    if (value instanceof Date) {
        if (isNaN(value.getTime())) return null;
        return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    }
    return parseISODateLocal(value);
}

/** Retorna uma nova Date somando `dias` (aceita negativos), mantendo 00:00 local. */
export function addDias(date, dias) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + dias);
}

/** Feriados nacionais do ano ('yyyy-MM-dd'): fixos + Carnaval, Sexta-feira Santa e Corpus Christi. */
export function getFeriadosNacionais(ano) {
    const feriadosFixos = [
        `${ano}-01-01`, `${ano}-04-21`, `${ano}-05-01`, `${ano}-09-07`,
        `${ano}-10-12`, `${ano}-11-02`, `${ano}-11-15`, `${ano}-11-20`, `${ano}-12-25`
    ];

    // Algoritmo de Meeus/Jones/Butcher para a Páscoa
    const a = ano % 19;
    const b = Math.floor(ano / 100);
    const c = ano % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31);
    const dia = ((h + l - 7 * m + 114) % 31) + 1;

    const pascoa = new Date(ano, mes - 1, dia);
    const feriadosMoveis = [
        toISODateLocal(addDias(pascoa, -2)),  // Sexta-feira Santa
        toISODateLocal(addDias(pascoa, -47)), // Carnaval
        toISODateLocal(addDias(pascoa, 60))   // Corpus Christi
    ];

    return [...feriadosFixos, ...feriadosMoveis];
}

function _feriadosDoAno(ano) {
    if (!_feriadosCache.has(ano)) {
        _feriadosCache.set(ano, new Set(getFeriadosNacionais(ano)));
    }
    return _feriadosCache.get(ano);
}

/** true se a data (Date ou 'yyyy-MM-dd') for dia útil (seg–sex e não feriado nacional). */
export function isDiaUtil(value) {
    const date = toLocalMidnight(value);
    if (!date) return false;
    const diaSemana = date.getDay();
    if (diaSemana === 0 || diaSemana === 6) return false;
    return !_feriadosDoAno(date.getFullYear()).has(toISODateLocal(date));
}

/** Próximo dia útil a partir da data (inclusive). Retorna null se a data for inválida. */
export function proximoDiaUtil(value) {
    let date = toLocalMidnight(value);
    if (!date) return null;
    // No máximo alguns dias consecutivos não úteis; o limite evita laço infinito.
    for (let i = 0; i < 31 && !isDiaUtil(date); i++) date = addDias(date, 1);
    return date;
}

/** Lista as Dates (00:00 local) de dias úteis entre início e fim, inclusive. */
export function listarDiasUteis(inicio, fim) {
    const ini = toLocalMidnight(inicio);
    const end = toLocalMidnight(fim);
    if (!ini || !end || ini > end) return [];
    const dias = [];
    for (let d = ini; d <= end; d = addDias(d, 1)) {
        if (isDiaUtil(d)) dias.push(d);
    }
    return dias;
}

/** Quantidade de dias úteis entre início e fim, inclusive ('yyyy-MM-dd' ou Date). */
export function calcularDiasUteis(dataInicio, dataFim) {
    return listarDiasUteis(dataInicio, dataFim).length;
}

export default {
    toISODateLocal,
    parseISODateLocal,
    toLocalMidnight,
    addDias,
    getFeriadosNacionais,
    isDiaUtil,
    proximoDiaUtil,
    listarDiasUteis,
    calcularDiasUteis
};
