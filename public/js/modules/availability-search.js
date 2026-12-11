// ===== AVAILABILITY SEARCH MODULE =====
// Tela "Buscar Profissionais Disponíveis" (task #35435).
// Usa a regra ÚNICA do módulo availability.js — a mesma do Dashboard › Profissionais;
// só muda a janela de datas (De/Até informados pelo usuário).
//
// - D1   Data De não pode ser anterior a hoje.
// - D1.1 Alocação em projeto Concluído não entra no cálculo e gera aviso ⚠️ com tooltip.
// - D2/D3 Cards com horas e pessoas-equivalentes alocadas/disponíveis (iguais ao Dashboard).
// - D4   Coluna Alocação sem limite de 100% (indicador "Sobre-alocado ⚠️").
// - D5   Próxima disponibilidade considera intervalos entre alocações.
// - D7   Somente dias úteis (seg–sex, sem feriados nacionais).

import { getProfissionais, getProjetos, getAlocacoes } from '../state/app-state.js';
import { formatDate, showNotification } from '../core/utils.js';
import { toISODateLocal, proximoDiaUtil } from '../core/business-days.js';
import {
    prepararDados,
    criarJanela,
    validarPeriodoBusca,
    alocacaoPorDiaUtil,
    resumoEquipe,
    proximaDisponibilidade
} from './availability.js';
import { valoresCards, formatarDecimal1, textoAvisoConcluido } from './dashboard.js';

// ===== HELPERS =====

