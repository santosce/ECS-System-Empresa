// ===== TIMELINE MODULE =====
// Módulo de visualização de timeline/Gantt
// Extraído de app.js na refatoração v4.0.0

import { getProfissionais, getProjetos, getAlocacoes, getProjetosByStatus } from '../state/app-state.js';
import { formatDate } from '../core/utils.js';
import { setOpenedFromTimeline } from '../core/navigation.js';
import { openAlocacaoModal } from './allocations.js';

// ===== ESTADO DO FILTRO DE PROFISSIONAIS (multi-seleção) =====
let selectedProfissionais = new Set();
let profOptions = [];          // profissionais ativos ordenados por nome
let profFilterBound = false;   // listeners ligados uma única vez (populate roda a cada snapshot)
let filtersBound = false;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function normalizeText(value) {
    return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Estado de render do filtro de Profissionais. As funções de render abaixo são
 * puras em relação ao estado: recebem `{ selected, options, searchTerm }` e só
 * desenham. Sem argumento, usam o estado do módulo (selectedProfissionais/profOptions).
 *  - selected:   Set|Array de ids selecionados
 *  - options:    profissionais ativos [{ id, nome }] ordenados
 *  - searchTerm: termo de busca (default: valor atual de #timeline-prof-search)
 */
function resolveProfState(state = {}) {
    const selected = state.selected instanceof Set
        ? state.selected
        : new Set(state.selected ?? selectedProfissionais);
    const options = state.options ?? profOptions;
    const searchTerm = state.searchTerm ?? document.getElementById('timeline-prof-search')?.value ?? '';
    return { selected, options, searchTerm };
}

/** Profissionais exibidos pela busca atual (a busca nunca altera a seleção). */
export function getVisibleProfissionais(state) {
    const { options, searchTerm } = resolveProfState(state);
    const term = normalizeText(searchTerm.trim());
    if (!term) return options;
    return options.filter(p => normalizeText(p.nome).includes(term));
}

/** Label do trigger: "Todos" | "N selecionado(s)" | "Todos selecionados". */
export function updateTriggerLabel(state) {
    const label = document.getElementById('timeline-prof-trigger-label');
    if (!label) return;
    const { selected, options } = resolveProfState(state);
    const count = selected.size;
    if (count === 0) label.textContent = 'Todos';
    else if (options.length > 0 && count === options.length) label.textContent = 'Todos selecionados';
    else label.textContent = `${count} selecionado(s)`;
}

/**
 * Checkbox mestre: checked quando todos os visíveis estão marcados,
 * indeterminate quando a seleção dos visíveis é parcial.
 * Ponto de entrada para a camada de lógica (378.2) após mudar o estado.
 */
export function updateSelectAllState(state) {
    const master = document.getElementById('timeline-prof-select-all');
    if (!master) return;
    const resolved = resolveProfState(state);
    const visiveis = getVisibleProfissionais(resolved);
    const marcados = visiveis.filter(p => resolved.selected.has(p.id)).length;
    master.disabled      = visiveis.length === 0;
    master.checked       = visiveis.length > 0 && marcados === visiveis.length;
    master.indeterminate = marcados > 0 && marcados < visiveis.length;
}

/** Lista de checkboxes (1 por profissional visível) em #timeline-prof-list. */
export function renderProfissionalList(state) {
    const list = document.getElementById('timeline-prof-list');
    if (!list) return;
    const resolved = resolveProfState(state);
    const visiveis = getVisibleProfissionais(resolved);
    if (visiveis.length === 0) {
        list.innerHTML = '<p class="px-3 py-2 text-sm text-gray-500">Nenhum profissional encontrado.</p>';
    } else {
        list.innerHTML = visiveis.map(p => `
            <label class="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-gray-100 cursor-pointer">
                <input type="checkbox" class="timeline-prof-option rounded" value="${escapeHtml(p.id)}" ${resolved.selected.has(p.id) ? 'checked' : ''}>
                <span class="truncate">${escapeHtml(p.nome)}</span>
            </label>`).join('');
    }
    updateSelectAllState(resolved);
}

/** Chips dos selecionados (abaixo do trigger), cada um com botão de remoção. */
export function renderChips(state) {
    const chips = document.getElementById('timeline-prof-chips');
    if (!chips) return;
    const { selected, options } = resolveProfState(state);
    chips.innerHTML = options
        .filter(p => selected.has(p.id))
        .map(p => `
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-xs">
                ${escapeHtml(p.nome)}
                <button type="button" class="timeline-prof-chip-remove text-indigo-600 hover:text-indigo-900 font-bold leading-none" data-id="${escapeHtml(p.id)}" aria-label="Remover ${escapeHtml(p.nome)}">&times;</button>
            </span>`).join('');
}

// Aliases internos (mantêm os chamadores existentes)
const updateProfTriggerLabel   = () => updateTriggerLabel();
const updateProfSelectAllState = () => updateSelectAllState();
const renderProfList           = () => renderProfissionalList();
const renderProfChips          = () => renderChips();

/** Sincroniza lista, mestre, chips e label após qualquer mudança de seleção. */
export function syncProfFilterUI() {
    renderProfList();
    renderProfChips();
    updateProfTriggerLabel();
}

function setProfPanelOpen(open) {
    const panel   = document.getElementById('timeline-prof-panel');
    const trigger = document.getElementById('timeline-prof-trigger');
    if (!panel) return;
    panel.classList.toggle('hidden', !open);
    trigger?.setAttribute('aria-expanded', String(open));
    if (open) document.getElementById('timeline-prof-search')?.focus();
}

function bindProfFilter(redraw) {
    if (profFilterBound) return;
    const wrapper = document.getElementById('timeline-prof-filter');
    const trigger = document.getElementById('timeline-prof-trigger');
    const panel   = document.getElementById('timeline-prof-panel');
    const search  = document.getElementById('timeline-prof-search');
    const master  = document.getElementById('timeline-prof-select-all');
    const list    = document.getElementById('timeline-prof-list');
    const chips   = document.getElementById('timeline-prof-chips');
    const clear   = document.getElementById('timeline-prof-clear');
    if (!wrapper || !trigger || !panel) return;
    profFilterBound = true;

    trigger.addEventListener('click', () => setProfPanelOpen(panel.classList.contains('hidden')));

    document.addEventListener('click', (e) => {
        if (!wrapper.contains(e.target)) setProfPanelOpen(false);
    });
    wrapper.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { setProfPanelOpen(false); trigger.focus(); }
    });

    // Busca filtra a lista em tempo real sem alterar a seleção
    search?.addEventListener('input', renderProfList);

    list?.addEventListener('change', (e) => {
        const cb = e.target.closest('.timeline-prof-option');
        if (!cb) return;
        if (cb.checked) selectedProfissionais.add(cb.value);
        else selectedProfissionais.delete(cb.value);
        updateProfSelectAllState();
        renderProfChips();
        updateProfTriggerLabel();
        redraw();
    });

    // "Selecionar todos" atua apenas sobre os profissionais visíveis na busca atual
    master?.addEventListener('change', () => {
        const visiveis = getVisibleProfissionais();
        if (master.checked) visiveis.forEach(p => selectedProfissionais.add(p.id));
        else visiveis.forEach(p => selectedProfissionais.delete(p.id));
        syncProfFilterUI();
        redraw();
    });

    clear?.addEventListener('click', () => {
        selectedProfissionais.clear();
        syncProfFilterUI();
        redraw();
    });

    // Remover chip individual sem reabrir o dropdown
    chips?.addEventListener('click', (e) => {
        const btn = e.target.closest('.timeline-prof-chip-remove');
        if (!btn) return;
        e.stopPropagation();
        selectedProfissionais.delete(btn.dataset.id);
        syncProfFilterUI();
        redraw();
    });
}

