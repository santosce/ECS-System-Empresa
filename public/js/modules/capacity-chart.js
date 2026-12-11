// ===== CAPACITY CHART MODULE =====
// Módulo de visualização de capacidade de alocação
// Versão 4.1.0

import { getProfissionais, getAlocacoes, getProjetos } from '../state/app-state.js';
import { prepararDados, capacidade } from './availability.js';
import { toLocalMidnight } from '../core/business-days.js';

let capacityChart = null;

/** Arredonda para 1 casa decimal (mesmo padrão do Dashboard). */
function _arred1(valor) {
    return Math.round(valor * 10) / 10;
}

// ===== JANELA DO PERÍODO (RN-004 / RN-009) =====
/**
 * Janela do período do gráfico, em Dates 00:00 local, SEM max(De, hoje):
 * o gráfico exibe também os dias já passados do período (DV4 mantida).
 * - current: 1º ao último dia do mês de hoje
 * - next:    mês seguinte inteiro
 * - quarter: 3 meses completos a partir do mês seguinte
 * @param {'current'|'next'|'quarter'} periodo
 * @param {Date|string} [hoje=new Date()]
 * @returns {{ inicio: Date, fim: Date, vazia: false }}
 */
export function buildCapacityWindow(periodo, hoje = new Date()) {
    const ref = toLocalMidnight(hoje) || toLocalMidnight(new Date());
    const ano = ref.getFullYear();
    const mes = ref.getMonth();

    let inicio, fim;
    if (periodo === 'next') {
        inicio = new Date(ano, mes + 1, 1);
        fim    = new Date(ano, mes + 2, 0);
    } else if (periodo === 'quarter') {
        inicio = new Date(ano, mes + 1, 1);
        fim    = new Date(ano, mes + 4, 0);
    } else {
        inicio = new Date(ano, mes, 1);
        fim    = new Date(ano, mes + 1, 0);
    }
    return { inicio, fim, vazia: false };
}

// ===== CALCULAR CAPACIDADE POR PROFISSIONAL (regra única US4) =====
/**
 * Capacidade por profissional pela regra única de availability.js (pura, sem DOM
 * e sem estado global): feriados (DV1), projeto Concluído ignorado (DV2),
 * ativo !== 'Não' (DV3), limite de 100%/dia (DV5) e percentual decimal/datas locais (DV6).
 * @param {object} params
 * @param {Array} params.profissionais
 * @param {Array} params.alocacoes
 * @param {Array} params.projetos
 * @param {'current'|'next'|'quarter'} params.periodo
 * @param {string|null} [params.profissionalId=null]
 * @param {Date|string} [params.hoje]
 * @returns {Array<{ id, name, allocation, peak, overallocated, deviation }>}
 *   allocation = pctAlocado (1 casa); peak = pctPico; overallocated = sobrealocado;
 *   deviation = overallocated ? peak - 100 : allocation - 100 (RN-007)
 */
export function calculateProfessionalCapacity({
    profissionais = [],
    alocacoes = [],
    projetos = [],
    periodo = 'current',
    profissionalId = null,
    hoje
} = {}) {
    const janela = buildCapacityWindow(periodo, hoje ?? new Date());
    const preparados = prepararDados({ profissionais, alocacoes, projetos, hoje, incluirPassado: true });

    let lista = preparados.profissionais;
    if (profissionalId !== null && profissionalId !== undefined && profissionalId !== '' && profissionalId !== 'all') {
        lista = lista.filter(p => p.id === profissionalId);
    }

    return lista.map(prof => {
        const cap = capacidade(prof, janela);
        const allocation = _arred1(cap.pctAlocado);
        const peak = cap.pctPico;
        const overallocated = cap.sobrealocado;
        return {
            id: prof.id,
            name: prof.nome,
            allocation,
            peak,
            overallocated,
            deviation: _arred1(overallocated ? peak - 100 : allocation - 100)
        };
    });
}

// ===== ORDENAÇÃO (RN-007) =====
/**
 * Ordena (cópia) a saída de calculateProfessionalCapacity pelo critério do filtro.
 * - deviation:       |deviation| desc (maior desvio primeiro)
 * - name:            alfabético (localeCompare pt-BR)
 * - overallocation:  deviation desc (sobrealocados primeiro, pelo tamanho do pico)
 * - underallocation: deviation asc (mais disponíveis primeiro)
 * Critério desconhecido mantém a ordem original.
 * @param {Array<{name:string, deviation:number}>} data
 * @param {'deviation'|'name'|'overallocation'|'underallocation'} criterio
 * @returns {Array}
 */
export function sortCapacityData(data = [], criterio = 'deviation') {
    const lista = [...data];
    switch (criterio) {
        case 'deviation':
            lista.sort((a, b) => Math.abs(b.deviation) - Math.abs(a.deviation));
            break;
        case 'name':
            lista.sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), 'pt-BR'));
            break;
        case 'overallocation':
            lista.sort((a, b) => b.deviation - a.deviation);
            break;
        case 'underallocation':
            lista.sort((a, b) => a.deviation - b.deviation);
            break;
    }
    return lista;
}

// ===== SÉRIES DO GRÁFICO (RN-006) =====
/**
 * Barra azul = allocation (capacidade alocada, já limitada a 100%/dia).
 * Barra vermelha = excedente do pico diário acima de 100% (max(peak - 100, 0)).
 * @param {Array<{allocation:number, peak:number}>} data
 * @returns {{ baseAllocation: number[], overAllocation: number[] }}
 */
