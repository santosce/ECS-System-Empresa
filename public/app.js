// ===== IMPORTAÇÕES DE MÓDULOS =====
import { 
    initializeFirebase,
    getDb,
    getProvider,
    getAppId,
    signInWithPopup,
    signOut,
    onAuthStateChanged,
    collection,
    onSnapshot,
    getDoc,
    getDocs
} from './js/config/firebase-config.js';
import appState, {
    getProfissionais,
    setProfissionais,
    getProjetos,
    setProjetos,
    getAlocacoes,
    setAlocacoes,
    setUsers,
    getProfissionalById,
    getProjetoById,
    getAlocacaoById
} from './js/state/app-state.js';
import {
    APP_VERSION,
    APP_NAME,
    debounce,
    formatDate,
    getCollectionPath,
    showNotification
} from './js/core/utils.js';
import {
    getCurrentUserId,
    getCurrentUserRole,
    isAdmin,
    loginWithGoogle,
    logout,
    getUserRole,
    updateUIBasedOnRole,
    setupAuthListener
} from './js/core/auth.js';
import {
    initializeNavigation,
    switchView,
    setupNavigationListeners,
    setOpenedFromTimeline
} from './js/core/navigation.js';
import {
    updateDashboard,
    updateProjectGanttChart,
    populateDashboardFilters,
    setupDashboardEventListeners
} from './js/modules/dashboard.js';
import { setupAvailabilitySearch } from './js/modules/availability-search.js';
import {
    renderProfissionais,
    openProfissionalModal,
    closeProfissionalModal,
    saveProfissional,
    deleteProfissional,
    populateProfissionaisFilters,
    initializeProfessionalsModule
} from './js/modules/professionals.js';
import {
    renderProjetos,
    openProjetoModal,
    closeProjetoModal,
    saveProjeto,
    deleteProjeto,
    initializeProjectsModule
} from './js/modules/projects.js';
import {
    renderAlocacoes,
    openAlocacaoModal,
    closeAlocacaoModal,
    deleteAlocacao,
    populateAlocacoesFilters,
    initializeAllocationsModule
} from './js/modules/allocations.js';
import {
    renderUsersTable,
    openUserModal,
    closeUserModal,
    saveUser,
    deleteUser,
    initializeUsersModule
} from './js/modules/users.js';
import {
    drawTimelineChart,
    populateTimelineFilters,
    initializeTimelineModule
} from './js/modules/timeline.js';
import { initializeKimaiModule } from './js/modules/kimai.js';
import {
    initializeCapacityChart,
    renderCapacityChart,
    populateCapacityFilters
} from './js/modules/capacity-chart.js';



// ===== ECS SYSTEM - VERSÃO 4.2.0 MODULAR =====
// Sistema de Gestão de Capacity
// Refatoração modular iniciada em: [24/03/26]



// ===== INICIALIZAR FIREBASE =====
async function initializeFirebaseApp() {
    try {
        console.log(`%c${APP_NAME} v${APP_VERSION}`, 'color: #4f46e5; font-size: 16px; font-weight: bold;');
        console.log('%cSistema inicializando...', 'color: #6b7280;');
        
        // Inicializar Firebase usando o módulo
        await initializeFirebase();
        
        // Inicializar lógica da aplicação
        initializeAppLogic();
    } catch (error) {
        console.error("Falha ao inicializar o Firebase:", error);
        showNotification('Erro ao inicializar Firebase', 'error');
    }
}