function _escapeHtml(valor) {
    return String(valor ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _formatarData(data) {
    return data instanceof Date && !isNaN(data.getTime()) ? formatDate(toISODateLocal(data)) : '—';
}

/** Texto e classe da coluna "Próxima Disponibilidade" (D5). */
function _textoProxima(proxima, janela) {
    if (!proxima) return { texto: '⚠️ Verificar alocações', classe: 'text-orange-600' };
    const primeiroDiaUtil = proximoDiaUtil(janela.inicio);
    if (primeiroDiaUtil && proxima.getTime() <= primeiroDiaUtil.getTime()) {
        return { texto: `✓ Disponível em ${_formatarData(proxima)}`, classe: 'text-green-600 font-semibold' };
    }
    if (proxima > janela.fim) {
        return { texto: `📅 Após o período: a partir de ${_formatarData(proxima)}`, classe: 'text-gray-600' };
    }
    return { texto: `📅 A partir de ${_formatarData(proxima)}`, classe: 'text-blue-600' };
}

// ===== CÁLCULO (função pura — testável) =====

/**
 * Calcula o resultado da busca de disponibilidade.
 * @param {object} p
 * @param {Array} p.profissionais @param {Array} p.alocacoes @param {Array} p.projetos
 * @param {string} p.de  'yyyy-MM-dd'  @param {string} p.ate 'yyyy-MM-dd'
 * @param {string} [p.perfil] filtro de perfil ('' = todos)
 * @param {Date|string} [p.hoje]
 * @returns {{ valido: boolean, mensagem: string, janela?: object, cards?: object, linhas?: Array }}
 */
export function calcularBuscaDisponibilidade({ profissionais = [], alocacoes = [], projetos = [], de, ate, perfil = '', hoje } = {}) {
    const validacao = validarPeriodoBusca(de, ate, hoje);
    if (!validacao.valido) {
        const mensagem = validacao.mensagem.includes('anterior a hoje')
            ? 'A data De não pode ser anterior a hoje. Informe uma data a partir de hoje.'
            : validacao.mensagem;
        return { valido: false, mensagem };
    }

    const janela = criarJanela(de, ate, hoje);
    const { profissionais: preparados } = prepararDados({ profissionais, alocacoes, projetos, hoje });
    const filtrados = perfil ? preparados.filter(p => p.perfil === perfil) : preparados;
    const resumo = resumoEquipe(filtrados, janela);

    if (resumo.diasUteis === 0) {
        return { valido: false, mensagem: 'O período informado não possui dias úteis.' };
    }

    const linhas = resumo.porProfissional.map(({ profissional: prof, capacidade: cap }) => {
        const dias = alocacaoPorDiaUtil(prof, janela);
        const somaPct = dias.reduce((s, d) => s + d.percentual, 0);
        // D4: % médio por dia útil, SEM limite de 100%
        const percentualAlocado = dias.length ? Math.round(somaPct / dias.length) : 0;
        const disponibilidade = Math.max(0, Math.min(100, Math.round(cap.pessoasEqDisponiveis * 100)));
        const proxima = proximaDisponibilidade(prof, janela.inicio);
        const { texto, classe } = _textoProxima(proxima, janela);
        const totalAlocacoes = (prof.alocacoes || [])
            .filter(a => a.inicio <= janela.fim && a.fim >= janela.inicio).length;

        return {
            prof,
            percentualAlocado,
            pctPico: cap.pctPico,
            sobrealocado: cap.sobrealocado,
            disponibilidade,
            horasAlocadas: cap.horasAlocadas,
            horasDisponiveis: cap.horasDisponiveis,
            proximaData: proxima,
            proximaDisponibilidade: texto,
            proximaDispClass: classe,
            totalAlocacoes,
            inconsistencias: cap.inconsistencias,
            avisoConcluido: textoAvisoConcluido(cap.inconsistencias)
        };
    }).sort((a, b) => b.disponibilidade - a.disponibilidade || String(a.prof.nome).localeCompare(String(b.prof.nome)));

    const cards = {
        ...valoresCards(resumo),
        totalmente100: linhas.filter(l => l.disponibilidade === 100).length,
        parcialmente: linhas.filter(l => l.disponibilidade > 0 && l.disponibilidade < 100).length,
        totalmente0: linhas.filter(l => l.disponibilidade === 0).length,
        diasUteis: resumo.diasUteis
    };

    return { valido: true, mensagem: '', janela, cards, linhas };
}

// ===== RENDERIZAÇÃO =====

/** HTML de uma linha da tabela de resultados. */
export function renderLinhaDisponibilidade(item) {
    let statusClass, statusText, statusIcon;
    if (item.disponibilidade === 100) {
        statusClass = 'bg-green-100 text-green-800'; statusText = '100% Disponível'; statusIcon = '✓';
    } else if (item.disponibilidade === 0) {
        statusClass = 'bg-red-100 text-red-800'; statusText = 'Totalmente Alocado'; statusIcon = '✗';
    } else {
        statusClass = 'bg-yellow-100 text-yellow-800'; statusText = `${item.disponibilidade}% Disponível`; statusIcon = '◐';
    }

    const tituloSobre = `Sobre-alocado! Pico diário: ${item.pctPico}%`;
    const alocacaoText = item.sobrealocado || item.percentualAlocado > 100
        ? `<span class="text-red-600 font-bold" title="${_escapeHtml(tituloSobre)}">${item.percentualAlocado}% ⚠️ <span class="text-xs">Sobre-alocado</span></span>`
        : `${item.percentualAlocado}%`;

    const aviso = item.avisoConcluido
        ? ` <span class="cursor-help text-orange-500" data-aviso-concluido title="${_escapeHtml(item.avisoConcluido)}">⚠️</span>`
        : '';

    const time = item.prof.time ? _escapeHtml(item.prof.time) : '—';

    return `
        <tr class="bg-white border-b hover:bg-gray-50">
            <td class="px-6 py-4 font-medium text-gray-900">${_escapeHtml(item.prof.nome)}${aviso}</td>
            <td class="px-6 py-4">${_escapeHtml(item.prof.perfil || '—')}</td>
            <td class="px-6 py-4">${time}</td>
            <td class="px-6 py-4">${alocacaoText}</td>
            <td class="px-6 py-4">
                <span class="px-2 py-1 text-xs font-semibold rounded-full ${statusClass}">
                    ${statusIcon} ${statusText}
                </span>
            </td>
            <td class="px-6 py-4 ${item.proximaDispClass}">${item.proximaDisponibilidade}</td>
            <td class="px-6 py-4 text-center">
                <span class="px-2 py-1 text-xs bg-gray-100 text-gray-800 rounded-full">${item.totalAlocacoes}</span>
            </td>
        </tr>
    `;
}

function _filtrarLinhas(linhas, filtro) {
    switch (filtro) {
        case 'disponiveis': return linhas.filter(d => d.disponibilidade > 0);
        case 'totalmente-disponiveis': return linhas.filter(d => d.disponibilidade === 100);
        case 'parcialmente': return linhas.filter(d => d.disponibilidade > 0 && d.disponibilidade < 100);
        case 'alocados': return linhas.filter(d => d.disponibilidade === 0);
        default: return linhas;
    }
}

function _renderResultado(resultsDiv, { cards, linhas }) {
    if (linhas.length === 0) {
        resultsDiv.innerHTML = '<p class="text-gray-600 text-center py-4">Nenhum profissional encontrado.</p>';
        return;
    }

    const c = cards;
    const btnInativo = 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50';

    resultsDiv.innerHTML = `
        <!-- Cards de Estatísticas (faixas) -->
        <div class="mb-4 grid grid-cols-1 md:grid-cols-4 gap-4">
            <div class="bg-blue-50 p-4 rounded-lg cursor-pointer hover:bg-blue-100 transition-colors" data-filtro="todos">
                <p class="text-sm text-blue-600 font-medium">Total</p>
                <p class="text-2xl font-bold text-blue-900">${c.total}</p>
            </div>
            <div class="bg-green-50 p-4 rounded-lg cursor-pointer hover:bg-green-100 transition-colors" data-filtro="totalmente-disponiveis">
                <p class="text-sm text-green-600 font-medium">100% Disponíveis</p>
                <p class="text-2xl font-bold text-green-900">${c.totalmente100}</p>
            </div>
            <div class="bg-yellow-50 p-4 rounded-lg cursor-pointer hover:bg-yellow-100 transition-colors" data-filtro="parcialmente">
                <p class="text-sm text-yellow-600 font-medium">Parcialmente</p>
                <p class="text-2xl font-bold text-yellow-900">${c.parcialmente}</p>
            </div>
            <div class="bg-red-50 p-4 rounded-lg cursor-pointer hover:bg-red-100 transition-colors" data-filtro="alocados">
                <p class="text-sm text-red-600 font-medium">Totalmente Alocados</p>
                <p class="text-2xl font-bold text-red-900">${c.totalmente0}</p>
            </div>
        </div>

        <!-- Cards de Capacidade (mesma regra do Dashboard › Profissionais) -->
        <div class="mb-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="bg-white border p-4 rounded-lg">
                <p class="text-sm text-gray-600 font-medium">Alocados</p>
                <p class="text-xl font-bold text-gray-900">
                    <span id="busca-pessoas-alocadas">${formatarDecimal1(c.pessoasAlocadas)}</span> pessoas-eq.
                    · <span id="busca-horas-alocadas">${formatarDecimal1(c.horasAlocadas)}</span> h
                    · <span id="busca-pct-alocado">${formatarDecimal1(c.pctAlocado)}</span>%
                </p>
            </div>
            <div class="bg-white border p-4 rounded-lg">
                <p class="text-sm text-gray-600 font-medium">Disponíveis</p>
                <p class="text-xl font-bold text-gray-900">
                    <span id="busca-pessoas-disponiveis">${formatarDecimal1(c.pessoasDisponiveis)}</span> pessoas-eq.
                    · <span id="busca-horas-disponiveis">${formatarDecimal1(c.horasDisponiveis)}</span> h
                    · <span id="busca-pct-disponivel">${formatarDecimal1(c.pctDisponivel)}</span>%
                </p>
            </div>
            <p class="md:col-span-2 text-xs text-gray-500">${c.diasUteis} dia(s) útil(eis) no período · 8h por dia útil · fins de semana e feriados nacionais fora do cálculo.</p>
        </div>

        <!-- Botões de Filtro -->
        <div class="mb-4 flex flex-wrap gap-2 items-center justify-between">
            <div class="flex flex-wrap gap-2">
                <button class="availability-filter-btn px-4 py-2 rounded-md text-sm font-medium transition-colors bg-indigo-600 text-white" data-filtro="disponiveis">
                    📊 Disponíveis (${c.totalmente100 + c.parcialmente})
                </button>
                <button class="availability-filter-btn px-4 py-2 rounded-md text-sm font-medium transition-colors ${btnInativo}" data-filtro="todos">
                    🔍 Todos (${c.total})
                </button>
                <button class="availability-filter-btn px-4 py-2 rounded-md text-sm font-medium transition-colors ${btnInativo}" data-filtro="totalmente-disponiveis">
                    ✓ 100% (${c.totalmente100})
                </button>
                <button class="availability-filter-btn px-4 py-2 rounded-md text-sm font-medium transition-colors ${btnInativo}" data-filtro="parcialmente">
                    ◐ Parciais (${c.parcialmente})
                </button>
                <button class="availability-filter-btn px-4 py-2 rounded-md text-sm font-medium transition-colors ${btnInativo}" data-filtro="alocados">
                    ✗ Alocados (${c.totalmente0})
                </button>
            </div>
            <p id="results-count" class="text-sm text-gray-600"></p>
        </div>

        <!-- Tabela com Scroll -->
        <div class="overflow-x-auto max-h-[600px] overflow-y-auto border rounded-lg">
            <table class="w-full text-sm text-left text-gray-500">
                <thead class="text-xs text-gray-700 uppercase bg-gray-50 sticky top-0 z-10">
                    <tr>
                        <th class="px-6 py-3">Profissional</th>
                        <th class="px-6 py-3">Perfil</th>
                        <th class="px-6 py-3">Time</th>
                        <th class="px-6 py-3">Alocação</th>
                        <th class="px-6 py-3">Disponibilidade</th>
                        <th class="px-6 py-3">📅 Próxima Disponibilidade</th>
                        <th class="px-6 py-3">Nº Alocações</th>
                    </tr>
                </thead>
                <tbody id="availability-table-body"></tbody>
            </table>
        </div>
    `;

    const renderTabela = (filtro) => {
        const dados = _filtrarLinhas(linhas, filtro);
        const tbody = resultsDiv.querySelector('#availability-table-body');
        if (tbody) {
            tbody.innerHTML = dados.length === 0
                ? '<tr><td colspan="7" class="text-center py-8 text-gray-500">Nenhum profissional nesta categoria.</td></tr>'
                : dados.map(renderLinhaDisponibilidade).join('');
        }
        const contador = resultsDiv.querySelector('#results-count');
        if (contador) contador.textContent = `Mostrando ${dados.length} de ${c.total} profissionais`;
    };

    resultsDiv.querySelectorAll('.availability-filter-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            resultsDiv.querySelectorAll('.availability-filter-btn').forEach(b => {
                b.classList.remove('bg-indigo-600', 'text-white');
                b.classList.add('bg-white', 'text-gray-700', 'border', 'border-gray-300');
            });
            e.currentTarget.classList.remove('bg-white', 'text-gray-700', 'border', 'border-gray-300');
            e.currentTarget.classList.add('bg-indigo-600', 'text-white');
            renderTabela(e.currentTarget.dataset.filtro);
        });
    });

    resultsDiv.querySelectorAll('[data-filtro]:not(.availability-filter-btn)').forEach(card => {
        card.addEventListener('click', (e) => {
            const btn = resultsDiv.querySelector(`.availability-filter-btn[data-filtro="${e.currentTarget.dataset.filtro}"]`);
            btn?.click();
        });
    });

    renderTabela('disponiveis');
}

// ===== HANDLER =====

/** Handler do botão Buscar (#search-availability-btn). */
export function handleBuscaDisponibilidade() {
    const de = document.getElementById('availability-filter-start')?.value;
    const ate = document.getElementById('availability-filter-end')?.value;
    const perfil = document.getElementById('availability-filter-profile')?.value || '';
    const resultsDiv = document.getElementById('availability-results');

    if (!de || !ate) {
        showNotification('Por favor, selecione as datas De e Até', 'warning');
        return;
    }

    const resultado = calcularBuscaDisponibilidade({
        profissionais: getProfissionais(),
        alocacoes: getAlocacoes(),
        projetos: getProjetos(),
        de,
        ate,
        perfil
    });

    if (!resultado.valido) {
        showNotification(resultado.mensagem, 'warning');
        return;
    }

    if (resultsDiv) _renderResultado(resultsDiv, resultado);
}

/** Registra o listener da busca de disponibilidade. */
export function setupAvailabilitySearch() {
    document.getElementById('search-availability-btn')?.addEventListener('click', handleBuscaDisponibilidade);
}

export default {
    calcularBuscaDisponibilidade,
    renderLinhaDisponibilidade,
    handleBuscaDisponibilidade,
    setupAvailabilitySearch
};