// ===== DESENHAR TIMELINE CHART =====
export function drawTimelineChart() {
    const container = document.getElementById('timeline-chart-container');
    if (!container) {
        console.warn('⚠️ Container da timeline não encontrado');
        return;
    }

    if (typeof google === 'undefined' || !google.visualization) {
        console.warn('⚠️ Google Charts não carregado ainda');
        setTimeout(drawTimelineChart, 500);
        return;
    }

    const filterProf   = [...selectedProfissionais];
    const filterProj   = document.getElementById('timeline-filter-projeto')?.value || '';
    const filterPerfil = document.getElementById('timeline-filter-perfil')?.value || '';
    const filterStatus = document.getElementById('timeline-filter-status')?.value || '';
    const filterTime   = document.getElementById('timeline-filter-time')?.value || '';

    let alocacoes = getAlocacoes().filter(a => {
        const prof = getProfissionais().find(p => p.id === a.profissionalId);
        const proj = getProjetos().find(p => p.id === a.projetoId);
        if (!prof || prof.ativo === 'Não' || !prof.nome) return false;
        if (filterProf.length && !filterProf.includes(a.profissionalId)) return false;
        if (filterProj   && a.projetoId      !== filterProj)   return false;
        if (filterPerfil && prof.perfil       !== filterPerfil) return false;
        if (filterStatus && proj?.status      !== filterStatus) return false;
        if (filterTime   && prof.time         !== filterTime)   return false;
        return true;
    });

    alocacoes.sort((a, b) => {
        const profA = getProfissionais().find(p => p.id === a.profissionalId);
        const profB = getProfissionais().find(p => p.id === b.profissionalId);
        return (profA?.nome || '').localeCompare(profB?.nome || '');
    });

    if (alocacoes.length === 0) {
        container.innerHTML = '<p class="text-center text-gray-500 pt-16">Nenhum projeto encontrado para os filtros selecionados.</p>';
        return;
    }

    const dataTable = new google.visualization.DataTable();
    dataTable.addColumn({ type: 'string', id: 'Resource' });
    dataTable.addColumn({ type: 'string', id: 'Name' });
    dataTable.addColumn({ type: 'string', role: 'tooltip', p: { html: true } });
    dataTable.addColumn({ type: 'date', id: 'Start' });
    dataTable.addColumn({ type: 'date', id: 'End' });
    dataTable.addColumn({ type: 'string', role: 'style' });

    // Calcular range global (todas as alocações, sem filtro) para fixar a escala
    const todasAlocacoes = getAlocacoes();
    let globalMin = new Date();
    let globalMax = new Date();

    todasAlocacoes.forEach(a => {
        if (a.dataInicio && a.dataFim) {
            const ini = new Date(a.dataInicio + 'T00:00:00');
            const fim = new Date(a.dataFim + 'T00:00:00');
            if (ini < globalMin) globalMin = ini;
            if (fim > globalMax) globalMax = fim;
        }
    });

    // Margem de 15 dias em cada extremo para respirar
    globalMin.setDate(globalMin.getDate() - 15);
    globalMax.setDate(globalMax.getDate() + 15);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    alocacoes.forEach(aloc => {
        const prof = getProfissionais().find(p => p.id === aloc.profissionalId);
        const proj = getProjetos().find(p => p.id === aloc.projetoId);
        if (!prof || !proj || !prof.nome || !proj.nome) return;

        const inicio = new Date(aloc.dataInicio + 'T00:00:00');
        const fim    = new Date(aloc.dataFim    + 'T00:00:00');

        const tooltip = `
            <div style="padding: 10px; font-family: Arial, sans-serif;">
                <strong>${prof.nome}</strong><br/>
                <strong>Projeto:</strong> ${proj.nome}<br/>
                <strong>Período:</strong> ${formatDate(aloc.dataInicio)} - ${formatDate(aloc.dataFim)}<br/>
                <strong>Alocação:</strong> ${aloc.percentual}%<br/>
                <strong>Horas:</strong> ${aloc.horasEstimadas || 0}h estimadas / ${aloc.horasRealizadas || 0}h realizadas
            </div>
        `;

        dataTable.addRow([prof.nome, proj.nome, tooltip, inicio, fim, null]);
    });

    const options = {
        timeline: {
            showRowLabels: true,
            showBarLabels: true,
            groupByRowLabel: true,
            colorByRowLabel: false
        },
        avoidOverlappingGridLines: false,
        tooltip: { isHtml: true },
        backgroundColor: '#ffffff',
        height: Math.max(600, (alocacoes.length + 1) * 50),
        hAxis: {
            minValue: globalMin,
            maxValue: globalMax
        }
    };

    container.innerHTML = '';
    const chart = new google.visualization.Timeline(container);

    google.visualization.events.addListener(chart, 'select', function () {
        const selection = chart.getSelection();
        if (selection.length === 0) return;

        const row = selection[0].row;
        if (row === null || row === undefined) return;

        const alocacao = alocacoes[row];
        if (!alocacao) {
            console.warn('⚠️ Nenhuma alocação encontrada para a barra selecionada (row:', row, ')');
            return;
        }

        openAlocacaoModal(alocacao);
        setOpenedFromTimeline(true);
    });

    chart.draw(dataTable, options);

    // Ocultar label "undefined" da linha invisível
    function hideUndefinedLabel() {
        const svg = container.querySelector('svg');
        if (!svg) return;
        svg.querySelectorAll('text').forEach(text => {
            const content = text.textContent?.trim();
            if (!content || content === 'undefined') {
                text.textContent = '';
                text.style.visibility = 'hidden';
            }
        });
    }
    setTimeout(hideUndefinedLabel, 100);
    setTimeout(hideUndefinedLabel, 300);
    setTimeout(hideUndefinedLabel, 600);

    setTimeout(() => addTodayLineToTimeline(container, alocacoes), 500);

    console.log('📊 Timeline renderizada com', alocacoes.length, 'alocações');
}