// ===== LÓGICA PRINCIPAL DA APLICAÇÃO =====
function initializeAppLogic() {
    let isGoogleChartsLoaded = false;
    // Inicializar navegação
    initializeNavigation();
    // Inicializar módulo de profissionais
    initializeProfessionalsModule();
   // Inicializar módulo de projetos
    initializeProjectsModule();
    // Inicializar módulo de alocações
    initializeAllocationsModule();
    // Inicializar módulo de usuários
    initializeUsersModule();
    // Inicializar módulo de timeline
    initializeTimelineModule();
    // Inicializar módulo de kimai
    initializeKimaiModule();
    // Inicializar módulo de gráfico de capacidade
    initializeCapacityChart();

    // Carregar Google Charts
    if (typeof google !== 'undefined' && google.charts) {
        google.charts.load('current', { 'packages': ['timeline', 'corechart'], 'language': 'pt' });
        google.charts.setOnLoadCallback(() => {
            isGoogleChartsLoaded = true;
            console.log('%c✓ Google Charts carregado', 'color: #10b981;');
        });
    } else {
        console.warn('Google Charts não disponível.');
    }

    const loginView = document.getElementById('login-view');
    const appContainer = document.getElementById('app-container');
    const loginBtn = document.getElementById('login-btn');
    const logoutBtn = document.getElementById('logout-btn');

    //  Login 
    loginBtn.addEventListener('click', loginWithGoogle);

    // Logout
    logoutBtn.addEventListener('click', logout);

	// ===== NOVO: Listener global para expandir/recolher listas de importação =====
    document.body.addEventListener('click', function(e) {
        // Verifica se o clique foi em um link "expand-toggle"
        if (e.target.classList.contains('expand-toggle')) {
            e.preventDefault(); // Impede o link de navegar
            
            const parentLi = e.target.parentElement;
            const ul = parentLi.parentElement;
            const items = ul.querySelectorAll('.expandable-item');
            const isExpanding = !parentLi.classList.contains('is-expanded');
            
            items.forEach(item => item.classList.toggle('hidden'));
            parentLi.classList.toggle('is-expanded');
            
            if (isExpanding) {
                e.target.textContent = 'Recolher';
            } else {
                const count = items.length;
                e.target.textContent = `... e mais ${count}`;
            }
        }
    });
    // Configurar listener de autenticação
setupAuthListener(
    async (user, role) => {
        loginView.classList.add('hidden');
        appContainer.classList.remove('hidden');
        setupFirestoreListeners();
    },
    () => {
        clearFirestoreListeners();  // ← ADICIONAR ESTA LINHA
        loginView.classList.remove('hidden');
        appContainer.classList.add('hidden');
    }
);
    

    // Função para configurar listeners do Firestore
    // Variável global para armazenar os unsubscribe dos listeners
let firestoreUnsubscribers = [];

function setupFirestoreListeners() {
    console.log('🔄 Configurando listeners do Firestore...');
    
    // Limpar listeners anteriores se existirem
    clearFirestoreListeners();
    
    // Listener para Profissionais
    const unsubProf = onSnapshot(collection(getDb(), getCollectionPath('profissionais')), (snapshot) => {
        setProfissionais(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
        if (typeof renderProfissionais === 'function') renderProfissionais();
        if (typeof updateDashboard === 'function') updateDashboard();
        updateTablesView();
        if (typeof populateDashboardFilters === 'function') populateDashboardFilters();
        if (typeof populateAvailabilityChartFilters === 'function') populateAvailabilityChartFilters();
        if (typeof populateProfileFilters === 'function') populateProfileFilters();
        populateTimelineFilters();
        if (typeof populateProfissionaisFilters === 'function') populateProfissionaisFilters();
        populateCapacityFilters();
        renderCapacityChart();
    });
    firestoreUnsubscribers.push(unsubProf);

    // Listener para Projetos
    const unsubProj = onSnapshot(collection(getDb(), getCollectionPath('projetos')), (snapshot) => {
        // Projetos antigos (sem o atributo) são tratados como nrOportunidade = null
        setProjetos(snapshot.docs.map(doc => {
            const data = doc.data();
            return { id: doc.id, ...data, nrOportunidade: data.nrOportunidade ?? null };
        }));
        if (typeof renderProjetos === 'function') renderProjetos();
        if (typeof updateDashboard === 'function') updateDashboard();
        updateTablesView();
        if (typeof populateDashboardFilters === 'function') populateDashboardFilters();
        populateTimelineFilters();
        // DV2: projeto Concluído deixa de contar na capacidade — redesenha na hora
        renderCapacityChart();
    });
    firestoreUnsubscribers.push(unsubProj);

    // Listener para Alocações
    const unsubAloc = onSnapshot(collection(getDb(), getCollectionPath('alocacoes')), (snapshot) => {
        setAlocacoes(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
        if (typeof renderAlocacoes === 'function') renderAlocacoes();
        if (typeof updateDashboard === 'function') updateDashboard();
        updateTablesView();
        if (typeof populateAlocacoesFilters === 'function') populateAlocacoesFilters();
        populateTimelineFilters();
        renderCapacityChart();

        setTimeout(() => {
            updateDashboard();
            updateTablesView();
        }, 800);
    });
    firestoreUnsubscribers.push(unsubAloc);

    // Listener para Usuários (apenas admin)
    if (getCurrentUserRole() === 'admin') {
        const unsubUsers = onSnapshot(collection(getDb(), getCollectionPath('users')), (snapshot) => {
            setUsers(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
            if (typeof renderUsersTable === 'function') renderUsersTable();
        });
        firestoreUnsubscribers.push(unsubUsers);
    }
    
    console.log('✅ Listeners do Firestore configurados');
}

function clearFirestoreListeners() {
    console.log('🧹 Limpando listeners do Firestore...');
    firestoreUnsubscribers.forEach(unsub => unsub());
    firestoreUnsubscribers = [];
}
// ===== FIM DA PARTE 1 =====
// ===== PARTE 2 - NAVEGAÇÃO, MODAIS E RENDERIZAÇÃO =====

     // ===== SISTEMA DE ABAS DO DASHBOARD =====
    setupDashboardEventListeners();

    // Collapsible headers
    document.querySelectorAll('.collapsible-header').forEach(header => {
    header.addEventListener('click', () => {
        const content = header.nextElementSibling;
        const icon = header.querySelector('svg');
        
        const wasHidden = content.classList.contains('hidden');
        
        if (wasHidden) {
            content.classList.remove('hidden');
            icon?.classList.add('rotate-180');
        } else {
            content.classList.add('hidden');
            icon?.classList.remove('rotate-180');
        }
    });
});

    // Event listeners de filtros
    document.getElementById('profissionais-filter-nome')?.addEventListener('input', debounce(renderProfissionais, 300));
    document.getElementById('profissionais-filter-perfil')?.addEventListener('input', debounce(renderProfissionais, 300));
    document.getElementById('profissionais-filter-time')?.addEventListener('input', debounce(renderProfissionais, 300));
    document.getElementById('profissionais-filter-empresa')?.addEventListener('input', debounce(renderProfissionais, 300));

    document.getElementById('projetos-filter-nome')?.addEventListener('input', debounce(renderProjetos, 300));
    document.getElementById('projetos-filter-cliente')?.addEventListener('input', debounce(renderProjetos, 300));
    document.getElementById('projetos-filter-oportunidade')?.addEventListener('input', debounce(renderProjetos, 300));
    document.getElementById('projetos-filter-tipo')?.addEventListener('change', renderProjetos);
    document.getElementById('projetos-filter-status')?.addEventListener('change', renderProjetos);
    
    document.getElementById('prazos-filter-projeto')?.addEventListener('input', debounce(updatePlannedVsRealizedTable, 300));
    document.getElementById('prazos-filter-status-inicio')?.addEventListener('change', updatePlannedVsRealizedTable);
    document.getElementById('prazos-filter-status-fim')?.addEventListener('change', updatePlannedVsRealizedTable);
    document.getElementById('prazos-filter-status-projeto')?.addEventListener('change', updatePlannedVsRealizedTable);
    
    document.getElementById('esforco-filter-projeto')?.addEventListener('input', debounce(updateEffortTable, 300));
    document.getElementById('esforco-filter-status')?.addEventListener('change', updateEffortTable);
    
    // ===== POPULADORES DE FILTROS =====


    function populateAvailabilityChartFilters() {
        const profSelect = document.getElementById('availability-chart-prof-filter');
        const perfilSelect = document.getElementById('availability-chart-perfil-filter');

        if (profSelect) {
            const profissionaisAtivos = getProfissionais()
                .filter(p => p.ativo !== 'Não')
                .sort((a, b) => a.nome.localeCompare(b.nome));
            profSelect.innerHTML = '<option value="">Todos</option>' +
                profissionaisAtivos.map(p => `<option value="${p.id}">${p.nome}</option>`).join('');
        }

        if (perfilSelect) {
            const perfis = [...new Set(getProfissionais().map(p => p.perfil))].sort();
            perfilSelect.innerHTML = '<option value="">Todos Perfis</option>' +
                perfis.map(pf => `<option value="${pf}">${pf}</option>`).join('');
        }
    }

    function populateProfileFilters() {
        const profileSelect = document.getElementById('availability-filter-profile');
        if (profileSelect) {
            const perfis = [...new Set(getProfissionais().map(p => p.perfil))].sort();
            profileSelect.innerHTML = '<option value="">Todos os Perfis</option>' +
                perfis.map(pf => `<option value="${pf}">${pf}</option>`).join('');
        }
    }


// ===== FIM DA PARTE 2 =====
// ===== PARTE 3 - DASHBOARD, GRÁFICOS E TIMELINE =====

    // ===== TABELAS LOCAIS DO DASHBOARD =====
    function updateTablesView() {
        // Dashboard Planejado vs Realizado
        updatePlannedVsRealizedTable();

        // Dashboard de Esforço
        updateEffortTable();
    }

    function updatePlannedVsRealizedTable() {
        const tbody = document.getElementById('dashboard-planned-vs-realized-table');
        if (!tbody) return;

        // ✅ APLICAR FILTROS
        const filterProjeto = document.getElementById('prazos-filter-projeto')?.value.toLowerCase() || '';
        const filterStatusInicio = document.getElementById('prazos-filter-status-inicio')?.value || '';
        const filterStatusFim = document.getElementById('prazos-filter-status-fim')?.value || '';
        const filterStatusProjeto = document.getElementById('prazos-filter-status-projeto')?.value || '';

        let filtered = getProjetos().sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));

        // Filtro por nome do projeto
        if (filterProjeto) {
            filtered = filtered.filter(p => p.nome.toLowerCase().includes(filterProjeto));
        }

        // Filtro por status do projeto
        if (filterStatusProjeto) {
            filtered = filtered.filter(p => p.status === filterStatusProjeto);
        }

        const rows = filtered.map(proj => {
            let inicioStatus, inicioStatusColor;
            if (proj.inicioReal) {
                if (new Date(proj.inicioReal) <= new Date(proj.inicioPrevisto)) {
                    inicioStatus = 'No Prazo';
                    inicioStatusColor = 'bg-green-100 text-green-800';
                } else {
                    inicioStatus = 'Atrasado';
                    inicioStatusColor = 'bg-red-100 text-red-800';
                }
            } else {
                inicioStatus = 'Não Iniciado';
                inicioStatusColor = 'bg-gray-100 text-gray-800';
            }

            let fimStatus, fimStatusColor;
            if (proj.fimReal) {
                if (new Date(proj.fimReal) <= new Date(proj.fimPrevisto)) {
                    fimStatus = 'No Prazo';
                    fimStatusColor = 'bg-green-100 text-green-800';
                } else {
                    fimStatus = 'Atrasado';
                    fimStatusColor = 'bg-red-100 text-red-800';
                }
            } else {
                if (proj.status === 'Concluído') {
                    fimStatus = 'Não Registrado';
                    fimStatusColor = 'bg-yellow-100 text-yellow-800';
                } else {
                    fimStatus = 'Em Andamento';
                    fimStatusColor = 'bg-blue-100 text-blue-800';
                }
            }
             // ✅ APLICAR FILTRO DE STATUS INÍCIO
            if (filterStatusInicio && inicioStatus !== filterStatusInicio) {
                return null;
            }
            
            // ✅ APLICAR FILTRO DE STATUS FIM
            if (filterStatusFim && fimStatus !== filterStatusFim) {
                return null;
            }

            return `
                <tr class="bg-white border-b hover:bg-gray-50">
                    <td class="px-6 py-4 font-medium text-gray-900">${proj.nome}</td>
                    <td class="px-6 py-4">${formatDate(proj.inicioPrevisto)}</td>
                    <td class="px-6 py-4">${proj.inicioReal ? formatDate(proj.inicioReal) : '-'}</td>
                    <td class="px-6 py-4">
                        <span class="px-2 py-1 text-xs font-semibold rounded-full ${inicioStatusColor}">
                            ${inicioStatus}
                        </span>
                    </td>
                    <td class="px-6 py-4">${formatDate(proj.fimPrevisto)}</td>
                    <td class="px-6 py-4">${proj.fimReal ? formatDate(proj.fimReal) : '-'}</td>
                    <td class="px-6 py-4">
                        <span class="px-2 py-1 text-xs font-semibold rounded-full ${fimStatusColor}">
                            ${fimStatus}
                        </span>
                    </td>
                </tr>
            `;
        }).filter(Boolean); // ✅ REMOVER VALORES NULL DOS FILTROS

        tbody.innerHTML = rows.length > 0 ? rows.join('') : '<tr><td colspan="7" class="text-center p-4">Nenhum projeto encontrado.</td></tr>';
    }

    function updateEffortTable() {
        const tbody = document.getElementById('dashboard-effort-table');
        if (!tbody) return;

        // ✅ APLICAR FILTRO
        const filterProjeto = document.getElementById('esforco-filter-projeto')?.value.toLowerCase() || '';
        const filterStatus  = document.getElementById('esforco-filter-status')?.value || '';

        let filtered = getProjetos().sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));

        if (filterProjeto) filtered = filtered.filter(p => p.nome.toLowerCase().includes(filterProjeto));
        if (filterStatus)  filtered = filtered.filter(p => p.status === filterStatus);

        const rows = filtered.map(proj => {
            const alocacoes = getAlocacoes().filter(a => a.projetoId === proj.id);
            
            const horasEstimadasProj = proj.horasEstimadasProjeto || 0;
            const horasAlocadas = alocacoes.reduce((sum, a) => sum + (parseInt(a.horasEstimadas) || 0), 0);
            const horasRealizadas = alocacoes.reduce((sum, a) => sum + (parseInt(a.horasRealizadas) || 0), 0);
            
            const variacao = horasEstimadasProj - horasAlocadas;
            const variacaoText = variacao > 0 ? `+${variacao}h` : variacao < 0 ? `${variacao}h` : '0h';
            const variacaoColor = variacao > 0 ? 'text-green-500' : variacao < 0 ? 'text-red-500' : 'text-gray-500';

            const progresso = horasAlocadas > 0 ? Math.round((horasRealizadas / horasAlocadas) * 100) : 0;
            const progressoColor = progresso <= 0 ? 'bg-gray-500' : progresso <= 50 ? 'bg-green-500' : progresso < 100 ? 'bg-yellow-500' : progresso === 100 ? 'bg-blue-500' : 'bg-red-500';

            return `
                <tr class="bg-white border-b hover:bg-gray-50">
                    <td class="px-6 py-4 font-medium text-gray-900">${proj.nome}</td>
                    <td class="px-6 py-4">${horasEstimadasProj}h</td>
                    <td class="px-6 py-4">${horasAlocadas}h</td>
					<td class="px-6 py-4 ${variacaoColor} font-semibold">${variacaoText}</td>
                    <td class="px-6 py-4">${horasRealizadas}h</td>                  
                    <td class="px-6 py-4">
                        <div class="flex items-center">
                            <div class="w-full bg-gray-200 rounded-full h-2.5 mr-2">
                                <div class="${progressoColor} h-2.5 rounded-full" style="width: ${Math.min(progresso, 100)}%"></div>
                            </div>
                            <span class="text-sm font-medium">${progresso}%</span>
                        </div>
                    </td>
                </tr>
            `;
        });

        tbody.innerHTML = rows.length > 0 ? rows.join('') : '<tr><td colspan="6" class="text-center p-4">Nenhum projeto cadastrado.</td></tr>';
    }

    // Event listeners do dashboard
    const dashboardFilters = [
        'dashboard-filter-nome', 'dashboard-filter-time', 'dashboard-filter-lider', 
        'dashboard-filter-projeto', 'dashboard-filter-inicio', 'dashboard-filter-fim',
        'project-dashboard-filter-nome', 'project-dashboard-filter-time', 'project-dashboard-filter-lider'
    ];

    dashboardFilters.forEach(filterId => {
        const element = document.getElementById(filterId);
        if (element) {
            if (filterId.includes('nome')) {
                element.addEventListener('input', debounce(updateDashboard, 300));
            } else {
                element.addEventListener('change', updateDashboard);
            }
        }
    });

    // Listener delegado para checkboxes de status (criados dinamicamente)
    document.getElementById('project-dashboard-filter-status')?.addEventListener('change', updateDashboard);

    // ===== GRÁFICOS =====
    // Inicializar seletor de mês com mês atual
    const monthSelector = document.getElementById('availability-month-selector');
    if (monthSelector) {
        const today = new Date();
        const year = today.getFullYear();
        const month = String(today.getMonth() + 1).padStart(2, '0');
        monthSelector.value = `${year}-${month}`;
        
    }

    
    // ===== BUSCA DE DISPONIBILIDADE =====
    // Regra única de disponibilidade (modules/availability.js) — task #35435
    setupAvailabilitySearch();


    // Inicialização da view inicial
    // Configurar listeners de navegação
    setupNavigationListeners();

    // Chamar drawTimelineChart ao navegar para a Timeline
    document.querySelectorAll('.nav-link[data-view="timeline"]').forEach(link => {
        link.addEventListener('click', () => {
            if (isGoogleChartsLoaded) {
                setTimeout(() => drawTimelineChart(), 150);
            }
        });
    });

    // Redesenhar Gantt ao navegar de volta ao Dashboard
    document.querySelectorAll('.nav-link[data-view="dashboard"]').forEach(link => {
        link.addEventListener('click', () => {
            setTimeout(() => updateProjectGanttChart(), 300);
        });
    });

    switchView('dashboard');
}	

// ===== INICIALIZAÇÃO =====
initializeFirebaseApp();

// ===== FIM DA PARTE 3 =====
// ✅ ARQUIVO app.js COMPLETO v4.0.0