export function buildCapacitySeries(data = []) {
    return {
        baseAllocation: data.map(d => Math.min(Number(d.allocation) || 0, 100)),
        overAllocation: data.map(d => _arred1(Math.max((Number(d.peak) || 0) - 100, 0)))
    };
}

// ===== TOOLTIP (RN-006 / RN-007) =====
/** Status por faixa sobre o deviation (faixas mantidas). */
export function capacityStatus(deviation) {
    return deviation > 20  ? '🔴 Crítico - Superalocado'  :
           deviation > 0   ? '🟠 Atenção - Superalocado'  :
           deviation > -20 ? '🟢 Ideal'                   :
           deviation > -40 ? '🔵 Disponível'              :
                             '🔵 Muito Disponível';
}

/**
 * Linhas do tooltip: capacidade alocada, pico diário (só se sobrealocado), desvio e status.
 * @param {{allocation:number, peak:number, overallocated:boolean, deviation:number}} item
 * @returns {string[]}
 */
export function buildCapacityTooltipLines(item) {
    const linhas = [`Capacidade alocada: ${item.allocation}%`];
    if (item.overallocated) linhas.push(`Pico diário: ${item.peak}%`);
    linhas.push(`Desvio: ${item.deviation > 0 ? '+' : ''}${item.deviation}%`);
    linhas.push(capacityStatus(item.deviation));
    return linhas;
}

// ===== PROFISSIONAIS DO FILTRO (DV3) =====
/**
 * Mesmo critério do gráfico: ativo !== 'Não' (ausente conta como ativo) e nome válido
 * (string não vazia — evita TypeError no localeCompare). Ordenado por nome.
 * @param {Array} profissionais
 * @returns {Array}
 */
export function filterCapacityProfessionals(profissionais = []) {
    return (profissionais || [])
        .filter(p => p && p.ativo !== 'Não' && typeof p.nome === 'string' && p.nome.trim() !== '')
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

// ===== RENDERIZAR GRÁFICO =====
export function renderCapacityChart() {
    const periodFilter       = document.getElementById('capacity-period-filter')?.value       || 'current';
    const sortFilter         = document.getElementById('capacity-sort-filter')?.value         || 'deviation';
    const professionalFilter = document.getElementById('capacity-professional-filter')?.value || 'all';

    let data = calculateProfessionalCapacity({
        profissionais: getProfissionais(),
        alocacoes: getAlocacoes(),
        projetos: getProjetos(),
        periodo: periodFilter,
        profissionalId: professionalFilter === 'all' ? null : professionalFilter,
        hoje: new Date()
    });

    data = sortCapacityData(data, sortFilter);

    const labels = data.map(d => d.name);
    const { baseAllocation, overAllocation } = buildCapacitySeries(data);

    if (capacityChart) {
        capacityChart.destroy();
        capacityChart = null;
    }

    const ctx = document.getElementById('capacity-chart-canvas');
    if (!ctx) return;

    const wrapper = document.getElementById('capacity-chart-wrapper');
    if (wrapper) wrapper.style.height = Math.max(500, data.length * 35) + 'px';

    capacityChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: 'Capacidade alocada (até 100%/dia)',
                    data: baseAllocation,
                    backgroundColor: '#3b82f6',
                    borderColor: '#2563eb',
                    borderWidth: 1,
                    barPercentage: 0.5,
                    categoryPercentage: 0.7
                },
                {
                    label: 'Pico acima de 100%',
                    data: overAllocation,
                    backgroundColor: '#ef4444',
                    borderColor: '#dc2626',
                    borderWidth: 1,
                    barPercentage: 0.5,
                    categoryPercentage: 0.7
                }
            ]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: true, position: 'top' },
                tooltip: {
                    // 'index': o tooltip agrupa as 2 barras do profissional e mostra as linhas uma vez
                    mode: 'index',
                    intersect: true,
                    callbacks: {
                        label: function (context) {
                            // Uma vez por item (os 2 datasets compartilham o mesmo tooltip)
                            if (context.datasetIndex !== 0) return null;
                            return buildCapacityTooltipLines(data[context.dataIndex]);
                        }
                    }
                }
            },
            scales: {
                x: {
                    stacked: true,
                    title: {
                        display: true,
                        text: 'Capacidade (%)',
                        font: { size: 14, weight: 'bold' }
                    },
                    grid: {
                        color: function (context) {
                            return context.tick.value === 100 ? '#000' : '#e5e7eb';
                        },
                        lineWidth: function (context) {
                            return context.tick.value === 100 ? 3 : 1;
                        }
                    },
                    ticks: { callback: value => value + '%' }
                },
                y: {
                    stacked: true,
                    ticks: { font: { size: 12 } }
                }
            }
        }
    });
}

// ===== POPULAR FILTRO DE PROFISSIONAIS =====
export function populateCapacityFilters() {
    const profSelect = document.getElementById('capacity-professional-filter');
    if (!profSelect) return;

    const profissionais = filterCapacityProfessionals(getProfissionais());

    profSelect.innerHTML = '<option value="all">Todos os Profissionais</option>' +
        profissionais.map(p => `<option value="${p.id}">${p.nome}</option>`).join('');
}

// ===== INICIALIZAR MÓDULO =====
export function initializeCapacityChart() {
    console.log('📊 Módulo de Gráfico de Capacidade inicializado');

    document.getElementById('capacity-period-filter')?.addEventListener('change', renderCapacityChart);
    document.getElementById('capacity-sort-filter')?.addEventListener('change', renderCapacityChart);
    document.getElementById('capacity-professional-filter')?.addEventListener('change', renderCapacityChart);
}