// ===== ADICIONAR LINHA "HOJE" =====
let todayLineRetries = 0;
const MAX_RETRIES = 10;

function addTodayLineToTimeline(container, alocacoes) {
    const svg = container.querySelector('svg');
    if (!svg) {
        if (todayLineRetries < MAX_RETRIES) {
            todayLineRetries++;
            setTimeout(() => addTodayLineToTimeline(container, alocacoes), 300);
        } else {
            todayLineRetries = 0;
        }
        return;
    }
    todayLineRetries = 0;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const oldLine = svg.querySelector('.today-line');
    if (oldLine) oldLine.remove();

    const textElements = svg.querySelectorAll('text');
    const monthMap = { 'jan': 0, 'fev': 1, 'mar': 2, 'abr': 3, 'mai': 4, 'jun': 5,
                       'jul': 6, 'ago': 7, 'set': 8, 'out': 9, 'nov': 10, 'dez': 11 };

    const axisLabels = [];
    let lastYear = new Date().getFullYear();

    textElements.forEach(text => {
        const content = text.textContent.trim();
        const x = parseFloat(text.getAttribute('x'));
        if (isNaN(x)) return;

        if (/^\d{4}$/.test(content)) {
            lastYear = parseInt(content);
            axisLabels.push({ x, type: 'year', year: lastYear });
            return;
        }

        const monthKey = content.toLowerCase().replace('.', '').substring(0, 3);
        if (Object.prototype.hasOwnProperty.call(monthMap, monthKey)) {
            // Extrai o dia do label quando presente (ex: "jan. 4" → 4, "jan." → 1)
            const dayMatch = content.match(/(\d+)\s*$/);
            const day = dayMatch ? parseInt(dayMatch[1]) : 1;
            axisLabels.push({ x, type: 'month', month: monthMap[monthKey], day, text: content });
        }
    });

    axisLabels.sort((a, b) => a.x - b.x);

    let currentYear = new Date().getFullYear();
    axisLabels.forEach(label => {
        if (label.type === 'year') {
            currentYear = label.year;
        } else if (label.type === 'month') {
            label.year = currentYear;
            const prevMonth = axisLabels.filter(l => l.type === 'month' && l.x < label.x).pop();
            if (prevMonth && prevMonth.month > label.month) {
                label.year = prevMonth.year + 1;
                currentYear = label.year;
            }
        }
    });

    const monthLabels = axisLabels.filter(l => l.type === 'month' && l.year);

    let pixelsPerDay = null;
    let refLabel = null;

    for (let i = 0; i < monthLabels.length - 1; i++) {
        const l1 = monthLabels[i];
        const l2 = monthLabels[i + 1];
        const date1 = new Date(l1.year, l1.month, l1.day || 1);
        const date2 = new Date(l2.year, l2.month, l2.day || 1);
        const daysBetween   = (date2 - date1) / (1000 * 60 * 60 * 24);
        const pixelsBetween = l2.x - l1.x;
        if (daysBetween > 0 && pixelsBetween > 0) {
            pixelsPerDay = pixelsBetween / daysBetween;
            refLabel = l1;
            break;
        }
    }

    if (!pixelsPerDay || !refLabel) return;

    const refDate     = new Date(refLabel.year, refLabel.month, refLabel.day || 1);
    const daysFromRef = (today - refDate) / (1000 * 60 * 60 * 24);
    const xPosition   = refLabel.x + (daysFromRef * pixelsPerDay);

    const allBars = svg.querySelectorAll('rect');
    let minY = Infinity, maxY = 0;
    allBars.forEach(bar => {
        const fill   = bar.getAttribute('fill');
        const height = parseFloat(bar.getAttribute('height') || 0);
        const y      = parseFloat(bar.getAttribute('y') || 0);
        if (fill && fill !== 'none' && fill !== '#ffffff' && fill !== 'white' && height > 10 && height < 60) {
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y + height);
        }
    });
    if (minY === Infinity) { minY = 50; maxY = 400; }

    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.classList.add('today-line');
    g.style.pointerEvents = 'none';

    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', xPosition - 15);
    bgRect.setAttribute('y', minY);
    bgRect.setAttribute('width', '30');
    bgRect.setAttribute('height', maxY - minY);
    bgRect.setAttribute('fill', '#fee2e2');
    bgRect.setAttribute('opacity', '0.3');

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', xPosition); line.setAttribute('y1', minY);
    line.setAttribute('x2', xPosition); line.setAttribute('y2', maxY);
    line.setAttribute('stroke', '#dc2626');
    line.setAttribute('stroke-width', '3');
    line.setAttribute('opacity', '0.8');

    const todayLabel = (() => {
        const d = new Date();
        const dd = String(d.getDate()).padStart(2, '0');
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const yy = String(d.getFullYear()).slice(-2);
        return `${dd}/${mm}/${yy}`;
    })();

    const labelBg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    labelBg.setAttribute('x', xPosition + 6); labelBg.setAttribute('y', minY + 5);
    labelBg.setAttribute('width', '62');       labelBg.setAttribute('height', '24');
    labelBg.setAttribute('fill', 'white');
    labelBg.setAttribute('stroke', '#dc2626'); labelBg.setAttribute('stroke-width', '2');
    labelBg.setAttribute('rx', '4');

    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', xPosition + 37); label.setAttribute('y', minY + 22);
    label.setAttribute('fill', '#dc2626');
    label.setAttribute('font-size', '12');
    label.setAttribute('font-weight', 'bold');
    label.setAttribute('text-anchor', 'middle');
    label.textContent = todayLabel;

    g.appendChild(bgRect);
    g.appendChild(line);
    g.appendChild(labelBg);
    g.appendChild(label);
    svg.appendChild(g);

    console.log('🎉 Linha "Hoje" adicionada na timeline');
}

