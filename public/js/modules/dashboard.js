// ===== DASHBOARD MODULE =====
// Módulo de dashboard com gráficos e análises
// VERSÃO REORGANIZADA v4.1.0 - 2 tabs apenas (Projetos e Profissionais)

import { getProfissionais, getProjetos, getAlocacoes } from '../state/app-state.js';
import { formatDate, showNotification } from '../core/utils.js';
import { toISODateLocal, toLocalMidnight, addDias } from '../core/business-days.js';
import {
    prepararDados,
    dataReferenciaCards,
    janelaCards,
    resumoEquipe,
    proximaDisponibilidade,
    disponivelAte
} from './availability.js';

// ===== VARIÁVEIS DE GRÁFICOS =====
let projectGanttChart = null;

// Filtro atual do Gantt
let currentGanttFilter = 'andamento';

// ===== FUNÇÃO PRINCIPAL: ATUALIZAR DASHBOARD =====
export function updateDashboard() {
    console.log('📊 Atualizando dashboard...');
    
    // Atualizar visão de Projetos
    updateProjectsView();
    
    // Atualizar visão de Profissionais
    updateProfessionalsView();
}

// ===== ATUALIZAR VISÃO DE PROJETOS =====
function updateProjectsView() {
    const projetos = getProjetos();
    const today = new Date();
    const sixMonthsAgo = new Date(today);
    sixMonthsAgo.setMonth(today.getMonth() - 6);
    
    // Total de projetos
    const totalProjetos = projetos.length;
    
    // Projetos ativos (não concluídos)
    const projetosAtivos = projetos.filter(p => p.status !== 'Concluído').length;
    
    // Projetos concluídos nos últimos 6 meses
    const projetosConcluidos = projetos.filter(p => {
        if (p.status !== 'Concluído') return false;
        const dataFimStr = p.fimReal || p.fimPrevisto;
        if (!dataFimStr) return false;
        const dataFim = new Date(dataFimStr);
        return dataFim >= sixMonthsAgo;
    }).length;
    
    // Atualizar cards
    const elTotalProj = document.querySelector('[data-metric="dash-total-projetos"]');
    const elAtivos = document.querySelector('[data-metric="dash-projetos-ativos"]');
    const elConcluidos = document.querySelector('[data-metric="dash-projetos-concluidos"]');
    
    if (elTotalProj) elTotalProj.textContent = totalProjetos;
    if (elAtivos) elAtivos.textContent = projetosAtivos;
    if (elConcluidos) elConcluidos.textContent = projetosConcluidos;
    
    // Breakdown por status
    updateProjectStatusBreakdown();
    
    // Atualizar Gantt
    updateProjectGanttChart();
}

// ===== BREAKDOWN DE STATUS DE PROJETOS =====
function updateProjectStatusBreakdown() {
    const container = document.getElementById('project-status-breakdown');
    if (!container) return;
    
    const projetos = getProjetos().filter(p => p.status !== 'Concluído');
    const statusCount = {};
    
    projetos.forEach(p => {
        const status = p.status || 'Sem Status';
        statusCount[status] = (statusCount[status] || 0) + 1;
    });
    
    const statusColors = {
        'Planejamento': 'text-blue-600',
        'Em Andamento': 'text-green-600',
        'Pausado': 'text-orange-600',
        'Sem Status': 'text-gray-600'
    };
    
    container.innerHTML = Object.entries(statusCount)
        .map(([status, count]) => `
            <div class="flex justify-between items-center">
                <span class="text-gray-600">${status}</span>
                <span class="font-semibold ${statusColors[status] || 'text-gray-600'}">${count}</span>
            </div>
        `).join('');
}