// ===== FILTRO DE PROJETO EM CASCATA PELO STATUS =====
// Repopula o select de Projeto só com os projetos do status informado ('' = todos).
// Mantém a seleção atual se o projeto ainda pertencer à lista; senão volta para "Todos".
export function populateProjectFilterByStatus(status = '') {
    const projSelect = document.getElementById('timeline-filter-projeto');
    if (!projSelect) return;

    const selecionado = projSelect.value;
    const ordenados = getProjetosByStatus(status).filter(p => p.nome);

    projSelect.innerHTML = '<option value="">Todos</option>' +
        ordenados.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.nome)}</option>`).join('');

    projSelect.value = ordenados.some(p => p.id === selecionado) ? selecionado : '';
}

// ===== POPULAR FILTROS =====
export function populateTimelineFilters() {
    const projSelect   = document.getElementById('timeline-filter-projeto');
    const perfilSelect = document.getElementById('timeline-filter-perfil');
    const timeSelect   = document.getElementById('timeline-filter-time');
    const resetBtn     = document.getElementById('timeline-reset-filters');

    // Profissionais: dropdown multi-seleção com busca
    profOptions = [...getProfissionais()]
        .filter(p => p.ativo !== 'Não' && p.nome)
        .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
    // Descarta da seleção quem deixou de estar ativo/existir
    const idsAtivos = new Set(profOptions.map(p => p.id));
    selectedProfissionais.forEach(id => { if (!idsAtivos.has(id)) selectedProfissionais.delete(id); });
    syncProfFilterUI();

    const statusSelect = document.getElementById('timeline-filter-status');
    populateProjectFilterByStatus(statusSelect?.value || '');

    if (perfilSelect) {
        const perfis = [...new Set(getProfissionais()
            .filter(p => p.ativo !== 'Não')
            .map(p => p.perfil)
            .filter(pf => pf)
        )].sort();
        perfilSelect.innerHTML = '<option value="">Todos</option>' +
            perfis.map(pf => `<option value="${pf}">${pf}</option>`).join('');
    }

    if (timeSelect) {
        // Só lista times que possuem pelo menos uma alocação na timeline
        const profsComAlocacao = new Set(getAlocacoes().map(a => a.profissionalId));
        const times = [...new Set(getProfissionais()
            .filter(p => p.ativo !== 'Não' && p.time && profsComAlocacao.has(p.id))
            .map(p => p.time)
        )].sort();
        timeSelect.innerHTML = '<option value="">Todos os Times</option>' +
            times.map(t => `<option value="${t}">${t}</option>`).join('');
    }

    const redraw = () => {
        if (typeof google !== 'undefined' && google.visualization) drawTimelineChart();
    };

    bindProfFilter(redraw);

    // populateTimelineFilters roda a cada atualização de dados: liga os listeners uma única vez
    if (filtersBound) return;
    filtersBound = true;

    [projSelect, perfilSelect, timeSelect].forEach(select => {
        select?.addEventListener('change', redraw);
    });

    resetBtn?.addEventListener('click', () => {
        selectedProfissionais.clear();
        const profSearch = document.getElementById('timeline-prof-search');
        if (profSearch) profSearch.value = '';
        syncProfFilterUI();
        if (projSelect)   projSelect.value   = '';
        if (perfilSelect) perfilSelect.value = '';
        if (timeSelect)   timeSelect.value   = '';
        if (statusSelect) statusSelect.value = 'Em Andamento';
        populateProjectFilterByStatus(statusSelect?.value || '');
        redraw();
    });

    // Status do Projeto (opções estáticas no HTML): atualiza a lista de Projeto em cascata
    statusSelect?.addEventListener('change', () => {
        populateProjectFilterByStatus(statusSelect.value);
        redraw();
    });
}

// ===== INICIALIZAR MÓDULO =====
export function initializeTimelineModule() {
    console.log('📈 Módulo de Timeline inicializado');

    // Expor globalmente para app.js e allocations.js chamarem
    window.drawTimelineChart = drawTimelineChart;
}

// ===== EXPORT DEFAULT =====
export default {
    drawTimelineChart,
    populateTimelineFilters,
    initializeTimelineModule
};