// ===== GRÁFICO GANTT DE PROJETOS =====
function updateProjectGanttChart() {
    const container = document.getElementById('project-gantt-chart');
    if (!container) return;

    // Aguardar Google Charts Timeline estar disponível
    if (typeof google === 'undefined' || !google.visualization || !google.visualization.Timeline) {
        setTimeout(updateProjectGanttChart, 500);
        return;
    }

    // Aguardar container ter largura real (pode ser 0 se DOM ainda não layoutou)
    if (container.offsetWidth === 0) {
        setTimeout(updateProjectGanttChart, 200);
        return;
    }

    const projetos = getProjetos();
    let projetosFiltrados = [];

    if (currentGanttFilter === 'andamento') {
        projetosFiltrados = projetos.filter(p => p.status === 'Em Andamento' || p.status === 'Não Iniciado');
    } else if (currentGanttFilter === 'concluidos') {
        projetosFiltrados = projetos.filter(p => p.status === 'Concluído');
    } else {
        projetosFiltrados = projetos;
    }

    // Apenas projetos com datas previstas válidas (campos reais do Firestore)
    projetosFiltrados = projetosFiltrados.filter(p => p.inicioPrevisto && p.fimPrevisto);

    if (projetosFiltrados.length === 0) {
        container.innerHTML = '<div class="flex items-center justify-center h-64 text-gray-500">Nenhum projeto encontrado para este filtro</div>';
        return;
    }

    const alocacoes = getAlocacoes();

    const dataTable = new google.visualization.DataTable();
    dataTable.addColumn({ type: 'string', id: 'Projeto' });
    dataTable.addColumn({ type: 'string', id: 'Status' });
    dataTable.addColumn({ type: 'string', role: 'tooltip', p: { html: true } });
    dataTable.addColumn({ type: 'date',   id: 'Inicio' });
    dataTable.addColumn({ type: 'date',   id: 'Fim' });

    projetosFiltrados.forEach(projeto => {
        const inicioStr = projeto.inicioReal || projeto.inicioPrevisto;
        const fimStr    = projeto.fimReal    || projeto.fimPrevisto;
        const [ay, am, ad] = inicioStr.split('-').map(Number);
        const [zy, zm, zd] = fimStr.split('-').map(Number);

        // Profissionais alocados neste projeto (sem repetição e sem percentual)
        const profsAlocados = [...new Set(
            alocacoes
                .filter(a => a.projetoId === projeto.id)
                .map(a => {
                    const prof = getProfissionais().find(p => p.id === a.profissionalId);
                    return prof ? prof.nome : null;
                })
                .filter(Boolean)
        )];

        const labelInicio = projeto.inicioReal
            ? `<strong>Início Real:</strong> ${formatDate(projeto.inicioReal)}<br/><strong>Início Previsto:</strong> ${formatDate(projeto.inicioPrevisto)}`
            : `<strong>Início Previsto:</strong> ${formatDate(projeto.inicioPrevisto)}`;

        const labelFim = projeto.fimReal
            ? `<strong>Fim Real:</strong> ${formatDate(projeto.fimReal)}<br/><strong>Fim Previsto:</strong> ${formatDate(projeto.fimPrevisto)}`
            : `<strong>Fim Previsto:</strong> ${formatDate(projeto.fimPrevisto)}`;

        const tooltip = `
            <div style="padding:10px; font-family:Arial,sans-serif; min-width:200px;">
                <strong style="font-size:13px;">${projeto.nome}</strong><br/>
                <hr style="margin:6px 0; border-color:#eee;"/>
                <strong>Status:</strong> ${projeto.status || '—'}<br/>
                ${labelInicio}<br/>
                ${labelFim}<br/>
                <strong>Cliente:</strong> ${projeto.cliente || '—'}<br/>
                <strong>Tipo:</strong> ${projeto.tipo || '—'}<br/>
                ${profsAlocados.length > 0
                    ? `<hr style="margin:6px 0; border-color:#eee;"/><strong>Profissionais:</strong><br/>${profsAlocados.map(p => `• ${p}`).join('<br/>')}`
                    : ''}
            </div>
        `;

        dataTable.addRow([
            projeto.nome,
            projeto.status || 'Sem Status',
            tooltip,
            new Date(ay, am - 1, ad),
            new Date(zy, zm - 1, zd),
        ]);
    });

    const rowHeight = 42;
    const chartHeight = Math.max(200, projetosFiltrados.length * rowHeight + 50);

    const options = {
        timeline: {
            showRowLabels: true,
            groupByRowLabel: false,
            barLabelStyle: { fontSize: 11 },
        },
        tooltip: { isHtml: true },
        width: container.offsetWidth,
        height: chartHeight,
        backgroundColor: '#fafafa',
        colors: ['#4f46e5', '#06b6d4', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'],
    };

    // Ajustar altura do container para evitar scroll interno desnecessário
    container.style.height = chartHeight + 'px';

    if (projectGanttChart) {
        projectGanttChart.clearChart();
    }

    projectGanttChart = new google.visualization.Timeline(container);
    projectGanttChart.draw(dataTable, options);
    console.log(`📊 Gantt renderizado: ${projetosFiltrados.length} projetos, filtro: ${currentGanttFilter}`);
}

// ===== VISÃO DE PROFISSIONAIS (regra única — módulo availability.js) =====
// Task #35434: cards Alocados/Disponíveis, alerta e tabela de Profissionais
// Disponíveis usam o MESMO cálculo (D1, D2, D3, D5, D6, D7, D8). O módulo é
// chamado UMA vez por renderização (updateProfessionalsView) com a mesma data
// de referência; os filtros da tabela apenas re-filtram o resultado em cache.

/** Horizonte (dias corridos) do grupo "Disponíveis em Breve". */
export const HORIZONTE_DISPONIVEIS_DIAS = 60;

export const MSG_SEM_DISPONIVEIS = 'Nenhum profissional disponível no momento';
export const MSG_FILTRO_SEM_RESULTADO = 'Nenhum profissional encontrado para os filtros aplicados';
export const MSG_ERRO_TABELA = 'Não foi possível carregar os profissionais disponíveis. Atualize a página e tente novamente.';

const DIAS_SEMANA_ABREV = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Resultado da última renderização (cards + tabela). */
let _visaoAtual = null;
/** Linhas exibidas na tabela (base da exportação Excel). */
let _linhasExibidas = [];

function _arred1(n) {
    return Math.round((Number(n) || 0) * 10) / 10;
}

/** 1,5 — número com 1 casa decimal em pt-BR. */
export function formatarDecimal1(n) {
    return _arred1(n).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** 'seg 14/12' */
export function formatarReferencia(data) {
    if (!(data instanceof Date) || isNaN(data.getTime())) return '—';
    const dd = String(data.getDate()).padStart(2, '0');
    const mm = String(data.getMonth() + 1).padStart(2, '0');
    return `${DIAS_SEMANA_ABREV[data.getDay()]} ${dd}/${mm}`;
}

function _formatarData(data) {
    return data instanceof Date && !isNaN(data.getTime()) ? formatDate(toISODateLocal(data)) : '—';
}

function _escapeHtml(valor) {
    return String(valor ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** % somado (sem limite) das alocações do profissional (já preparadas) que cobrem a data. */
function _percentualNaData(prof, data) {
    const t = data.getTime();
    return (prof.alocacoes || [])
        .filter(a => a.inicio.getTime() <= t && t <= a.fim.getTime())
        .reduce((soma, a) => soma + a.percentual, 0);
}

/** Texto do aviso D1.1 para as alocações em projeto Concluído do profissional. */
export function textoAvisoConcluido(inconsistencias) {
    return (inconsistencias || [])
        .map(inc => `Alocação em projeto concluído: ${inc.projetoNome || 'Projeto Desconhecido'} (${formatDate(inc.dataInicio)} a ${formatDate(inc.dataFim)})`)
        .join('\n');
}

/**
 * Valores dos cards a partir do resumo do módulo, garantindo
 * Alocados + Disponíveis = Total (pessoas, horas e %) após o arredondamento.
 */
export function valoresCards(resumo) {
    const total = resumo?.totalProfissionais || 0;
    const pessoasAlocadas = _arred1(resumo?.pessoasEqAlocadas);
    const horasAlocadas = _arred1(resumo?.horasAlocadas);
    const pctAlocado = resumo?.horasPrevistas > 0 ? _arred1(resumo.pctAlocado) : 0;
    return {
        total,
        pessoasAlocadas,
        pessoasDisponiveis: _arred1(total - pessoasAlocadas),
        horasAlocadas,
        horasDisponiveis: _arred1((resumo?.horasPrevistas || 0) - horasAlocadas),
        pctAlocado,
        pctDisponivel: resumo?.horasPrevistas > 0 ? _arred1(100 - pctAlocado) : 0
    };
}

/**
 * Calcula, numa única passada pelo módulo de disponibilidade, os dados dos
 * cards e as linhas da tabela de Profissionais Disponíveis. Função pura.
 *
 * @returns {{ referencia: Date, resumo: object, cards: object, linhas: Array }}
 */
export function calcularVisaoProfissionais({ profissionais = [], alocacoes = [], projetos = [], hoje = new Date() } = {}) {
    const hojeRef = toLocalMidnight(hoje) || toLocalMidnight(new Date());
    const { profissionais: profs } = prepararDados({ profissionais, alocacoes, projetos, hoje: hojeRef });

    const referencia = dataReferenciaCards(hojeRef);                    // D8
    const resumo = resumoEquipe(profs, janelaCards(hojeRef));           // D2/D3/D7
    const limite = addDias(hojeRef, HORIZONTE_DISPONIVEIS_DIAS);

    const linhas = [];
    for (const { profissional: prof, capacidade: cap } of resumo.porProfissional) {
        const disponivelAgora = cap.pessoasEqDisponiveis > 0;
        const disponivelDe = disponivelAgora ? referencia : proximaDisponibilidade(prof, referencia); // D5
        if (!disponivelDe || disponivelDe > limite) continue;

        const ate = disponivelAte(prof, disponivelDe);                   // D6
        const pctAtual = cap.pctPico;                                    // % do dia de referência (sem limite — D4)
        const pctNoInicio = disponivelAgora ? pctAtual : _percentualNaData(prof, disponivelDe);
        const pctDisponivel = Math.max(0, 100 - Math.min(pctNoInicio, 100));

        const alocacoesOrdenadas = [...prof.alocacoes].sort((a, b) => a.inicio - b.inicio);
        const proxima = alocacoesOrdenadas.find(a => a.inicio > disponivelDe) || null;
        const ultimoFim = alocacoesOrdenadas.reduce((max, a) => (!max || a.fim > max ? a.fim : max), null);

        linhas.push({
            id: prof.id,
            nome: prof.nome || '',
            perfil: prof.perfil || '',
            alocadoAte: ultimoFim ? _formatarData(ultimoFim) : '—',
            percentualAtual: Math.round(pctAtual),
            disponivelDe: _formatarData(disponivelDe),
            disponivelAte: ate ? _formatarData(ate) : '∞',
            percentualDisponivel: Math.round(pctDisponivel),
            proximaData: proxima ? _formatarData(proxima.inicio) : '—',
            percentualProxima: proxima ? `${Math.round(_percentualNaData(prof, proxima.inicio))}%` : '—',
            proximoProjeto: proxima ? (proxima.projetoNome || 'Projeto Desconhecido') : 'Sem alocação',
            isAvailableNow: disponivelAgora,
            aviso: textoAvisoConcluido(prof.inconsistencias)               // D1.1
        });
    }

    const porNome = (a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
    const agora = linhas.filter(l => l.isAvailableNow).sort(porNome);
    const emBreve = linhas.filter(l => !l.isAvailableNow).sort(porNome);

    return { referencia, resumo, cards: valoresCards(resumo), linhas: [...agora, ...emBreve] };
}

/** Filtro de nome/perfil da tabela, tolerante a nome/perfil vazio. */
export function filtrarLinhas(linhas, filtroNome = '', filtroPerfil = '') {
    const nome = String(filtroNome || '').toLowerCase().trim();
    return (linhas || []).filter(l =>
        (!nome || String(l.nome || '').toLowerCase().includes(nome)) &&
        (!filtroPerfil || l.perfil === filtroPerfil)
    );
}

// ===== ATUALIZAR VISÃO DE PROFISSIONAIS =====
function updateProfessionalsView() {
    try {
        _visaoAtual = calcularVisaoProfissionais({
            profissionais: getProfissionais(),
            alocacoes: getAlocacoes(),
            projetos: getProjetos(),
            hoje: new Date()
        });
    } catch (e) {
        console.error('❌ Erro ao calcular a visão de Profissionais:', e);
        _visaoAtual = null;
    }

    updateProfessionalCards(_visaoAtual);
    updateAvailabilityAlert(_visaoAtual);

    // Breakdown por perfil
    updateProfileBreakdown();

    // Atualizar opções do select de perfil (caso dados ainda não existissem no setup)
    const perfilSelect = document.getElementById('disp-filter-perfil');
    if (perfilSelect) {
        const valorAtual = perfilSelect.value;
        const perfis = [...new Set(getProfissionais().filter(p => p.ativo !== 'Não').map(p => p.perfil).filter(Boolean))].sort();
        perfilSelect.innerHTML = '<option value="">Todos os Perfis</option>' +
            perfis.map(pf => `<option value="${_escapeHtml(pf)}">${_escapeHtml(pf)}</option>`).join('');
        perfilSelect.value = valorAtual;
    }

    // Renderizar tabela de disponíveis (reaproveita o mesmo cálculo)
    renderAvailableProfessionals();
}

// ===== CARDS ALOCADOS / DISPONÍVEIS =====
function updateProfessionalCards(visao) {
    const c = visao?.cards || valoresCards(null);
    const set = (metric, valor) => {
        document.querySelectorAll(`[data-metric="${metric}"]`).forEach(el => { el.textContent = valor; });
    };

    set('dash-total-profs', c.total);
    set('dash-total-profs-perfil', c.total);
    set('dash-profs-alocados', formatarDecimal1(c.pessoasAlocadas));
    set('dash-profs-desalocados', formatarDecimal1(c.pessoasDisponiveis));
    set('dash-horas-alocadas', formatarDecimal1(c.horasAlocadas));
    set('dash-horas-disponiveis', formatarDecimal1(c.horasDisponiveis));
    set('dash-percent-alocados', formatarDecimal1(c.pctAlocado));
    set('dash-percent-desalocados', formatarDecimal1(c.pctDisponivel));
    set('dash-ref-cards', visao ? `Referência: ${formatarReferencia(visao.referencia)}` : '');
}

// ===== RENDERIZAR TABELA DE PROFISSIONAIS DISPONÍVEIS =====
function renderAvailableProfessionals() {
    const tbody = document.getElementById('profissionais-disponiveis-table');
    if (!tbody) return;

    const mensagem = (texto, cor = 'text-gray-500') =>
        `<tr><td colspan="9" class="px-6 py-8 text-center ${cor}">${_escapeHtml(texto)}</td></tr>`;

    try {
        if (!_visaoAtual) throw new Error('Visão de profissionais indisponível');

        const filterNome = document.getElementById('disp-filter-nome')?.value || '';
        const filterPerfil = document.getElementById('disp-filter-perfil')?.value || '';
        const linhas = filtrarLinhas(_visaoAtual.linhas, filterNome, filterPerfil);
        _linhasExibidas = linhas;

        if (linhas.length === 0) {
            const filtrosAtivos = filterNome.trim() !== '' || filterPerfil !== '';
            tbody.innerHTML = mensagem(filtrosAtivos ? MSG_FILTRO_SEM_RESULTADO : MSG_SEM_DISPONIVEIS);
            return;
        }

        const perfilBadges = {
            'Desenvolvedor': 'bg-blue-100 text-blue-800',
            'Designer':      'bg-pink-100 text-pink-800',
            'PO':            'bg-orange-100 text-orange-800',
            'QA':            'bg-green-100 text-green-800',
            'Arquiteto':     'bg-purple-100 text-purple-800'
        };

        const renderRow = (l) => {
            const corAtual = l.percentualAtual >= 100 ? 'text-red-600' : l.percentualAtual > 0 ? 'text-amber-600' : 'text-green-600';
            const corDisp  = l.percentualDisponivel === 100 ? 'text-green-600' : l.percentualDisponivel > 0 ? 'text-amber-600' : 'text-red-600';
            const aviso = l.aviso
                ? ` <span class="cursor-help" data-aviso="concluido" title="${_escapeHtml(l.aviso)}">⚠️</span>`
                : '';
            return `
        <tr class="border-b hover:bg-gray-50">
            <td class="px-6 py-4 font-medium text-gray-900"><span data-col="nome">${_escapeHtml(l.nome)}</span>${aviso}</td>
            <td class="px-6 py-4">
                <span class="px-2 py-1 text-xs font-semibold rounded-full ${perfilBadges[l.perfil] || 'bg-gray-100 text-gray-800'}">
                    ${_escapeHtml(l.perfil || '—')}
                </span>
            </td>
            <td class="px-6 py-4 text-sm text-gray-500">${l.alocadoAte}</td>
            <td class="px-6 py-4 text-sm text-center">
                <span class="font-semibold ${corAtual}">${l.percentualAtual}%</span>
            </td>
            <td class="px-6 py-4 text-sm">
                <span class="font-semibold ${l.disponivelAte === '∞' ? 'text-red-600' : 'text-gray-700'}">
                    ${l.disponivelDe} — ${l.disponivelAte}
                </span>
            </td>
            <td class="px-6 py-4 text-sm text-center">
                <span class="font-semibold ${corDisp}">${l.percentualDisponivel}%</span>
            </td>
            <td class="px-6 py-4 text-sm text-gray-500">${l.proximaData}</td>
            <td class="px-6 py-4 text-sm text-center">
                <span class="${l.percentualProxima === '—' ? 'text-gray-400' : 'font-semibold text-gray-700'}">${l.percentualProxima}</span>
            </td>
            <td class="px-6 py-4 text-sm ${l.proximoProjeto === 'Sem alocação' ? 'text-red-600 italic' : 'text-gray-700'}">
                ${_escapeHtml(l.proximoProjeto)}
            </td>
        </tr>`;
        };

        const agora = linhas.filter(l => l.isAvailableNow);
        const emBreve = linhas.filter(l => !l.isAvailableNow);
        let html = '';

        if (agora.length > 0) {
            html += `<tr class="bg-green-50"><td colspan="9" class="px-6 py-2 text-xs font-bold text-green-700 uppercase tracking-wider">Disponíveis Agora</td></tr>`;
            html += agora.map(renderRow).join('');
        }

        if (emBreve.length > 0) {
            html += `<tr class="bg-amber-50"><td colspan="9" class="px-6 py-2 text-xs font-bold text-amber-700 uppercase tracking-wider">Disponíveis em Breve</td></tr>`;
            html += emBreve.map(renderRow).join('');
        }

        tbody.innerHTML = html;
        console.log(`✅ ${agora.length} disponíveis agora, ${emBreve.length} em breve`);
    } catch (e) {
        console.error('❌ Erro ao montar a tabela de Profissionais Disponíveis:', e);
        _linhasExibidas = [];
        tbody.innerHTML = mensagem(MSG_ERRO_TABELA, 'text-red-600');
    }
}

// ===== ATUALIZAR ALERTA DE DISPONIBILIDADE =====
// Usa exatamente o mesmo número do card Disponíveis (pessoas-equivalentes).
function updateAvailabilityAlert(visao) {
    const alert = document.getElementById('availability-alert');
    const alertText = document.getElementById('availability-alert-text');

    if (!alert || !alertText) return;

    const disponiveis = visao?.cards?.pessoasDisponiveis || 0;

    if (disponiveis > 0) {
        alert.classList.remove('hidden');
        alertText.textContent = textoAlertaDisponibilidade(visao);
    } else {
        alert.classList.add('hidden');
    }
}

/** Texto do alerta, com o mesmo valor exibido no card Disponíveis. */
export function textoAlertaDisponibilidade(visao) {
    const valor = formatarDecimal1(visao?.cards?.pessoasDisponiveis || 0);
    return `${valor} profissional(is)-equivalente(s) disponível(is) para alocação em ${formatarReferencia(visao?.referencia)}.`;
}

/** Linhas (cabeçalho + dados) do Excel: mesmas colunas e profissionais da tabela. */
export function linhasExportacao(linhas) {
    return [
        ['Nome', 'Perfil', 'Alocado até', '% Alocado', 'Disponível de - até', '% Disponível', 'Próxima Alocação', '% Próx. Alocação', 'Projeto'],
        ...(linhas || []).map(l => [
            l.nome,
            l.perfil || '—',
            l.alocadoAte,
            `${l.percentualAtual}%`,
            `${l.disponivelDe} — ${l.disponivelAte}`,
            `${l.percentualDisponivel}%`,
            l.proximaData,
            l.percentualProxima,
            l.proximoProjeto
        ])
    ];
}

// ===== EXPORTAR PROFISSIONAIS DISPONÍVEIS PARA EXCEL =====
function exportAvailableProfessionals() {
    if (!_linhasExibidas || _linhasExibidas.length === 0) {
        showNotification('Nenhum dado para exportar', 'warning');
        return;
    }

    const ws = XLSX.utils.aoa_to_sheet(linhasExportacao(_linhasExibidas));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Disponíveis');

    XLSX.writeFile(wb, `profissionais_disponiveis_${toISODateLocal(new Date())}.xlsx`);

    console.log('✅ Excel exportado');
}

// ===== BREAKDOWN POR PERFIL =====
function updateProfileBreakdown() {
    const container = document.getElementById('profile-breakdown');
    if (!container) return;
    
    const profissionais = getProfissionais().filter(p => p.ativo !== 'Não');
    const perfilCount = {};
    
    profissionais.forEach(p => {
        const perfil = p.perfil || 'Sem Perfil';
        perfilCount[perfil] = (perfilCount[perfil] || 0) + 1;
    });
    
    const perfilColors = {
        'Desenvolvedor': 'text-blue-600',
        'Designer': 'text-pink-600',
        'PO': 'text-orange-600',
        'QA': 'text-green-600',
        'Arquiteto': 'text-purple-600'
    };
    
    container.innerHTML = Object.entries(perfilCount)
        .map(([perfil, count]) => `
            <div class="flex justify-between items-center">
                <span class="text-gray-600">${perfil}</span>
                <span class="font-semibold ${perfilColors[perfil] || 'text-gray-600'}">${count}</span>
            </div>
        `).join('');
}

// ===== POPULAR FILTROS DO DASHBOARD =====
export function populateDashboardFilters() {
    const profissionais = getProfissionais().filter(p => p.ativo !== 'Não');
    const projetos = getProjetos();

    const times   = [...new Set(profissionais.map(p => p.time).filter(Boolean))].sort();
    const lideres = [...new Set(profissionais.map(p => p.lider).filter(Boolean))].sort();
    const statuses = [...new Set(projetos.map(p => p.status).filter(Boolean))].sort();

    // ── Por Profissional ──────────────────────────────────────────
    const elTime = document.getElementById('dashboard-filter-time');
    if (elTime) {
        const cur = elTime.value;
        elTime.innerHTML = '<option value="">Todos os Times</option>' +
            times.map(t => `<option value="${t}">${t}</option>`).join('');
        elTime.value = cur;
    }

    const elLider = document.getElementById('dashboard-filter-lider');
    if (elLider) {
        const cur = elLider.value;
        elLider.innerHTML = '<option value="">Todos Líderes</option>' +
            lideres.map(l => `<option value="${l}">${l}</option>`).join('');
        elLider.value = cur;
    }

    const elProjeto = document.getElementById('dashboard-filter-projeto');
    if (elProjeto) {
        const cur = elProjeto.value;
        elProjeto.innerHTML = '<option value="">Todos Projetos</option>' +
            projetos.map(p => `<option value="${p.id}">${p.nome}</option>`).join('');
        elProjeto.value = cur;
    }

    // ── Por Projeto ───────────────────────────────────────────────
    const elProjTime = document.getElementById('project-dashboard-filter-time');
    if (elProjTime) {
        const cur = elProjTime.value;
        elProjTime.innerHTML = '<option value="">Todos Times</option>' +
            times.map(t => `<option value="${t}">${t}</option>`).join('');
        elProjTime.value = cur;
    }

    const elProjLider = document.getElementById('project-dashboard-filter-lider');
    if (elProjLider) {
        const cur = elProjLider.value;
        elProjLider.innerHTML = '<option value="">Todos Líderes</option>' +
            lideres.map(l => `<option value="${l}">${l}</option>`).join('');
        elProjLider.value = cur;
    }

    const statusContainer = document.getElementById('project-dashboard-filter-status');
    if (statusContainer) {
        const marcados = new Set(
            Array.from(statusContainer.querySelectorAll('.project-status-filter:checked')).map(cb => cb.value)
        );
        statusContainer.innerHTML = statuses.map(s => `
            <label class="flex items-center gap-1 text-sm text-gray-700 cursor-pointer">
                <input type="checkbox" class="project-status-filter" value="${s}" ${marcados.has(s) ? 'checked' : ''}>
                ${s}
            </label>
        `).join('');
    }

    console.log('📋 Filtros do dashboard populados');
}

// ===== SETUP EVENT LISTENERS =====
export function setupDashboardEventListeners() {
    console.log('🎯 Configurando event listeners do dashboard...');
    
    // Tabs do dashboard
    document.querySelectorAll('.dashboard-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            const targetTab = tab.dataset.tab;
            
            // Atualizar tabs
            document.querySelectorAll('.dashboard-tab').forEach(t => {
                t.classList.remove('active', 'border-indigo-600', 'text-indigo-600');
                t.classList.add('border-transparent', 'text-gray-500');
            });
            tab.classList.add('active', 'border-indigo-600', 'text-indigo-600');
            tab.classList.remove('border-transparent', 'text-gray-500');
            
            // Atualizar conteúdo
            document.querySelectorAll('.dashboard-tab-content').forEach(content => {
                content.classList.add('hidden');
            });
            document.getElementById(`tab-${targetTab}`)?.classList.remove('hidden');
            
            // Atualizar gráficos se necessário
            if (targetTab === 'projetos') {
                setTimeout(updateProjectGanttChart, 250);
            }
            
            console.log(`📑 Tab ativa: ${targetTab}`);
        });
    });
    
    // Filtros do Gantt
    document.querySelectorAll('.gantt-filter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            currentGanttFilter = btn.dataset.filter;
            
            // Atualizar botões
            document.querySelectorAll('.gantt-filter-btn').forEach(b => {
                b.classList.remove('bg-indigo-600', 'text-white');
                b.classList.add('bg-white', 'text-gray-700', 'border-gray-300');
            });
            btn.classList.add('bg-indigo-600', 'text-white');
            btn.classList.remove('bg-white', 'text-gray-700', 'border-gray-300');
            
            // Atualizar gráfico
            updateProjectGanttChart();
        });
    });
    
    // Botão de exportar
    const exportBtn = document.getElementById('export-disponiveis-btn');
    if (exportBtn) {
        exportBtn.addEventListener('click', exportAvailableProfessionals);
    }

    // Filtros de Profissionais Disponíveis
    document.getElementById('disp-filter-nome')?.addEventListener('input', renderAvailableProfessionals);
    document.getElementById('disp-filter-perfil')?.addEventListener('change', renderAvailableProfessionals);

    // Popular select de perfis
    const perfilSelect = document.getElementById('disp-filter-perfil');
    if (perfilSelect) {
        const perfis = [...new Set(getProfissionais().filter(p => p.ativo !== 'Não').map(p => p.perfil).filter(Boolean))].sort();
        perfilSelect.innerHTML = '<option value="">Todos os Perfis</option>' +
            perfis.map(pf => `<option value="${pf}">${pf}</option>`).join('');
    }

    console.log('✅ Event listeners do dashboard configurados');
}

// ===== EXPORT DEFAULT =====
export { updateProjectGanttChart };

export default {
    updateDashboard,
    populateDashboardFilters,
    setupDashboardEventListeners
};