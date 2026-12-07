// AbstractiFy Frontend JavaScript Logic
// Fully handles: Search, Consensus, Matrix, Network Graph, PDF Ingestion, Chat Agent, Equation Explainer, and Transitions
import { initTheme } from './js/theme.js';
import { renderLatex, renderMathInContainer } from './js/katex-helper.js';
import { initShortcuts, openModal, closeModal } from './js/shortcuts.js';
import { calculateReadingMetrics, formatReadingTimeBadge } from './js/reading-time.js';
import { exportBibliography } from './js/export.js';
import { exportPanelAsImage } from './js/screenshot.js';
import {
    getSavedSessions,
    saveSession,
    deleteSession,
    clearAllSessions,
    formatSessionDate,
} from './js/sessions.js';
import { initHero3D } from './js/hero-3d.js';
import {
    initTiltCards,
    initMagneticButtons,
    animatePanelEnter,
    animateStagger,
} from './js/motion.js';
import { createCitationVisualizer, synthesizeClientNetworkData } from './js/network-visualizer.js';
import { verifyPaperOpenAccess } from './js/open-access.js';
import { PDFVisualCopilot, computePopoverPosition } from './js/pdf-copilot.js';
import { TTSManager } from './js/tts.js';
import { fetchOpenAlexInstitutions, renderResearchMap } from './js/research-map.js';
import {
    trackConsensusGenerated,
    trackComparisonGenerated,
    trackExportTriggered,
    trackPdfUploaded,
} from './js/analytics.js';
import {
    normalizeDoiClient,
    getRetractionState,
    fetchRetractionBatch,
    applyRetractionStateToCard,
} from './js/retraction-batch.js';
import { createMultiQueryClient } from './js/multi-query-client.js';
import { saveCloudSnapshot, hydrateSessionFromCloudOrLocal } from './js/session-sync.js';
import {
    initWorkspaceBus,
    emitWorkspaceStateChange,
    normalizeDoiList,
} from './js/workspace-bus.js';

document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);
    const escapeHtml = (val) =>
        String(val ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    // ─── Theme System Initialization ───
    initTheme();

    // ─── 3D Universe & Kinetic Motion Suite ───
    let hero3DController = null;
    try {
        hero3DController = initHero3D('hero-3d-canvas');
    } catch (e) {
        console.warn('3D hero initialization skipped:', e);
    }

    window.addEventListener('themechange', (e) => {
        if (hero3DController && typeof hero3DController.setTheme === 'function') {
            hero3DController.setTheme(e.detail && e.detail.theme === 'dark');
        }
    });

    initTiltCards('.folio-card, .paper-card');
    initMagneticButtons('.oxford-btn');

    // ─── State Management ───
    let storedGeminiKey = localStorage.getItem('gemini_key') || '';
    if (storedGeminiKey.startsWith('AQ.' + 'Ab8RN6JNoL')) {
        console.warn('Automatically clearing old restricted Gemini API Key from localStorage.');
        localStorage.removeItem('gemini_key');
        storedGeminiKey = '';
    }

    const state = {
        apiKeys: {
            gemini: storedGeminiKey,
            groq: localStorage.getItem('groq_key') || '',
        },
        appPasscode: localStorage.getItem('app_passcode') || '',
        geminiKeyMode: localStorage.getItem('gemini_key_mode') || 'background', // 'background' or 'byok'
        activeModel: localStorage.getItem('active_model') || 'gemini-3.1-flash-lite',
        searchResults: [],
        selectedPaperIds: new Set(),
        selectedPaperId: null,
        networkInstance: null,
        consensusData: null,
        matrixData: [],
        currentQuery: '',
        activeTab: 'tab-consensus',
        activeSessionId: null,
        extensions: {},
        pdfChunks: [], // stored in memory after PDF upload
        formulas: [],
        selectedFormula: null,
    };

    // ─── DOM References ───

    const landingView = $('landing-view');
    const appView = $('app-view');

    // Transitions & Navigation
    const accessWorkspaceBtns = document.querySelectorAll('.access-workspace-btn');
    const landingSettingsBtn = $('landing-settings-btn');
    const navLandingLink = $('nav-landing-link');
    const navBrandBtn = $('nav-brand-btn');
    const navSettingsLink = $('nav-settings-link');
    const workspaceOverflowBtn = $('workspace-overflow-btn');
    const workspaceActionToolbar = $('workspace-action-toolbar');

    // Settings Modal elements
    const settingsBtn = $('settings-btn');
    const settingsModal = $('settings-modal');
    const settingsCloseBtn = $('settings-close-btn');
    const saveSettingsBtn = $('save-settings-btn');
    const geminiKeyModeBackground = $('gemini-key-mode-background');
    const geminiKeyModeByok = $('gemini-key-mode-byok');
    const geminiKeyInputContainer = $('gemini-key-input-container');
    const geminiKeyInput = $('gemini-key-input');
    const groqKeyInput = $('groq-key-input');
    const modelSelect = $('model-select');

    // Search and Core Workspace elements
    const landingSearchForm = $('landing-search-form');
    const landingSearchInput = $('landing-search-input');
    const searchForm = $('search-form');
    const searchInput = $('search-input');
    const workspaceTitle = $('workspace-title');
    const welcomeMessage = $('welcome-message');
    const loader = $('loader');
    const resultsList = $('results-list'); // Cited Publications Container

    // Consensus elements
    const papersSampledBadge = $('papers-sampled-badge');
    const consensusProgressBox = $('consensus-progress-box');
    const barSupports = $('consensus-bar-supports');
    const barNeutral = $('consensus-bar-neutral');
    const barContradicts = $('consensus-bar-contradicts');
    const statSupports = $('stat-supports');
    const statNeutral = $('stat-neutral');
    const statContradicts = $('stat-contradicts');
    const consensusSummaryText = $('consensus-summary-text');

    // Matrix & Network Graph
    const matrixBody = $('matrix-body');
    const exportCsvBtn = $('export-csv-btn');
    const networkContainer = $('network-container');

    // PDF Ingestion & Chat
    const uploadPdfBtn = $('upload-pdf-btn');
    const pdfFileInput = $('pdf-file-input');
    const chatForm = $('chat-form');
    const chatInput = $('chat-input');
    const chatMessages = $('chat-messages');

    // Equation Explainer
    const formulaList = $('formula-list');
    const formulaExplanation = $('formula-explanation');
    const selectedFormulaText = $('selected-formula-text');
    const selectedFormulaDesc = $('selected-formula-desc');

    // ─── Initialize settings fields ───
    if (state.geminiKeyMode === 'byok') {
        if (geminiKeyModeByok) geminiKeyModeByok.checked = true;
        if (geminiKeyInputContainer) geminiKeyInputContainer.classList.remove('hidden');
    } else {
        if (geminiKeyModeBackground) geminiKeyModeBackground.checked = true;
        if (geminiKeyInputContainer) geminiKeyInputContainer.classList.add('hidden');
    }

    if (geminiKeyInput) geminiKeyInput.value = state.apiKeys.gemini;
    if (groqKeyInput) groqKeyInput.value = state.apiKeys.groq;
    if (modelSelect) modelSelect.value = state.activeModel;

    // Toggle custom key visibility based on mode selection
    const updateGeminiKeyModeUI = () => {
        if (geminiKeyModeByok && geminiKeyModeByok.checked) {
            geminiKeyInputContainer.classList.remove('hidden');
        } else {
            geminiKeyInputContainer.classList.add('hidden');
        }
    };
    if (geminiKeyModeBackground)
        geminiKeyModeBackground.addEventListener('change', updateGeminiKeyModeUI);
    if (geminiKeyModeByok) geminiKeyModeByok.addEventListener('change', updateGeminiKeyModeUI);

    const TOOLBAR_CLOSED_CLASSES =
        'hidden lg:flex lg:static lg:flex-row lg:w-auto lg:p-0 lg:border-0 lg:shadow-none lg:bg-transparent items-center gap-2';
    const TOOLBAR_OPEN_CLASSES =
        'flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 absolute top-full right-4 left-4 sm:left-auto sm:w-auto mt-2 p-3 bg-surface border border-outline rounded-xl shadow-lg z-50 lg:static lg:flex lg:flex-row lg:w-auto lg:p-0 lg:mt-0 lg:border-0 lg:shadow-none lg:bg-transparent';

    function setWorkspaceDrawerOpen(isOpen) {
        if (!workspaceActionToolbar || !workspaceOverflowBtn) return;
        workspaceActionToolbar.className = isOpen ? TOOLBAR_OPEN_CLASSES : TOOLBAR_CLOSED_CLASSES;
        workspaceOverflowBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }

    if (workspaceOverflowBtn && workspaceActionToolbar) {
        workspaceOverflowBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isExpanded = workspaceOverflowBtn.getAttribute('aria-expanded') === 'true';
            setWorkspaceDrawerOpen(!isExpanded);
        });

        workspaceActionToolbar.addEventListener('click', (e) => {
            if (e.target.closest('button') && window.innerWidth < 1024) {
                setWorkspaceDrawerOpen(false);
            }
        });

        document.addEventListener('click', (e) => {
            if (
                workspaceOverflowBtn.getAttribute('aria-expanded') === 'true' &&
                !workspaceActionToolbar.contains(e.target) &&
                !workspaceOverflowBtn.contains(e.target)
            ) {
                setWorkspaceDrawerOpen(false);
            }
        });

        window.addEventListener('resize', () => {
            if (window.innerWidth >= 1024) {
                setWorkspaceDrawerOpen(false);
            }
        });
    }

    // ─── View Transition Helpers ───
    /**
     * Transitions the application view from the public landing page to the main scholarly workspace.
     * Automatically triggers a recalculation and fit of the citation network if initialized.
     * @returns {void}
     */
    function switchToWorkspace() {
        if (hero3DController) hero3DController.pause();
        document.body.classList.remove('show-landing');
        document.body.classList.add('show-app');
        landingView.classList.add('hidden');
        appView.classList.remove('hidden');

        // Trigger Vis Network resize recalculations on next animation frame
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
                if (state.networkInstance) {
                    state.networkInstance.setSize('100%', '100%');
                    state.networkInstance.redraw?.();
                    state.networkInstance.fit();
                }
            });
        }
    }

    /**
     * Transitions the application view from the scholarly workspace back to the public landing page.
     * @returns {void}
     */
    function switchToLanding() {
        setWorkspaceDrawerOpen(false);
        if (hero3DController) hero3DController.resume();
        document.body.classList.remove('show-app');
        document.body.classList.add('show-landing');
        appView.classList.add('hidden');
        landingView.classList.remove('hidden');
    }

    // ─── Workspace Multi-Tab Switching System ───
    const tabBtns = document.querySelectorAll('.workspace-tab-btn');
    const tabPanes = document.querySelectorAll('.workspace-tab-pane');

    /**
     * Switches the active workspace tab pane, synchronizes tab button aria attributes and active classes.
     * Dynamically triggers Vis.js network graph / Leaflet / PDF.js resizing on tab activation.
     * @param {string} targetTabId - The DOM element ID of the workspace tab pane to display.
     * @returns {void}
     */
    function switchWorkspaceTab(targetTabId) {
        state.activeTab = targetTabId;
        tabBtns.forEach((btn) => {
            const isMatch = btn.getAttribute('data-tab') === targetTabId;
            btn.classList.toggle('active', isMatch);
            btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
            btn.setAttribute('tabindex', isMatch ? '0' : '-1');
        });

        let activePane = null;
        tabPanes.forEach((pane) => {
            const isMatch = pane.id === targetTabId;
            pane.classList.toggle('active', isMatch);
            if (isMatch) {
                pane.classList.remove('hidden');
                activePane = pane;
            } else {
                pane.classList.add('hidden');
            }
        });

        if (activePane) {
            animatePanelEnter(activePane);
        }

        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
                if (targetTabId === 'tab-graph') {
                    if (state.networkInstance) {
                        state.networkInstance.setSize('100%', '100%');
                        state.networkInstance.redraw?.();
                        state.networkInstance.fit();
                    }
                    if (researchMapState?.map && typeof researchMapState.map.invalidateSize === 'function') {
                        researchMapState.map.invalidateSize();
                    }
                } else if (targetTabId === 'tab-copilot') {
                    pdfCopilot.handleResize?.();
                }
            });
        }
        emitWorkspaceStateChange(window, getWorkspaceSnapshot());
    }

    // Set initial roving tabindex on tabs
    tabBtns.forEach((btn) => {
        const isActive = btn.classList.contains('active');
        btn.setAttribute('tabindex', isActive ? '0' : '-1');
    });

    tabBtns.forEach((btn, index) => {
        btn.addEventListener('click', () => {
            const tabId = btn.getAttribute('data-tab');
            if (tabId) switchWorkspaceTab(tabId);
        });

        btn.addEventListener('keydown', (e) => {
            let nextIndex = null;
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                nextIndex = (index + 1) % tabBtns.length;
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                nextIndex = (index - 1 + tabBtns.length) % tabBtns.length;
            } else if (e.key === 'Home') {
                nextIndex = 0;
            } else if (e.key === 'End') {
                nextIndex = tabBtns.length - 1;
            }

            if (nextIndex !== null) {
                e.preventDefault();
                const nextBtn = tabBtns[nextIndex];
                const tabId = nextBtn.getAttribute('data-tab');
                if (tabId) {
                    switchWorkspaceTab(tabId);
                    nextBtn.focus();
                }
            }
        });
    });

    // Bind transition triggers
    accessWorkspaceBtns.forEach((btn) => {
        btn.addEventListener('click', switchToWorkspace);
    });

    if (navLandingLink) navLandingLink.addEventListener('click', switchToLanding);
    if (navBrandBtn) navBrandBtn.addEventListener('click', switchToLanding);

    // Bind Settings open triggers
    if (landingSettingsBtn) {
        landingSettingsBtn.addEventListener('click', () =>
            settingsModal.classList.remove('hidden'),
        );
    }
    if (navSettingsLink) {
        navSettingsLink.addEventListener('click', () => settingsModal.classList.remove('hidden'));
    }
    if (settingsBtn) {
        settingsBtn.addEventListener('click', () => settingsModal.classList.remove('hidden'));
    }
    if (settingsCloseBtn) {
        settingsCloseBtn.addEventListener('click', () => settingsModal.classList.add('hidden'));
    }
    window.addEventListener('click', (e) => {
        if (e.target === settingsModal) closeModal(settingsModal);
        if (commandPaletteModal && e.target === commandPaletteModal)
            closeModal(commandPaletteModal);
        if (shortcutsModal && e.target === shortcutsModal) closeModal(shortcutsModal);
        if (sessionsModal && e.target === sessionsModal) closeModal(sessionsModal);
    });

    // ─── Keyboard Shortcuts & Accessibility (Issue #13) ───
    const commandPaletteModal = $('command-palette-modal');
    const paletteSearchInput = $('palette-search-input');
    const paletteSearchForm = $('palette-search-form');
    const paletteCloseBtn = $('palette-close-btn');
    const shortcutsModal = $('shortcuts-modal');
    const shortcutsBtn = $('shortcuts-btn');
    const landingShortcutsBtn = $('landing-shortcuts-btn');
    const shortcutsCloseBtn = $('shortcuts-close-btn');

    initShortcuts({
        onSwitchTab: (tabId) => switchWorkspaceTab(tabId),
        onCloseModals: () => setWorkspaceDrawerOpen(false),
    });

    if (paletteCloseBtn && commandPaletteModal) {
        paletteCloseBtn.addEventListener('click', () => closeModal(commandPaletteModal));
    }
    if (shortcutsCloseBtn && shortcutsModal) {
        shortcutsCloseBtn.addEventListener('click', () => closeModal(shortcutsModal));
    }
    if (shortcutsBtn && shortcutsModal) {
        shortcutsBtn.addEventListener('click', () => openModal(shortcutsModal));
    }
    if (landingShortcutsBtn && shortcutsModal) {
        landingShortcutsBtn.addEventListener('click', () => openModal(shortcutsModal));
    }
    if (paletteSearchForm && paletteSearchInput) {
        paletteSearchForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const q = paletteSearchInput.value.trim();
            if (q) {
                closeModal(commandPaletteModal);
                switchToWorkspace();
                if (searchInput) searchInput.value = q;
                triggerWorkspaceSearch(q);
            }
        });
    }

    // Save Settings
    if (saveSettingsBtn) {
        saveSettingsBtn.addEventListener('click', () => {
            const isByok = geminiKeyModeByok && geminiKeyModeByok.checked;
            state.geminiKeyMode = isByok ? 'byok' : 'background';
            state.apiKeys.gemini = isByok ? geminiKeyInput.value.trim() : '';
            state.apiKeys.groq = groqKeyInput.value.trim();
            state.activeModel = modelSelect.value;

            localStorage.setItem('gemini_key_mode', state.geminiKeyMode);
            if (isByok) {
                localStorage.setItem('gemini_key', state.apiKeys.gemini);
            } else {
                localStorage.removeItem('gemini_key');
            }
            localStorage.setItem('groq_key', state.apiKeys.groq);
            localStorage.setItem('active_model', state.activeModel);

            appendChat(
                'System',
                `Settings saved. Active model: <strong>${state.activeModel}</strong>. Key mode: <strong>${state.geminiKeyMode === 'byok' ? 'BYOK (Custom Key)' : 'System Background Key'}</strong>`,
            );
            settingsModal.classList.add('hidden');
        });
    }

    // ─── Utility: Build request headers ───
    function getHeaders() {
        const headers = { 'Content-Type': 'application/json' };
        if (state.geminiKeyMode === 'byok' && state.apiKeys.gemini) {
            headers['x-gemini-key'] = state.apiKeys.gemini;
        }
        if (state.apiKeys.groq) {
            headers['x-groq-key'] = state.apiKeys.groq;
        }
        const passcode = state.appPasscode || localStorage.getItem('app_passcode') || '';
        if (passcode.trim()) {
            headers['x-app-passcode'] = passcode.trim();
        }
        return headers;
    }

    // ─── Utility: Append chat messages ───
    function appendChat(sender, content) {
        const div = document.createElement('div');
        div.className = `message ${sender === 'User' ? 'user-message' : sender === 'System' ? 'system-message' : 'ai-message'}`;
        div.textContent = String(content || '');
        chatMessages.appendChild(div);
        renderMathInContainer(div);
        chatMessages.scrollTop = chatMessages.scrollHeight;
        return div;
    }

    function appendTypingIndicator() {
        const div = document.createElement('div');
        div.id = 'typing-indicator';
        div.className = 'message system-message';

        const spinner = document.createElement('span');
        spinner.className = 'spinner';
        spinner.style.width = '14px';
        spinner.style.height = '14px';
        spinner.style.display = 'inline-block';
        spinner.style.verticalAlign = 'middle';
        spinner.style.marginRight = '8px';

        div.appendChild(spinner);
        div.appendChild(document.createTextNode(' Agent is synthesizing...'));

        chatMessages.appendChild(div);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function removeTypingIndicator() {
        const el = $('typing-indicator');
        if (el) el.remove();
    }

    // ══════════════════════════════════════════════════════
    //  SEARCH HANDLERS
    // ══════════════════════════════════════════════════════

    // Quick search from Landing Page
    if (landingSearchForm) {
        landingSearchForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const query = landingSearchInput.value.trim();
            if (!query) return;

            // Copy value to dashboard search bar and transition
            searchInput.value = query;
            switchToWorkspace();

            // Fire main workspace search
            triggerWorkspaceSearch(query);
        });
    }

    // Search from Workspace Header
    if (searchForm) {
        searchForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const query = searchInput.value.trim();
            if (!query) return;

            triggerWorkspaceSearch(query);
        });
    }

    let researchMapState = null;
    async function initMap(query) {
        const container = $('research-map-container');
        const summary = $('research-map-summary');
        if (!container) return;
        if (summary) summary.textContent = 'Mapping global institutions...';
        const institutions = await fetchOpenAlexInstitutions(query);
        researchMapState = renderResearchMap(container, institutions, researchMapState);
        if (summary) {
            summary.textContent =
                institutions.length > 0
                    ? `${institutions.length} publishing institution${institutions.length === 1 ? '' : 's'} mapped`
                    : 'No institutional geolocation data found for this query';
        }
    }

    async function triggerWorkspaceSearch(query) {
        multiQueryClient.cancel();
        initMap(query);
        // Reset UI Elements
        state.currentQuery = query;
        if (workspaceTitle) workspaceTitle.innerText = query;
        if (welcomeMessage) welcomeMessage.classList.add('hidden');
        if (consensusSummaryText) consensusSummaryText.classList.add('hidden');
        resultsList.innerHTML = '';
        loader.classList.remove('hidden');
        consensusProgressBox.classList.add('hidden');

        if (papersSampledBadge) {
            papersSampledBadge.innerText = 'Analyzing Query...';
        }

        matrixBody.innerHTML =
            '<tr><td colspan="6" class="py-8 text-center text-secondary italic">Extracting study parameters...</td></tr>';
        networkContainer.innerHTML = `
            <div class="absolute inset-0 flex items-center justify-center text-center p-8 font-mono text-xs uppercase tracking-widest text-secondary bg-background/90 z-10 pointer-events-none">
                Graphizing citation networks...
            </div>
        `;

        try {
            const res = await fetch('/api/search', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify({ query }),
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.message || `Search failed (HTTP ${res.status})`);
            }

            const data = await res.json();
            state.searchResults = data.papers || [];
            loader.classList.add('hidden');

            if (state.searchResults.length === 0) {
                resultsList.innerHTML =
                    '<div class="text-sm italic text-secondary p-4">No matching papers found. Try another query.</div>';
                if (papersSampledBadge) papersSampledBadge.innerText = '0 Papers Sampled';
                return;
            }

            if (papersSampledBadge)
                papersSampledBadge.innerText = `${state.searchResults.length} Papers Sampled`;

            renderPaperCards();

            // Run analysis & batch retraction verification concurrently
            runRetractionBatchCheck(state.searchResults);
            runConsensus(query);
            runComparison();
            runNetworkGraph(query);
            emitWorkspaceStateChange(window, getWorkspaceSnapshot());
        } catch (error) {
            console.error('Search error:', error);
            loader.classList.add('hidden');
            resultsList.innerHTML = `<div class="text-xs text-red-700 border border-red-200 bg-red-50 p-4">Error: ${escapeHtml(error?.message || 'Search failed')}</div>`;
            if (papersSampledBadge) papersSampledBadge.innerText = 'Search Error';
        }
    }

    // ─── Render Cited Publication Cards in Literature Explorer ───
    /**
     * Renders responsive publication cards in the Literature Explorer grid.
     * Updates the literature explorer tab count badge with current result size.
     * @returns {void}
     */
    /**
     * Derives a stable key for a paper entry distinguishing IDs from index fallbacks.
     * @param {Object} paper
     * @param {number} idx
     * @returns {string}
     */
    function getPaperKey(paper, idx) {
        return paper && paper.id !== undefined && paper.id !== null && paper.id !== ''
            ? `id:${paper.id}`
            : `idx:${idx}`;
    }

    // ── Retraction & Reliability Batch Verification (Phase 3 / Issue #28) ──
    async function runRetractionBatchCheck(papers) {
        if (!Array.isArray(papers) || papers.length === 0) return;
        await fetchRetractionBatch(papers, { headers: getHeaders() });

        const renderedCards = resultsList ? resultsList.querySelectorAll('.paper-card') : [];
        renderedCards.forEach((card) => {
            const idx = Number(card.dataset.paperIdx);
            const paper = Number.isInteger(idx) ? state.searchResults[idx] : null;
            if (paper) {
                applyRetractionStateToCard(
                    paper,
                    card,
                    paper._retractionEntry || paper.retractionEntry || null,
                );
            }
        });

        refreshMatrixRetractionStatuses();
    }

    // ══════════════════════════════════════════════════════
    //  OPT-IN MULTI-AGENT ORCHESTRATION CLIENT (Phase 3)
    // ══════════════════════════════════════════════════════
    const deepSynthesisBtn = $('deep-synthesis-btn');
    const multiQueryStrip = $('multi-query-trace-strip');
    const multiQueryStatusLabel = $('multi-query-status-label');
    const multiQueryCancelBtn = $('multi-query-cancel-btn');
    const multiQueryCollapseBtn = $('multi-query-collapse-btn');
    const multiQueryTraceBody = $('multi-query-trace-body');
    const multiQueryPills = $('multi-query-agent-pills');
    const multiQueryResultEl = $('multi-query-synthesis-result');

    const multiQueryClient = createMultiQueryClient();

    function setMultiQueryAgentPill(agentName, status, labelSuffix) {
        if (!multiQueryPills || !agentName) return;
        const pill = multiQueryPills.querySelector(`[data-agent="${agentName}"]`);
        if (!pill) return;
        pill.dataset.status = status;
        pill.textContent = `${agentName}: ${labelSuffix}`;
    }

    function resetMultiQueryTraceUI(queryText) {
        if (multiQueryStrip) multiQueryStrip.classList.remove('hidden');
        if (multiQueryTraceBody) multiQueryTraceBody.classList.remove('hidden');
        if (multiQueryCollapseBtn) {
            multiQueryCollapseBtn.setAttribute('aria-expanded', 'true');
            multiQueryCollapseBtn.textContent = 'Collapse';
        }
        if (multiQueryCancelBtn) multiQueryCancelBtn.classList.remove('hidden');
        if (multiQueryResultEl) {
            multiQueryResultEl.classList.add('hidden');
            multiQueryResultEl.textContent = '';
        }
        if (multiQueryStatusLabel) {
            multiQueryStatusLabel.textContent = `Running multi-agent synthesis for "${queryText}"...`;
        }
        ['memory', 'search', 'analysis', 'methodology', 'writing'].forEach((agent) => {
            setMultiQueryAgentPill(agent, 'idle', 'queued');
        });
    }

    if (multiQueryCollapseBtn && multiQueryTraceBody) {
        multiQueryCollapseBtn.addEventListener('click', () => {
            const isHidden = multiQueryTraceBody.classList.toggle('hidden');
            multiQueryCollapseBtn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
            multiQueryCollapseBtn.textContent = isHidden ? 'Expand' : 'Collapse';
        });
    }

    if (multiQueryCancelBtn) {
        multiQueryCancelBtn.addEventListener('click', () => {
            multiQueryClient.cancel();
        });
    }

    if (deepSynthesisBtn) {
        deepSynthesisBtn.addEventListener('click', () => {
            const query = state.currentQuery || (searchInput ? searchInput.value.trim() : '');
            if (!query) {
                showSessionToast('Enter a research query first to run Deep Multi-Agent Synthesis.');
                if (searchInput) searchInput.focus();
                return;
            }

            const contextSnippets = [];
            if (state.consensusData?.summaryText) {
                contextSnippets.push(`Current consensus summary: ${state.consensusData.summaryText}`);
            }
            if (Array.isArray(state.searchResults) && state.searchResults.length > 0) {
                const topPapers = state.searchResults
                    .slice(0, 5)
                    .map((p) => `${p.title || 'Untitled'} (${p.year || 'N/A'}): ${(p.abstract || '').slice(0, 300)}`)
                    .join('\n');
                contextSnippets.push(`Sampled papers:\n${topPapers}`);
            }
            const context = contextSnippets.join('\n\n').slice(0, 15000) || undefined;

            resetMultiQueryTraceUI(query);

            multiQueryClient.start({
                query,
                context,
                mode: 'parallel',
                headers: getHeaders(),
                onEvent: (evt) => {
                    const agent = evt?.data?.agent;
                    if (evt.event === 'agent:start') {
                        setMultiQueryAgentPill(agent, 'running', 'running...');
                    } else if (evt.event === 'agent:done') {
                        const dur = typeof evt.data?.durationMs === 'number' ? ` (${evt.data.durationMs}ms)` : '';
                        setMultiQueryAgentPill(agent, 'done', `done${dur}`);
                    } else if (evt.event === 'agent:error') {
                        setMultiQueryAgentPill(agent, 'error', 'error');
                    }
                },
                onComplete: (result) => {
                    if (multiQueryCancelBtn) multiQueryCancelBtn.classList.add('hidden');
                    if (multiQueryStatusLabel) {
                        multiQueryStatusLabel.textContent = 'Multi-Agent Synthesis Complete';
                    }
                    if (multiQueryResultEl) {
                        multiQueryResultEl.textContent = result?.finalAnswer || 'Synthesis complete.';
                        multiQueryResultEl.classList.remove('hidden');
                    }
                },
                onError: (err) => {
                    if (multiQueryCancelBtn) multiQueryCancelBtn.classList.add('hidden');
                    if (multiQueryStatusLabel) {
                        multiQueryStatusLabel.textContent = `Multi-Agent Trace Interrupted: ${err?.message || 'Error'}`;
                    }
                    if (multiQueryResultEl) {
                        multiQueryResultEl.textContent = `Partial trace preserved. ${err?.message || 'Please check your API key or try again.'}`;
                        multiQueryResultEl.classList.remove('hidden');
                    }
                },
                onAbort: () => {
                    if (multiQueryCancelBtn) multiQueryCancelBtn.classList.add('hidden');
                    if (multiQueryStatusLabel) {
                        multiQueryStatusLabel.textContent = 'Multi-Agent Synthesis Cancelled';
                    }
                },
            });
        });
    }

    async function openRecommendModal(sourcePaper) {
        const modal = $('recommend-modal');
        const bodyEl = $('recommend-modal-body');
        const titleEl = $('recommend-modal-title');
        const closeBtn = $('close-recommend-modal-btn');
        if (!modal || !bodyEl) return;

        if (titleEl) {
            titleEl.textContent = `Similar to: ${sourcePaper.title || 'Selected Paper'}`;
        }
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        bodyEl.innerHTML =
            '<div class="py-8 text-center font-mono text-xs text-secondary">Fetching Semantic Scholar graph recommendations...</div>';

        const closeRec = () => {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        };
        if (closeBtn) closeBtn.onclick = closeRec;

        try {
            const res = await fetch('/api/recommend', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify({
                    paperId:
                        sourcePaper.id && !String(sourcePaper.id).includes(':')
                            ? sourcePaper.id
                            : undefined,
                    doi: sourcePaper.doi,
                    limit: 10,
                }),
            });
            const data = await res.json();
            const recs = Array.isArray(data?.papers) ? data.papers : [];
            if (recs.length === 0) {
                bodyEl.innerHTML =
                    '<div class="py-8 text-center text-sm text-secondary italic">No similar papers returned for this publication.</div>';
                return;
            }

            bodyEl.innerHTML = '';
            recs.forEach((rec) => {
                const item = document.createElement('div');
                item.className = 'p-4 rounded-lg border border-outline bg-surface-muted space-y-2';
                const simPct = Math.round((rec.similarityScore || 0.8) * 100);
                item.innerHTML = `
                    <div class="flex items-start justify-between gap-3">
                        <h4 class="rec-title font-semibold text-sm text-accent"></h4>
                        <span class="font-mono text-[10px] px-2 py-0.5 rounded bg-accent/10 text-accent shrink-0">${simPct}% Match</span>
                    </div>
                    <div class="rec-meta font-mono text-xs text-secondary"></div>
                    <div class="flex items-center justify-end gap-2 pt-1">
                        <button class="add-rec-btn px-2.5 py-1 text-xs font-mono bg-primary text-white rounded hover:bg-primary-hover transition-colors cursor-pointer">+ Add to Workspace</button>
                    </div>
                `;
                item.querySelector('.rec-title').textContent = rec.title || 'Untitled';
                item.querySelector('.rec-meta').textContent = `${rec.year || 'N/A'} • ${rec.citations || 0} citations`;
                const addBtn = item.querySelector('.add-rec-btn');
                addBtn.addEventListener('click', () => {
                    if (!state.searchResults.some((p) => p.id === rec.id)) {
                        state.searchResults.push(rec);
                        renderPaperCards();
                    }
                    addBtn.textContent = 'Added';
                    addBtn.disabled = true;
                });
                bodyEl.appendChild(item);
            });
        } catch {
            bodyEl.innerHTML =
                '<div class="py-8 text-center text-sm text-rose-600">Failed to load recommendations.</div>';
        }
    }

    function renderPaperCards() {
        resultsList.innerHTML = '';

        const tabLitBadge = $('tab-badge-literature');
        if (tabLitBadge) {
            tabLitBadge.innerText = `${state.searchResults.length}`;
        }

        if (state.searchResults.length === 0) {
            resultsList.innerHTML = `
                <div class="col-span-full py-16 text-center text-secondary italic bg-surface border border-outline rounded-xl p-8">
                    No matching papers found. Try another query.
                </div>
            `;
            return;
        }

        state.searchResults.forEach((paper, idx) => {
            const card = document.createElement('div');
            const rawStance = paper.consensusStance || 'neutral';
            const stance =
                rawStance === 'supports' || rawStance === 'contradicts' ? rawStance : 'neutral';
            const idxStr = String(idx + 1).padStart(2, '0');

            card.className = `paper-card ${state.selectedPaperId === paper.id ? 'selected' : ''}`;

            const authorsStr = (paper.authors || []).join(', ') || 'Unknown Authors';
            const abstractExcerpt = paper.abstract
                ? paper.abstract.length > 240
                    ? paper.abstract.substring(0, 240) + '...'
                    : paper.abstract
                : 'No abstract available.';

            const readingMetrics = calculateReadingMetrics(paper.abstract || paper.title || '');
            const readingBadgeHtml = formatReadingTimeBadge(readingMetrics);

            const safePaperIdAttr = escapeHtml(paper.id || idx);
            const safeYear = escapeHtml(paper.year || 'N/A');
            const safeCitations = escapeHtml(paper.citations || paper.citationCount || 0);
            const safeDownloadUrl =
                paper.downloadUrl && /^https?:\/\//i.test(paper.downloadUrl)
                    ? escapeHtml(paper.downloadUrl)
                    : '';
            const safeDoiHref = paper.doi
                ? `https://doi.org/${escapeHtml(encodeURIComponent(paper.doi))}`
                : '';

            card.dataset.paperIdx = String(idx);
            card.innerHTML = `
                <div class="space-y-3 paper-card-content">
                    <div class="flex items-center justify-between text-xs font-mono text-secondary">
                        <div class="flex items-center gap-2 flex-wrap paper-meta-pills">
                            <input type="checkbox" class="paper-select-checkbox cursor-pointer rounded border-outline text-accent focus:ring-accent/20" data-paper-id="${safePaperIdAttr}" title="Select for bibliography citation" aria-label="Select paper for bibliography">
                            <span class="stance-pill ${stance}">
                                <span class="material-symbols-outlined text-[13px]">${stance === 'supports' ? 'check_circle' : stance === 'contradicts' ? 'cancel' : 'help'}</span>
                                ${stance}
                            </span>
                            <span class="text-secondary-muted">•</span>
                            <span>${safeYear}</span>
                            <span class="text-secondary-muted">•</span>
                            ${readingBadgeHtml}
                            <span class="retraction-slot inline-flex items-center gap-1.5 min-h-[22px]"></span>
                        </div>
                        <span class="font-semibold text-accent font-mono">#${idxStr}</span>
                    </div>

                    <h3 class="paper-title serif-heading text-lg font-bold text-on-surface hover:text-accent transition-colors leading-snug"></h3>
                    
                    <p class="paper-authors text-xs text-accent/70 font-mono line-clamp-1"></p>

                    <p class="paper-abstract text-xs text-secondary leading-relaxed line-clamp-3"></p>
                </div>

                <div class="pt-3 border-t border-outline flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                    <span class="text-secondary-muted flex items-center gap-1">
                        <span class="material-symbols-outlined text-sm">format_quote</span>
                        ${safeCitations} citations
                    </span>
                    <div class="paper-card-actions flex flex-wrap items-center gap-2">
                        ${safeDownloadUrl ? `<a href="${safeDownloadUrl}" target="_blank" rel="noopener noreferrer" class="oa-pdf-badge px-2 py-0.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded text-xs flex items-center gap-1 transition-colors" title="Open legal free PDF"><span class="material-symbols-outlined text-xs">picture_as_pdf</span><span>Read Free PDF</span></a>` : ''}
                        ${safeDoiHref ? `<a href="${safeDoiHref}" target="_blank" rel="noopener" class="text-xs text-accent hover:underline flex items-center gap-0.5"><span>DOI</span><span class="material-symbols-outlined text-xs">open_in_new</span></a>` : ''}
                        <button class="audio-briefing-btn px-2.5 py-1 bg-surface-muted hover:bg-primary-light text-accent border border-outline rounded text-xs transition-colors cursor-pointer flex items-center gap-1" title="Play Audio Briefing">
                            <span class="material-symbols-outlined text-xs">podcasts</span><span>Audio</span>
                        </button>
                        <button class="find-similar-btn px-2.5 py-1 bg-surface-muted hover:bg-primary-light text-accent border border-outline rounded text-xs transition-colors cursor-pointer flex items-center gap-1" title="Find Similar Papers">
                            <span class="material-symbols-outlined text-xs">manage_search</span><span>Find Similar</span>
                        </button>
                        <button class="inspect-btn px-2.5 py-1 bg-surface-muted hover:bg-primary-light text-accent border border-outline rounded text-xs transition-colors cursor-pointer">
                            Inspect Intents
                        </button>
                    </div>
                </div>
            `;

            const titleEl = card.querySelector('.paper-title');
            if (titleEl) titleEl.textContent = paper.title || 'Untitled Publication';

            const authorsEl = card.querySelector('.paper-authors');
            if (authorsEl) authorsEl.textContent = authorsStr;

            const abstractEl = card.querySelector('.paper-abstract');
            if (abstractEl) abstractEl.textContent = abstractExcerpt;

            card.addEventListener('click', (e) => {
                if (e.target.closest('a') || e.target.closest('.paper-select-checkbox')) return;

                document
                    .querySelectorAll('#results-list .paper-card')
                    .forEach((c) => c.classList.remove('selected'));
                card.classList.add('selected');
                state.selectedPaperId = paper.id;
                appendChat('System', `Publication #${idxStr} selected: "${paper.title}"`);
                loadCitationContext(paper);

                if (e.target.closest('.audio-briefing-btn')) {
                    e.stopPropagation();
                    startAudioBriefing({ type: 'paper', paper });
                    return;
                }
                if (e.target.closest('.find-similar-btn')) {
                    e.stopPropagation();
                    openRecommendModal(paper);
                    return;
                }
                if (e.target.closest('.inspect-btn')) {
                    switchWorkspaceTab('tab-copilot');
                }
            });

            resultsList.appendChild(card);
            applyRetractionStateToCard(
                paper,
                card,
                paper._retractionEntry || paper.retractionEntry || null,
            );
            verifyPaperOpenAccess(paper, card, idx * 100);
        });

        animateStagger(resultsList.querySelectorAll('.paper-card'));
    }

    // ══════════════════════════════════════════════════════
    //  PODCAST AUDIO BRIEFING (Issue #12)
    // ══════════════════════════════════════════════════════
    let currentPodcastTurns = [];
    const ttsManager = new TTSManager({
        onTurnChange: (idx, turn) => {
            const speakerEl = $('podcast-dock-speaker');
            if (speakerEl) {
                speakerEl.textContent = `Host ${turn.speaker} • Turn ${idx + 1}/${currentPodcastTurns.length}`;
            }
            document.querySelectorAll('#podcast-transcript-body .transcript-turn').forEach((el, i) => {
                el.classList.toggle('ring-2', i === idx);
                el.classList.toggle('ring-primary', i === idx);
                if (i === idx) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });
        },
        onStateChange: (nextState) => {
            const wave = $('podcast-wave');
            const playBtn = $('podcast-play-pause-btn');
            if (wave) wave.classList.toggle('active', nextState === 'playing');
            if (playBtn) {
                playBtn.textContent =
                    nextState === 'playing' ? 'Pause' : nextState === 'paused' ? 'Resume' : 'Play';
            }
        },
        onComplete: () => {
            const speakerEl = $('podcast-dock-speaker');
            if (speakerEl) speakerEl.textContent = 'Briefing complete';
        },
    });

    function populatePodcastVoices() {
        const selA = $('podcast-voice-a');
        const selB = $('podcast-voice-b');
        if (!selA || !selB) return;
        const voices = ttsManager.getVoices();
        if (voices.length === 0) return;
        const { voiceA, voiceB } = ttsManager.autoPairVoices();
        [selA, selB].forEach((sel, idx) => {
            sel.innerHTML = '';
            voices.forEach((v) => {
                const opt = document.createElement('option');
                opt.value = v.name;
                opt.textContent = v.name;
                if ((idx === 0 && voiceA?.name === v.name) || (idx === 1 && voiceB?.name === v.name)) {
                    opt.selected = true;
                }
                sel.appendChild(opt);
            });
        });
    }

    function renderPodcastTranscript(turns) {
        const body = $('podcast-transcript-body');
        if (!body) return;
        body.innerHTML = '';
        turns.forEach((t, idx) => {
            const row = document.createElement('div');
            row.className = 'transcript-turn p-3 rounded-lg border border-outline bg-surface-muted';
            const label = document.createElement('span');
            label.className = `font-mono text-[10px] font-bold uppercase mr-2 px-1.5 py-0.5 rounded ${t.speaker === 'A' ? 'bg-primary text-white' : 'bg-emerald-600 text-white'}`;
            label.textContent = `Host ${t.speaker}`;
            const text = document.createElement('span');
            text.textContent = t.text;
            row.appendChild(label);
            row.appendChild(text);
            row.addEventListener('click', () => ttsManager.play(turns, idx));
            body.appendChild(row);
        });
    }

    async function startAudioBriefing(payload) {
        const dock = $('podcast-player-dock');
        const titleEl = $('podcast-dock-title');
        const speakerEl = $('podcast-dock-speaker');
        if (dock) dock.classList.remove('hidden');
        if (titleEl) {
            titleEl.textContent =
                payload.type === 'consensus'
                    ? `Consensus: ${payload.query || 'Briefing'}`
                    : payload.paper?.title || 'Paper Briefing';
        }
        if (speakerEl) speakerEl.textContent = 'Generating two-host script...';

        try {
            const res = await fetch('/api/podcast-script', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            currentPodcastTurns = Array.isArray(data?.turns) ? data.turns : [];
            if (currentPodcastTurns.length === 0) {
                if (speakerEl) speakerEl.textContent = 'Script unavailable';
                return;
            }
            populatePodcastVoices();
            renderPodcastTranscript(currentPodcastTurns);
            ttsManager.play(currentPodcastTurns, 0);
        } catch {
            if (speakerEl) speakerEl.textContent = 'Failed to generate script';
        }
    }

    $('consensus-audio-briefing-btn')?.addEventListener('click', () => {
        if (!state.consensusData) return;
        startAudioBriefing({
            type: 'consensus',
            query: state.currentQuery,
            consensus: state.consensusData,
        });
    });

    $('podcast-play-pause-btn')?.addEventListener('click', () => {
        if (ttsManager.state === 'playing') ttsManager.pause();
        else if (ttsManager.state === 'paused') ttsManager.resume();
        else if (currentPodcastTurns.length > 0) ttsManager.play(currentPodcastTurns, 0);
    });

    $('podcast-stop-btn')?.addEventListener('click', () => ttsManager.stop());

    document.querySelectorAll('.podcast-speed-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const spd = Number(btn.dataset.speed || 1);
            ttsManager.setSpeed(spd);
            document.querySelectorAll('.podcast-speed-btn').forEach((b) => {
                b.classList.toggle('bg-primary', b === btn);
                b.classList.toggle('text-white', b === btn);
            });
        });
    });

    $('podcast-voice-a')?.addEventListener('change', (e) => {
        ttsManager.setVoices(e.target.value, null);
    });
    $('podcast-voice-b')?.addEventListener('change', (e) => {
        ttsManager.setVoices(null, e.target.value);
    });

    $('podcast-transcript-btn')?.addEventListener('click', () => {
        const modal = $('podcast-transcript-modal');
        if (modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }
    });
    $('close-podcast-transcript-btn')?.addEventListener('click', () => {
        const modal = $('podcast-transcript-modal');
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
    });

    // ══════════════════════════════════════════════════════
    //  CONSENSUS METER
    // ══════════════════════════════════════════════════════
    function applyConsensusData(data) {
        if (!data) return;
        state.consensusData = data;

        const score = data.consensusScore || 0;
        if (papersSampledBadge) {
            papersSampledBadge.innerText = `${state.searchResults.length} Papers · ${Math.round(score)}% Agreement`;
        }

        // Calculate percentage segments dynamically
        const totalCount =
            (data.supportsCount || 0) + (data.neutralCount || 0) + (data.contradictsCount || 0);
        if (totalCount > 0) {
            const supportsPct = Math.round(((data.supportsCount || 0) / totalCount) * 100);
            const neutralPct = Math.round(((data.neutralCount || 0) / totalCount) * 100);
            const contradictsPct = 100 - supportsPct - neutralPct;

            if (barSupports) barSupports.style.width = `${supportsPct}%`;
            if (barNeutral) barNeutral.style.width = `${neutralPct}%`;
            if (barContradicts) barContradicts.style.width = `${contradictsPct}%`;

            if (statSupports) statSupports.innerText = `Supports (${supportsPct}%)`;
            if (statNeutral) statNeutral.innerText = `Mixed (${neutralPct}%)`;
            if (statContradicts) statContradicts.innerText = `Opposes (${contradictsPct}%)`;
        } else {
            if (barSupports) barSupports.style.width = '0%';
            if (barNeutral) barNeutral.style.width = '0%';
            if (barContradicts) barContradicts.style.width = '0%';
        }

        if (consensusProgressBox) consensusProgressBox.classList.remove('hidden');
        if (consensusSummaryText) {
            consensusSummaryText.innerText = data.summaryText || 'Synthesis complete.';
            consensusSummaryText.classList.remove('hidden');
        }

        if (data.paperStances) {
            state.searchResults.forEach((p) => {
                if (data.paperStances[p.id]) p.consensusStance = data.paperStances[p.id];
            });
            renderPaperCards();
        }
        emitWorkspaceStateChange(window, getWorkspaceSnapshot());
    }

    async function runConsensus(query) {
        try {
            const res = await fetch('/api/consensus', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify({ query, papers: state.searchResults }),
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.message || 'Consensus API failed');
            }
            const data = await res.json();
            applyConsensusData(data);
            trackConsensusGenerated();
        } catch (err) {
            console.error('Consensus error:', err);
            consensusSummaryText.innerText = `Could not classify consensus. ${err.message}`;
            consensusSummaryText.classList.remove('hidden');
        }
    }

    // ══════════════════════════════════════════════════════
    //  STUDY COMPARISON MATRIX
    // ══════════════════════════════════════════════════════
    function findMatchedPaperForMatrixRow(row) {
        const papers = state.searchResults || [];
        const rowDoi = normalizeDoiClient(row?.doi || '').toLowerCase();
        if (rowDoi) {
            const byDoi = papers.find((p) => normalizeDoiClient(p?.doi || '').toLowerCase() === rowDoi);
            if (byDoi) return byDoi;
        }
        const rowTitle = String(row?.title || '').toLowerCase().trim();
        if (!rowTitle) return null;
        return papers.find((p) => p?.title && p.title.toLowerCase().trim() === rowTitle) || null;
    }

    function renderMatrixReliabilityCell(cell, matchedPaper) {
        if (!cell) return;
        const relState = getRetractionState(
            matchedPaper,
            matchedPaper?._retractionEntry || matchedPaper?.retractionEntry || null,
        );
        cell.innerHTML = '';
        const badge = document.createElement('span');
        badge.className = relState.badgeClass;
        badge.dataset.retractionStatus = relState.status;
        badge.textContent = relState.label;
        cell.appendChild(badge);
    }

    function refreshMatrixRetractionStatuses() {
        if (!matrixBody || !Array.isArray(state.matrixData) || state.matrixData.length === 0) return;
        const rows = matrixBody.querySelectorAll('tr[data-matrix-index]');
        rows.forEach((tr) => {
            const idx = Number(tr.dataset.matrixIndex);
            const row = Number.isInteger(idx) ? state.matrixData[idx] : null;
            if (!row) return;
            const cell = tr.querySelector('.matrix-reliability-cell');
            const matchedPaper = findMatchedPaperForMatrixRow(row);
            renderMatrixReliabilityCell(cell, matchedPaper);
        });
    }

    function applyMatrixData(matrix) {
        state.matrixData = Array.isArray(matrix) ? matrix : [];

        const tabMatBadge = $('tab-badge-matrix');
        if (tabMatBadge) {
            tabMatBadge.innerText = `${state.matrixData.length}`;
        }

        if (!matrixBody) return;
        matrixBody.innerHTML = '';
        if (exportCsvBtn) exportCsvBtn.classList.remove('hidden');

        state.matrixData.forEach((row, rowIdx) => {
            const matchedPaper = findMatchedPaperForMatrixRow(row);
            const tr = document.createElement('tr');
            tr.dataset.matrixIndex = String(rowIdx);
            tr.className = 'border-b editorial-rule hover:bg-primary/[0.015] transition-colors';
            tr.innerHTML = `
                <td class="py-6 font-semibold text-accent text-sm max-w-xs"></td>
                <td class="py-6 text-secondary italic text-sm"></td>
                <td class="py-6 font-mono text-xs text-secondary max-w-xs"></td>
                <td class="py-6 font-mono text-xs text-secondary max-w-xs"></td>
                <td class="py-6 font-mono text-xs text-secondary max-w-xs"></td>
                <td class="py-6 font-mono text-xs matrix-reliability-cell"></td>
            `;
            const cells = tr.querySelectorAll('td');
            if (cells[0]) cells[0].textContent = row.title || 'N/A';
            if (cells[1]) cells[1].textContent = row.datasetSize || 'Unknown';
            if (cells[2]) cells[2].textContent = row.methodology || 'N/A';
            if (cells[3]) cells[3].textContent = row.outcomes || 'N/A';
            if (cells[4]) cells[4].textContent = row.limitations || 'N/A';
            renderMatrixReliabilityCell(cells[5], matchedPaper);
            matrixBody.appendChild(tr);
        });
        emitWorkspaceStateChange(window, getWorkspaceSnapshot());
    }

    /**
     * Executes study comparison extraction across search results, populating the comparison matrix.
     * Updates the matrix tab badge with total compared studies.
     * @returns {Promise<void>}
     */
    async function runComparison() {
        try {
            const res = await fetch('/api/compare', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify({ papers: state.searchResults }),
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.message || 'Comparison failed');
            }
            const data = await res.json();
            applyMatrixData(data.matrix || []);
            trackComparisonGenerated();
        } catch (err) {
            console.error('Matrix error:', err);
            matrixBody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-red-800 italic">Error extracting parameters: ${escapeHtml(err?.message || 'Comparison failed')}</td></tr>`;
        }
    }

    // ══════════════════════════════════════════════════════
    //  CITATION NETWORK GRAPH (Interactive Lineage & Kinetic Engine)
    // ══════════════════════════════════════════════════════
    async function runNetworkGraph(query) {
        try {
            if (state.citationVisualizer) {
                state.citationVisualizer.destroy();
                state.citationVisualizer = null;
            }

            let data = null;
            try {
                let res = await fetch('/api/network-graph', {
                    method: 'POST',
                    headers: getHeaders(),
                    body: JSON.stringify({ query, papers: state.searchResults }),
                });

                if (!res.ok) {
                    res = await fetch('/.netlify/functions/network-graph', {
                        method: 'POST',
                        headers: getHeaders(),
                        body: JSON.stringify({ query, papers: state.searchResults }),
                    }).catch(() => null);
                }

                if (res && res.ok) {
                    data = await res.json().catch(() => null);
                }
            } catch (fetchErr) {
                console.warn(
                    'Network graph API endpoint unavailable, falling back to client synthesis:',
                    fetchErr,
                );
            }

            // Client-side lineage synthesis fallback if API is unavailable or returns 0 nodes
            if (
                (!data || !data.nodes || data.nodes.length === 0) &&
                state.searchResults &&
                state.searchResults.length > 0
            ) {
                data = synthesizeClientNetworkData(state.searchResults);
            }

            networkContainer.innerHTML = '';

            if (!data || !data.nodes || data.nodes.length === 0) {
                networkContainer.innerHTML = `
                    <div class="absolute inset-0 flex items-center justify-center text-center p-8 font-mono text-[10px] uppercase tracking-widest text-secondary">
                        No citation connections found.
                    </div>
                `;
                return;
            }

            state.citationVisualizer = createCitationVisualizer(networkContainer, {
                onNodeClick: (node) => {
                    const paper = state.searchResults.find((p) => p.id === node.id);
                    if (paper) {
                        appendChat('System', `Focus Node selected: "${paper.title}"`);
                        loadCitationContext(paper);
                    }
                },
            });

            state.citationVisualizer.setData(data, state.searchResults);
            state.networkInstance = state.citationVisualizer.getNetwork();

            // Bind interactive legend filter buttons
            const legendBtns = document.querySelectorAll('.legend-filter-btn');
            legendBtns.forEach((btn) => {
                btn.onclick = () => {
                    const role = btn.getAttribute('data-role');
                    legendBtns.forEach((b) => {
                        if (b === btn) {
                            b.classList.toggle('active');
                        } else {
                            b.classList.remove('active');
                        }
                    });
                    if (state.citationVisualizer) {
                        state.citationVisualizer.filterByRole(role);
                    }
                };
            });
        } catch (err) {
            console.error('Network error:', err);
            networkContainer.innerHTML = `
                <div class="absolute inset-0 flex items-center justify-center text-center p-8 font-mono text-xs uppercase tracking-widest text-red-800 bg-background/90 z-10 pointer-events-none">
                    Error compiling networks.
                </div>
            `;
        }
    }

    // ResizeObserver for Vis-Network container (replaces fragile setTimeout resize hacks)
    if (networkContainer && typeof ResizeObserver !== 'undefined') {
        let networkResizeTimer = null;
        let lastNetWidth = 0;
        let lastNetHeight = 0;

        const networkResizeObserver = new ResizeObserver((entries) => {
            const entry = entries && entries[0];
            const rect = entry?.contentRect || networkContainer.getBoundingClientRect?.() || { width: 0, height: 0 };
            const width = Math.round(rect.width || 0);
            const height = Math.round(rect.height || 0);

            if (width <= 0 || height <= 0) return;
            const wasHidden = lastNetWidth === 0 || lastNetHeight === 0;
            if (width === lastNetWidth && height === lastNetHeight) return;
            lastNetWidth = width;
            lastNetHeight = height;

            if (!state.networkInstance) return;
            if (networkResizeTimer) clearTimeout(networkResizeTimer);
            networkResizeTimer = setTimeout(() => {
                networkResizeTimer = null;
                if (!state.networkInstance) return;
                state.networkInstance.setSize('100%', '100%');
                state.networkInstance.redraw?.();
                if (wasHidden) {
                    state.networkInstance.fit();
                }
            }, 90);
        });
        networkResizeObserver.observe(networkContainer);
    }

    // Dynamic theme update for citation graph
    window.addEventListener('themechange', () => {
        if (
            state.citationVisualizer &&
            state.currentQuery &&
            state.searchResults &&
            state.searchResults.length > 0
        ) {
            runNetworkGraph(state.currentQuery);
        }
    });

    // ══════════════════════════════════════════════════════
    //  CITATION CONTEXT (Scite-style intents)
    // ══════════════════════════════════════════════════════
    async function loadCitationContext(paper) {
        try {
            const res = await fetch('/api/citation-context', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify({ doi: paper.doi, title: paper.title }),
            });
            if (!res.ok) throw new Error();
            const data = await res.json();

            let html = `<strong>GENEALOGICAL CITATION INTENTS:</strong><br/>"${paper.title}"<br/><br/>`;

            html += `<strong>Supports (${data.supporting.length}):</strong><br/>`;
            (data.supporting || [])
                .slice(0, 2)
                .forEach((s) => (html += `— <em>"${s.context}"</em><br/>`));
            if (!data.supporting.length) html += '— None annotated.<br/>';

            html += `<br/><strong>Contradicts (${data.contradicting.length}):</strong><br/>`;
            (data.contradicting || [])
                .slice(0, 2)
                .forEach((s) => (html += `— <em>"${s.context}"</em><br/>`));
            if (!data.contradicting.length) html += '— None annotated.<br/>';

            html += `<br/><strong>Mentioning (${data.mentioning.length}):</strong><br/>`;
            if (data.mentioning.length) html += `— <em>"${data.mentioning[0].context}"</em>`;
            else html += '— None annotated.';

            appendChat('AI', html);
        } catch {
            appendChat(
                'AI',
                `<strong>${paper.title}</strong> (${paper.year || 'N/A'})<br/><br/>Abstract: ${paper.abstract || 'No abstract available.'}`,
            );
        }
    }

    // ══════════════════════════════════════════════════════
    //  EXPORT SUITE (Markdown, CSV, JSON, BibTeX)
    // ══════════════════════════════════════════════════════
    function downloadFile(filename, content, contentType = 'text/plain') {
        const blob = new Blob([content], { type: contentType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    // Toggle Dropdown Menus
    const dropdowns = [
        { btn: 'export-consensus-btn', menu: 'export-consensus-menu' },
        { btn: 'export-matrix-menu-btn', menu: 'export-matrix-menu' },
        { btn: 'export-graph-menu-btn', menu: 'export-graph-menu' },
    ];

    dropdowns.forEach(({ btn, menu }) => {
        const btnEl = $(btn);
        const menuEl = $(menu);
        if (btnEl && menuEl) {
            btnEl.addEventListener('click', (e) => {
                e.stopPropagation();
                dropdowns.forEach((d) => {
                    if (d.menu !== menu) {
                        const otherMenu = $(d.menu);
                        if (otherMenu) otherMenu.classList.add('hidden');
                    }
                });
                menuEl.classList.toggle('hidden');
            });
        }
    });

    // Close menus on click outside
    document.addEventListener('click', () => {
        dropdowns.forEach(({ menu }) => {
            const menuEl = $(menu);
            if (menuEl) menuEl.classList.add('hidden');
        });
    });

    // 1. Export Consensus Markdown (.md)
    const exportConsensusMdBtn = $('export-consensus-md');
    if (exportConsensusMdBtn) {
        exportConsensusMdBtn.addEventListener('click', () => {
            const query = state.currentQuery || 'Research Analysis';
            const consensus = state.consensusData || {};
            const score = consensus.consensusScore || 0;
            const summary = consensus.summaryText || 'No summary text generated.';

            const safeQuery = String(query).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            let md = `---\n`;
            md += `title: "AbstractiFy Scientific Consensus Summary"\n`;
            md += `query: "${safeQuery}"\n`;
            md += `date: "${new Date().toISOString().split('T')[0]}"\n`;
            md += `consensusScore: "${Math.round(score)}%"\n`;
            md += `sampledPapers: ${state.searchResults.length}\n`;
            md += `---\n\n`;
            md += `# 📊 Scientific Consensus Synthesis\n\n`;
            md += `> **Assertion Query**: ${query}\n\n`;
            md += `## Executive Summary\n\n${summary}\n\n`;
            md += `## Paper Stances & Evidence\n\n`;
            md += `| Paper Title | Year | Venue | Stance | Citations |\n`;
            md += `|---|---|---|---|---|\n`;

            state.searchResults.forEach((p) => {
                const stance = p.consensusStance || 'Neutral';
                md += `| ${(p.title || 'N/A').replace(/\|/g, '-')} | ${p.year || 'N/A'} | ${p.venue || 'Journal'} | **${stance}** | ${p.citationCount || 0} |\n`;
            });

            downloadFile(
                `AbstractiFy_Consensus_${query.replace(/[^a-zA-Z0-9]/g, '_')}.md`,
                md,
                'text/markdown',
            );
        });
    }

    // 2. Export Consensus JSON (.json)
    const exportConsensusJsonBtn = $('export-consensus-json');
    if (exportConsensusJsonBtn) {
        exportConsensusJsonBtn.addEventListener('click', () => {
            const data = {
                generator: 'AbstractiFy Academic Portal',
                timestamp: new Date().toISOString(),
                query: state.currentQuery,
                consensus: state.consensusData,
                papers: state.searchResults,
            };
            downloadFile(
                `AbstractiFy_Consensus_${(state.currentQuery || 'analysis').replace(/[^a-zA-Z0-9]/g, '_')}.json`,
                JSON.stringify(data, null, 2),
                'application/json',
            );
        });
    }

    // 3. Export Comparison Matrix CSV (.csv)
    if (exportCsvBtn) {
        exportCsvBtn.addEventListener('click', () => {
            const table = document.querySelector('table');
            if (!table) return;
            const rows = [];
            for (let i = 0; i < table.rows.length; i++) {
                const cells = [];
                for (let j = 0; j < table.rows[i].cells.length; j++) {
                    cells.push('"' + table.rows[i].cells[j].innerText.replace(/"/g, '""') + '"');
                }
                rows.push(cells.join(','));
            }
            downloadFile('AbstractiFy_Comparison_Matrix.csv', rows.join('\n'), 'text/csv');
        });
    }

    // 4. Export Comparison Matrix Markdown Table (.md)
    const exportMatrixMdBtn = $('export-matrix-md-btn');
    if (exportMatrixMdBtn) {
        exportMatrixMdBtn.addEventListener('click', () => {
            let md = `# 🧮 Study Comparison Matrix\n\n`;
            md += `> Query: ${state.currentQuery || 'Literature Analysis'}\n\n`;
            md += `| Publication | Dataset Size | Methodology | Outcomes | Limitations |\n`;
            md += `|---|---|---|---|---|\n`;

            if (state.matrixData && state.matrixData.length > 0) {
                state.matrixData.forEach((row) => {
                    md += `| **${(row.title || 'N/A').replace(/\|/g, '-')}** | ${row.datasetSize || 'N/A'} | ${row.methodology || 'N/A'} | ${row.outcomes || 'N/A'} | ${row.limitations || 'N/A'} |\n`;
                });
            } else {
                md += `| No data available | N/A | N/A | N/A | N/A |\n`;
            }

            downloadFile('AbstractiFy_Comparison_Matrix.md', md, 'text/markdown');
        });
    }

    // 5. Export Citation Network JSON (Obsidian Graph format) (.json)
    const exportGraphJsonBtn = $('export-graph-json-btn');
    if (exportGraphJsonBtn) {
        exportGraphJsonBtn.addEventListener('click', () => {
            const nodes = state.searchResults.map((p) => ({
                id: p.id,
                label: p.title,
                year: p.year,
                citationCount: p.citationCount,
                authors: (p.authors || []).map((a) => a.name),
                doi: p.doi || null,
                url: p.url || null,
            }));

            const graphData = {
                generator: 'AbstractiFy Obsidian Graph Exporter',
                query: state.currentQuery,
                exportedAt: new Date().toISOString(),
                nodesCount: nodes.length,
                nodes: nodes,
            };

            downloadFile(
                `AbstractiFy_Citation_Graph_${(state.currentQuery || 'network').replace(/[^a-zA-Z0-9]/g, '_')}.json`,
                JSON.stringify(graphData, null, 2),
                'application/json',
            );
        });
    }

    // 6. Export BibTeX References (.bib)
    const exportGraphBibtexBtn = $('export-graph-bibtex-btn');
    if (exportGraphBibtexBtn) {
        exportGraphBibtexBtn.addEventListener('click', () => {
            if (state.searchResults.length === 0) {
                alert('No search results available to export to BibTeX.');
                return;
            }

            let bib = `% AbstractiFy Generated BibTeX Bibliography\n`;
            bib += `% Query: ${state.currentQuery || 'Academic Search'}\n\n`;

            state.searchResults.forEach((p, idx) => {
                const firstAuthor =
                    p.authors && p.authors[0]
                        ? p.authors[0].name.split(' ').pop().toLowerCase()
                        : 'author';
                const year = p.year || '2026';
                const citationKey = `${firstAuthor}${year}paper${idx + 1}`;
                const authorList = (p.authors || []).map((a) => a.name).join(' and ');

                bib += `@article{${citationKey},\n`;
                bib += `  author = {${authorList || 'Unknown Author'}},\n`;
                bib += `  title = {{${p.title}}},\n`;
                bib += `  year = {${year}},\n`;
                if (p.venue) bib += `  journal = {${p.venue}},\n`;
                if (p.doi) bib += `  doi = {${p.doi}},\n`;
                if (p.url) bib += `  url = {${p.url}},\n`;
                bib += `}\n\n`;
            });

            downloadFile(
                `AbstractiFy_References_${(state.currentQuery || 'bib').replace(/[^a-zA-Z0-9]/g, '_')}.bib`,
                bib,
                'text/plain',
            );
        });
    }

    // 7. Export RIS References (.ris) for Zotero / Mendeley
    function formatRIS(papers) {
        const risField = (tag, value) => {
            if (value === undefined || value === null || value === '') return '';
            const oneLine = String(value)
                .replace(/\s*\r?\n\s*/g, ' ')
                .trim();
            return oneLine ? `${tag}  - ${oneLine}\r\n` : '';
        };

        const risAuthorName = (author) => {
            const rawName =
                typeof author === 'string'
                    ? author
                    : author && typeof author === 'object' && author.name
                      ? author.name
                      : '';
            const clean = rawName.replace(/\s+/g, ' ').trim();
            if (!clean || clean.includes(',')) return clean;
            const parts = clean.split(' ');
            if (parts.length < 2) return clean;
            return `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(' ')}`;
        };

        return (papers || [])
            .map((p) => {
                let entry = 'TY  - JOUR\r\n';
                entry += risField('TI', p.title);
                (p.authors || []).forEach((a) => {
                    entry += risField('AU', risAuthorName(a));
                });
                entry += risField('PY', p.year);
                entry += risField('JO', p.venue);
                entry += risField('DO', p.doi);
                entry += risField('UR', p.url);
                entry += risField('AB', p.abstract);
                entry += 'ER  - \r\n';
                return entry;
            })
            .join('\r\n');
    }

    const exportGraphRisBtn = $('export-graph-ris-btn');
    if (exportGraphRisBtn) {
        exportGraphRisBtn.addEventListener('click', () => {
            if (state.searchResults.length === 0) {
                alert('No search results available to export to RIS.');
                return;
            }

            const stamp = new Date().toISOString().replace(/[:.]/g, '-');
            downloadFile(
                `abstractify_references_${stamp}.ris`,
                formatRIS(state.searchResults),
                'application/x-research-info-systems',
            );
        });
    }

    // ══════════════════════════════════════════════════════
    //  BIBLIOGRAPHY GENERATOR MODAL (Issue #04)
    // ══════════════════════════════════════════════════════
    const bibModal = $('bibliography-modal');
    const exportBibBtn = $('export-bib-btn');
    const explorerExportBibBtn = $('explorer-export-bib-btn');
    const bibCloseBtn = $('bib-close-btn');
    const bibStyleSelect = $('bib-style-select');
    const bibPreviewText = $('bib-preview-text');
    const bibCountBadge = $('bib-count-badge');
    const bibCopyBtn = $('bib-copy-btn');
    const bibDownloadBtn = $('bib-download-btn');
    const bibDownloadLabel = $('bib-download-label');
    const bibToast = $('bib-toast');

    function getSelectedOrAllPapers() {
        if (state.selectedPaperIds.size > 0) {
            return (state.searchResults || []).filter((p, idx) =>
                state.selectedPaperIds.has(getPaperKey(p, idx)),
            );
        }
        return state.searchResults || [];
    }

    function updateBibliographyModal() {
        if (!bibModal) return;
        const selectedPapers = getSelectedOrAllPapers();
        const style = bibStyleSelect ? bibStyleSelect.value : 'apa';

        if (selectedPapers.length === 0) {
            if (bibPreviewText)
                bibPreviewText.value =
                    'No publications currently available to format. Enter a search query to load papers.';
            if (bibCountBadge) bibCountBadge.innerText = '0 Papers Available';
            return;
        }

        const checkedCount = state.selectedPaperIds.size;
        if (bibCountBadge) {
            bibCountBadge.innerText =
                checkedCount > 0
                    ? `${checkedCount} of ${state.searchResults.length} Selected`
                    : `All Papers (${state.searchResults.length})`;
        }

        const formatted = exportBibliography(selectedPapers, style);
        if (bibPreviewText) bibPreviewText.value = formatted;

        if (bibDownloadLabel) {
            if (style === 'bibtex') bibDownloadLabel.innerText = 'Download (.bib)';
            else if (style === 'ris') bibDownloadLabel.innerText = 'Download (.ris)';
            else bibDownloadLabel.innerText = 'Download (.txt)';
        }
    }

    function openBibModal() {
        if (!bibModal) return;
        updateBibliographyModal();
        openModal(bibModal, bibStyleSelect);
    }

    if (exportBibBtn) exportBibBtn.addEventListener('click', openBibModal);
    if (explorerExportBibBtn) explorerExportBibBtn.addEventListener('click', openBibModal);
    if (bibCloseBtn) bibCloseBtn.addEventListener('click', () => closeModal(bibModal));
    if (bibStyleSelect) bibStyleSelect.addEventListener('change', updateBibliographyModal);

    // Update bibliography modal if open when checkbox changes
    document.addEventListener('change', (e) => {
        if (e.target && e.target.classList.contains('paper-select-checkbox')) {
            if (bibModal && !bibModal.classList.contains('hidden')) {
                updateBibliographyModal();
            }
        }
    });

    if (bibCopyBtn) {
        bibCopyBtn.addEventListener('click', async () => {
            const selectedPapers = getSelectedOrAllPapers();
            if (selectedPapers.length === 0 || !bibPreviewText || !bibPreviewText.value.trim()) {
                return;
            }
            try {
                await navigator.clipboard.writeText(bibPreviewText.value);
                if (bibToast) {
                    bibToast.innerHTML =
                        '<span class="material-symbols-outlined text-sm">check_circle</span><span>Citations copied to clipboard!</span>';
                    bibToast.classList.remove('opacity-0');
                    bibToast.classList.add('opacity-100');
                    setTimeout(() => {
                        bibToast.classList.remove('opacity-100');
                        bibToast.classList.add('opacity-0');
                    }, 2500);
                }
            } catch (err) {
                console.error('Failed to copy bibliography to clipboard:', err);
                bibPreviewText.focus();
                bibPreviewText.select();
                if (bibToast) {
                    bibToast.innerHTML =
                        '<span class="material-symbols-outlined text-sm">content_copy</span><span>Press Ctrl+C (Cmd+C) to copy</span>';
                    bibToast.classList.remove('opacity-0');
                    bibToast.classList.add('opacity-100');
                    setTimeout(() => {
                        bibToast.classList.remove('opacity-100');
                        bibToast.classList.add('opacity-0');
                    }, 4000);
                }
            }
        });
    }

    if (bibDownloadBtn) {
        bibDownloadBtn.addEventListener('click', () => {
            const selectedPapers = getSelectedOrAllPapers();
            if (selectedPapers.length === 0) {
                alert('No search results available to export.');
                return;
            }
            const style = bibStyleSelect ? bibStyleSelect.value : 'apa';
            const content = exportBibliography(selectedPapers, style);
            trackExportTriggered(style);
            const safeQuery = (state.currentQuery || 'references').replace(/[^a-zA-Z0-9]/g, '_');

            let ext = 'txt';
            let mime = 'text/plain';
            if (style === 'bibtex') {
                ext = 'bib';
                mime = 'application/x-bibtex';
            } else if (style === 'ris') {
                ext = 'ris';
                mime = 'application/x-research-info-systems';
            }

            downloadFile(`AbstractiFy_${safeQuery}_${style}.${ext}`, content, mime);
        });
    }

    // ══════════════════════════════════════════════════════
    //  PANEL SCREENSHOT EXPORT (Issue #03)
    // ══════════════════════════════════════════════════════
    const screenshotToast = $('screenshot-toast');
    let screenshotToastTimer = null;
    let screenshotToastHideTimer = null;

    function showScreenshotToast(message = '✨ Screenshot exported as PNG!') {
        if (!screenshotToast) return;
        const msgEl = $('screenshot-toast-msg');
        if (msgEl) msgEl.textContent = message;
        if (screenshotToastTimer) clearTimeout(screenshotToastTimer);
        if (screenshotToastHideTimer) {
            clearTimeout(screenshotToastHideTimer);
            screenshotToastHideTimer = null;
        }
        screenshotToast.classList.remove('hidden', 'opacity-0', 'pointer-events-none');
        screenshotToast.classList.add('opacity-100');
        screenshotToastTimer = setTimeout(() => {
            screenshotToast.classList.remove('opacity-100');
            screenshotToast.classList.add('opacity-0', 'pointer-events-none');
            screenshotToastHideTimer = setTimeout(() => {
                screenshotToast.classList.add('hidden');
            }, 300);
        }, 3200);
    }

    document.addEventListener('click', async (e) => {
        const btn = e.target.closest('.btn-export-screenshot');
        if (!btn) return;
        e.stopPropagation();

        // Close any open export dropdown menus
        dropdowns.forEach(({ menu }) => {
            const menuEl = $(menu);
            if (menuEl) menuEl.classList.add('hidden');
        });

        const targetId = btn.getAttribute('data-target');
        const filename = btn.getAttribute('data-filename') || 'AbstractiFy_Panel';
        if (!targetId) return;

        const targetEl = $(targetId);
        if (!targetEl) {
            alert(`Target panel "${targetId}" could not be located.`);
            return;
        }

        const origContent = btn.innerHTML;
        btn.disabled = true;
        btn.classList.add('opacity-75');

        try {
            await exportPanelAsImage(targetEl, filename, {
                onComplete: () => {
                    showScreenshotToast(`✨ ${filename.replace(/_/g, ' ')} exported as PNG!`);
                },
                onError: (err) => {
                    console.error('Screenshot export error:', err);
                    alert(
                        'Failed to generate panel screenshot. Ensure all external assets are loaded.',
                    );
                },
            });
        } finally {
            btn.disabled = false;
            btn.classList.remove('opacity-75');
            btn.innerHTML = origContent;
        }
    });

    // ══════════════════════════════════════════════════════
    //  SAVED RESEARCH SESSIONS (Issue #18)
    // ══════════════════════════════════════════════════════
    const sessionsBtn = $('sessions-btn');
    const saveSessionBtn = $('save-session-btn');
    const sessionsModal = $('sessions-modal');
    const sessionsCloseBtn = $('sessions-close-btn');
    const sessionTitleInput = $('session-title-input');
    const sessionTagsInput = $('session-tags-input');
    const btnSaveCurrentSession = $('btn-save-current-session');
    const btnCloudSyncSession = $('btn-cloud-sync-session');
    const cloudSyncStatusBadge = $('cloud-sync-status-badge');
    const saveSessionStatus = $('save-session-status');
    const sessionsList = $('sessions-list');
    const clearAllSessionsBtn = $('clear-all-sessions-btn');
    const sessionsCountBadge = $('sessions-count-badge');
    const modalSessionsCount = $('modal-sessions-count');
    const sessionToast = $('session-toast');
    let sessionToastTimer = null;
    let sessionToastHideTimer = null;

    function showSessionToast(message = '✨ Session saved successfully!') {
        if (!sessionToast) return;
        const msgEl = $('session-toast-msg');
        if (msgEl) msgEl.textContent = message;
        if (sessionToastTimer) clearTimeout(sessionToastTimer);
        if (sessionToastHideTimer) {
            clearTimeout(sessionToastHideTimer);
            sessionToastHideTimer = null;
        }
        sessionToast.classList.remove('hidden', 'opacity-0', 'pointer-events-none');
        sessionToast.classList.add('opacity-100');
        sessionToastTimer = setTimeout(() => {
            sessionToast.classList.remove('opacity-100');
            sessionToast.classList.add('opacity-0', 'pointer-events-none');
            sessionToastHideTimer = setTimeout(() => {
                sessionToast.classList.add('hidden');
            }, 300);
        }, 3200);
    }

    function updateSessionsCountBadge() {
        const count = getSavedSessions().length;
        if (sessionsCountBadge) sessionsCountBadge.textContent = String(count);
        if (modalSessionsCount) modalSessionsCount.textContent = `${count} / 10 Stored`;
    }

    function updateCloudSyncBadge(synced) {
        if (!cloudSyncStatusBadge) return;
        cloudSyncStatusBadge.classList.remove('hidden');
        if (synced === true) {
            cloudSyncStatusBadge.textContent = 'Cloud Synced';
            cloudSyncStatusBadge.className =
                'tab-badge text-xs font-mono bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30';
        } else {
            cloudSyncStatusBadge.textContent = 'Local Only';
            cloudSyncStatusBadge.className =
                'tab-badge text-xs font-mono bg-surface-muted text-secondary border border-outline';
        }
    }

    async function copyShareUrlForSession(shareParam) {
        if (!shareParam) return false;
        const shareUrl = `${window.location.origin}${window.location.pathname}${shareParam}`;
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(shareUrl);
                return true;
            }
        } catch {
            // Clipboard unavailable in non-secure context or test harness
        }
        return false;
    }

    async function handleCloudSyncSession(sessionInput) {
        const localSaved = saveSession(sessionInput);
        if (!localSaved.success || !localSaved.session) {
            showSessionToast(localSaved.error || 'Failed to save session locally.');
            return null;
        }

        state.activeSessionId = localSaved.session.id || state.activeSessionId;
        updateSessionsCountBadge();

        const syncResult = await saveCloudSnapshot(localSaved.session, {
            headers: getHeaders(),
        });

        if (syncResult.synced === true) {
            saveSession(syncResult.session);
            updateCloudSyncBadge(true);
            renderSessionsList();
            const copied = await copyShareUrlForSession(syncResult.shareParam);
            showSessionToast(
                copied
                    ? '☁️ Cloud Synced — shareable link copied!'
                    : `☁️ Cloud Synced (${syncResult.shareParam})`,
            );
        } else {
            saveSession({ ...localSaved.session, cloudSynced: false });
            updateCloudSyncBadge(false);
            renderSessionsList();
            showSessionToast(syncResult.warning || 'Local Only — cloud persistence unavailable.');
        }

        return syncResult;
    }

    function renderSessionsList() {
        if (!sessionsList) return;
        sessionsList.innerHTML = '';

        const sessions = getSavedSessions();
        if (sessions.length === 0) {
            sessionsList.innerHTML = `
                <div class="py-8 text-center text-secondary italic font-mono text-xs bg-surface border border-outline rounded-lg p-6">
                    No saved research sessions yet. Run a search and click "Save Session" to preserve your inquiry.
                </div>
            `;
            return;
        }

        sessions.forEach((session) => {
            const card = document.createElement('div');
            card.className =
                'session-card flex flex-col sm:flex-row sm:items-center justify-between gap-3';

            const leftCol = document.createElement('div');
            leftCol.className = 'space-y-1.5 flex-1 min-w-0';

            const headerRow = document.createElement('div');
            headerRow.className = 'flex items-center gap-2 flex-wrap';

            const titleEl = document.createElement('h5');
            titleEl.className = 'serif-heading text-sm font-bold text-on-surface truncate';
            titleEl.textContent = session.title || 'Untitled Session';
            headerRow.appendChild(titleEl);

            const dateEl = document.createElement('span');
            dateEl.className = 'font-mono text-xs text-secondary';
            dateEl.textContent = `• ${formatSessionDate(session.date)}`;
            headerRow.appendChild(dateEl);

            leftCol.appendChild(headerRow);

            if (session.query && session.query !== session.title) {
                const queryEl = document.createElement('p');
                queryEl.className = 'font-mono text-xs text-secondary truncate';
                queryEl.textContent = `Inquiry: "${session.query}"`;
                leftCol.appendChild(queryEl);
            }

            // Metrics & Tags
            const metaRow = document.createElement('div');
            metaRow.className = 'flex items-center gap-2 flex-wrap pt-0.5';

            const papersBadge = document.createElement('span');
            papersBadge.className = 'tab-badge text-xs font-mono';
            papersBadge.textContent = `${session.paperCount || 0} Papers`;
            metaRow.appendChild(papersBadge);

            if (session.consensusScore !== null && session.consensusScore !== undefined) {
                const scoreBadge = document.createElement('span');
                scoreBadge.className = 'tab-badge text-xs font-mono text-accent font-semibold';
                scoreBadge.textContent = `${Math.round(session.consensusScore)}% Consensus`;
                metaRow.appendChild(scoreBadge);
            }

            const syncBadge = document.createElement('span');
            syncBadge.className = session.cloudSynced
                ? 'tab-badge text-xs font-mono bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                : 'tab-badge text-xs font-mono';
            syncBadge.textContent = session.cloudSynced ? 'Cloud Synced' : 'Local Only';
            metaRow.appendChild(syncBadge);

            (session.tags || []).forEach((tag) => {
                const tagEl = document.createElement('span');
                tagEl.className = 'session-tag-chip';
                tagEl.textContent = tag;
                metaRow.appendChild(tagEl);
            });

            leftCol.appendChild(metaRow);
            card.appendChild(leftCol);

            // Action Buttons
            const actionsCol = document.createElement('div');
            actionsCol.className = 'flex items-center gap-2 self-end sm:self-center flex-wrap';

            const shareBtn = document.createElement('button');
            shareBtn.className =
                'btn-share-session secondary-btn text-xs py-1.5 px-3 flex items-center gap-1 cursor-pointer';
            shareBtn.setAttribute('data-id', session.id);
            shareBtn.title = 'Save snapshot to cloud and copy shareable link';
            shareBtn.innerHTML = `<span class="material-symbols-outlined text-sm">cloud_upload</span><span>Share</span>`;
            actionsCol.appendChild(shareBtn);

            const restoreBtn = document.createElement('button');
            restoreBtn.className =
                'btn-restore-session secondary-btn text-xs py-1.5 px-3 flex items-center gap-1 cursor-pointer';
            restoreBtn.setAttribute('data-id', session.id);
            restoreBtn.title = 'Restore research session to workspace';
            restoreBtn.innerHTML = `<span class="material-symbols-outlined text-sm">history</span><span>Restore</span>`;
            actionsCol.appendChild(restoreBtn);

            const deleteBtn = document.createElement('button');
            deleteBtn.className =
                'btn-delete-session text-secondary hover:text-red-700 p-1.5 rounded transition-colors cursor-pointer flex items-center text-xs';
            deleteBtn.setAttribute('data-id', session.id);
            deleteBtn.title = 'Delete saved session';
            deleteBtn.innerHTML = `<span class="material-symbols-outlined text-base">delete</span>`;
            actionsCol.appendChild(deleteBtn);

            card.appendChild(actionsCol);
            sessionsList.appendChild(card);
        });
    }

    function restoreSessionObject(session, toastMessage) {
        if (!session) return;

        // 1. Populate state
        state.currentQuery = session.query || session.title || '';
        state.activeSessionId = session.id || null;
        state.extensions =
            session.extensions && typeof session.extensions === 'object' && !Array.isArray(session.extensions)
                ? { ...session.extensions }
                : {};
        state.searchResults = Array.isArray(session.searchResults) ? session.searchResults : [];
        state.consensusData = session.consensusData || null;
        state.matrixData = Array.isArray(session.matrixData) ? session.matrixData : [];
        state.selectedPaperIds = new Set();
        state.selectedPaperId = null;

        // 2. Synchronize UI inputs and headers
        if (searchInput) searchInput.value = state.currentQuery;
        if (workspaceTitle) workspaceTitle.innerText = session.title || state.currentQuery;
        if (welcomeMessage) welcomeMessage.classList.add('hidden');

        // 3. Re-render views
        renderPaperCards();

        if (session.consensusData) {
            applyConsensusData(session.consensusData);
        } else if (papersSampledBadge) {
            papersSampledBadge.innerText = `${state.searchResults.length} Papers Sampled`;
        }

        if (state.matrixData.length > 0) {
            applyMatrixData(state.matrixData);
        }

        if (state.searchResults.length > 0) {
            runRetractionBatchCheck(state.searchResults);
            runNetworkGraph(state.currentQuery);
        }

        switchToWorkspace();
        switchWorkspaceTab('tab-consensus');
        if (sessionsModal) closeModal(sessionsModal);
        emitWorkspaceStateChange(window, getWorkspaceSnapshot());
        showSessionToast(toastMessage || `✨ Restored session: "${session.title || state.currentQuery}"`);
    }

    function restoreSavedSession(sessionId) {
        const sessions = getSavedSessions();
        const session = sessions.find((s) => s.id === sessionId);
        if (!session) {
            alert('Selected research session could not be located.');
            return;
        }
        restoreSessionObject(session);
    }

    async function hydrateAndRestoreSession(sessionId) {
        if (!sessionId) return null;
        const hydrated = await hydrateSessionFromCloudOrLocal(sessionId, {
            headers: getHeaders(),
        });
        if (!hydrated || !hydrated.session) {
            showSessionToast('Shared session could not be found.');
            return null;
        }
        updateSessionsCountBadge();
        restoreSessionObject(
            hydrated.session,
            hydrated.source === 'cloud'
                ? `☁️ Loaded shared cloud session: "${hydrated.session.title}"`
                : `✨ Loaded local session: "${hydrated.session.title}"`,
        );
        return hydrated;
    }

    if (sessionsBtn && sessionsModal) {
        sessionsBtn.addEventListener('click', () => {
            if (sessionTitleInput && !sessionTitleInput.value) {
                sessionTitleInput.value = state.currentQuery || '';
            }
            renderSessionsList();
            openModal(sessionsModal, sessionTitleInput);
        });
    }

    if (saveSessionBtn && sessionsModal) {
        saveSessionBtn.addEventListener('click', () => {
            if (sessionTitleInput) {
                sessionTitleInput.value = state.currentQuery || '';
            }
            renderSessionsList();
            openModal(sessionsModal, sessionTitleInput);
        });
    }

    if (sessionsCloseBtn && sessionsModal) {
        sessionsCloseBtn.addEventListener('click', () => closeModal(sessionsModal));
    }

    if (btnSaveCurrentSession) {
        btnSaveCurrentSession.addEventListener('click', () => {
            if (state.searchResults.length === 0 && !state.currentQuery) {
                alert('Please execute a search inquiry before saving a research session.');
                return;
            }

            const title =
                (sessionTitleInput ? sessionTitleInput.value.trim() : '') ||
                state.currentQuery ||
                'Research Inquiry';
            const tags = sessionTagsInput ? sessionTagsInput.value : '';

            const res = saveSession({
                title,
                query: state.currentQuery,
                tags,
                searchResults: state.searchResults,
                consensusData: state.consensusData,
                matrixData: state.matrixData,
            });

            if (res.success) {
                state.activeSessionId = res.session?.id || state.activeSessionId;
                if (sessionTitleInput) sessionTitleInput.value = '';
                if (sessionTagsInput) sessionTagsInput.value = '';
                if (saveSessionStatus) {
                    saveSessionStatus.textContent = 'Saved!';
                    setTimeout(() => {
                        if (saveSessionStatus) saveSessionStatus.textContent = '';
                    }, 2500);
                }
                updateCloudSyncBadge(false);
                updateSessionsCountBadge();
                renderSessionsList();
                showSessionToast(`✨ Session "${title}" saved!`);
            } else {
                alert(res.error || 'Failed to save session.');
            }
        });
    }

    if (btnCloudSyncSession) {
        btnCloudSyncSession.addEventListener('click', async () => {
            const title =
                (sessionTitleInput ? sessionTitleInput.value.trim() : '') ||
                state.currentQuery ||
                'Research Inquiry';
            if (state.searchResults.length === 0 && !state.currentQuery && !title) {
                showSessionToast('Run a search or enter a session title before cloud syncing.');
                return;
            }
            const tags = sessionTagsInput ? sessionTagsInput.value : '';
            await handleCloudSyncSession({
                title,
                query: state.currentQuery || title,
                tags,
                searchResults: state.searchResults,
                consensusData: state.consensusData,
                matrixData: state.matrixData,
            });
        });
    }

    if (clearAllSessionsBtn) {
        clearAllSessionsBtn.addEventListener('click', () => {
            const count = getSavedSessions().length;
            if (count === 0) return;
            if (confirm(`Are you sure you want to delete all ${count} saved research sessions?`)) {
                clearAllSessions();
                updateSessionsCountBadge();
                renderSessionsList();
                showSessionToast('All saved sessions cleared.');
            }
        });
    }

    if (sessionsList) {
        sessionsList.addEventListener('click', async (e) => {
            const shareBtn = e.target.closest('.btn-share-session');
            if (shareBtn) {
                const id = shareBtn.getAttribute('data-id');
                const target = getSavedSessions().find((s) => s.id === id);
                if (target) {
                    await handleCloudSyncSession(target);
                }
                return;
            }

            const restoreBtn = e.target.closest('.btn-restore-session');
            if (restoreBtn) {
                const id = restoreBtn.getAttribute('data-id');
                if (id) restoreSavedSession(id);
                return;
            }

            const deleteBtn = e.target.closest('.btn-delete-session');
            if (deleteBtn) {
                const id = deleteBtn.getAttribute('data-id');
                if (id) {
                    deleteSession(id);
                    updateSessionsCountBadge();
                    renderSessionsList();
                    showSessionToast('Session deleted.');
                }
            }
        });
    }

    // Initialize Sessions badge & Phase 4 Workspace Intake Bus (?session=, ?q=, ?doi=, CustomEvents)
    updateSessionsCountBadge();

    function getWorkspaceSnapshot() {
        return {
            query: state.currentQuery || '',
            paperCount: Array.isArray(state.searchResults) ? state.searchResults.length : 0,
            papers: (state.searchResults || []).map((p) => ({
                id: p?.id ?? null,
                title: p?.title || '',
                authors: Array.isArray(p?.authors) ? [...p.authors] : [],
                year: p?.year ?? null,
                doi: p?.doi || null,
                citations: p?.citations || p?.citationCount || 0,
                consensusStance: p?.consensusStance || null,
                retractionStatus: p?.retractionStatus || null,
            })),
            hasConsensus: Boolean(state.consensusData),
            consensus: state.consensusData ? { ...state.consensusData } : null,
            matrix: Array.isArray(state.matrixData) ? [...state.matrixData] : [],
            activeTab: state.activeTab || 'tab-consensus',
            sessionId: state.activeSessionId || null,
            extensions: state.extensions ? { ...state.extensions } : {},
        };
    }

    async function enrichImportedDoiPaper(paper) {
        if (!paper?.doi || typeof fetch !== 'function') return false;
        try {
            const res = await fetch(
                `https://api.crossref.org/works/${encodeURIComponent(paper.doi)}`,
                {
                    headers: { Accept: 'application/json' },
                },
            );
            if (!res || !res.ok) return false;
            const payload = await res.json().catch(() => null);
            const msg = payload?.message;
            if (!msg || typeof msg !== 'object') return false;

            if (Array.isArray(msg.title) && msg.title[0]) {
                paper.title = String(msg.title[0]).trim();
            }
            if (Array.isArray(msg.author) && msg.author.length > 0) {
                paper.authors = msg.author
                    .map((a) => [a?.given, a?.family].filter(Boolean).join(' ') || a?.name || '')
                    .filter(Boolean);
            }
            const issuedYear =
                msg.issued?.['date-parts']?.[0]?.[0] ||
                msg['published-print']?.['date-parts']?.[0]?.[0] ||
                msg['published-online']?.['date-parts']?.[0]?.[0];
            if (issuedYear) paper.year = issuedYear;

            if (typeof msg.abstract === 'string' && msg.abstract.trim()) {
                paper.abstract = msg.abstract.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            }
            if (Array.isArray(msg['container-title']) && msg['container-title'][0]) {
                paper.venue = String(msg['container-title'][0]).trim();
            }
            if (typeof msg['is-referenced-by-count'] === 'number') {
                paper.citations = msg['is-referenced-by-count'];
            }
            return true;
        } catch {
            return false;
        }
    }

    async function importDoisToWorkspace(rawDois) {
        const normalizedDois = normalizeDoiList(rawDois);
        if (normalizedDois.length === 0) return;

        switchToWorkspace();
        switchWorkspaceTab('tab-literature');
        if (welcomeMessage) welcomeMessage.classList.add('hidden');
        if (loader) loader.classList.add('hidden');

        const existingByDoi = new Set(
            (state.searchResults || [])
                .map((p) => normalizeDoiClient(p?.doi || '').toLowerCase())
                .filter(Boolean),
        );

        const newlyAdded = [];
        for (const doi of normalizedDois) {
            const lower = doi.toLowerCase();
            if (existingByDoi.has(lower)) continue;
            existingByDoi.add(lower);

            const stub = {
                id: `doi:${lower}`,
                title: `DOI: ${doi}`,
                authors: [],
                year: null,
                abstract: `Imported via DOI (${doi}).`,
                doi,
                url: `https://doi.org/${encodeURIComponent(doi)}`,
                citations: 0,
                source: 'doi-intake',
            };
            state.searchResults.push(stub);
            newlyAdded.push(stub);
        }

        if (!state.currentQuery) {
            state.currentQuery =
                normalizedDois.length === 1
                    ? `DOI: ${normalizedDois[0]}`
                    : `Imported DOIs (${normalizedDois.length})`;
        }
        if (workspaceTitle) {
            workspaceTitle.innerText = state.currentQuery;
        }
        if (searchInput && !searchInput.value.trim()) {
            searchInput.value = state.currentQuery;
        }
        if (papersSampledBadge) {
            papersSampledBadge.innerText = `${state.searchResults.length} Papers Sampled`;
        }

        renderPaperCards();
        emitWorkspaceStateChange(window, getWorkspaceSnapshot());

        runRetractionBatchCheck(state.searchResults);

        if (newlyAdded.length > 0 && typeof fetch === 'function') {
            const enriched = await Promise.all(newlyAdded.map((p) => enrichImportedDoiPaper(p)));
            if (enriched.some(Boolean)) {
                renderPaperCards();
                emitWorkspaceStateChange(window, getWorkspaceSnapshot());
            }
        }
    }

    initWorkspaceBus({
        target: window,
        searchString: window.location?.search || '',
        getSnapshot: getWorkspaceSnapshot,
        handlers: {
            onLoadSession: (sessionOrId) => {
                if (typeof sessionOrId === 'string') {
                    hydrateAndRestoreSession(sessionOrId);
                } else if (sessionOrId && typeof sessionOrId === 'object') {
                    restoreSessionObject(sessionOrId);
                }
            },
            onSearch: (query, detail) => {
                if (searchInput) searchInput.value = query;
                if (!detail || detail.autoSwitch !== false) {
                    switchToWorkspace();
                }
                triggerWorkspaceSearch(query);
            },
            onImportDoi: (dois) => {
                importDoisToWorkspace(dois);
            },
        },
    });

    // ══════════════════════════════════════════════════════
    //  PDF UPLOAD & INGESTION
    // ══════════════════════════════════════════════════════
    if (uploadPdfBtn) {
        uploadPdfBtn.addEventListener('click', () => pdfFileInput.click());
    }

    const pdfCopilot = new PDFVisualCopilot({
        canvas: $('pdf-copilot-canvas'),
        textLayer: $('pdf-copilot-text-layer'),
        pageIndicator: $('pdf-page-indicator'),
    });

    $('pdf-prev-page')?.addEventListener('click', () => pdfCopilot.prevPage());
    $('pdf-next-page')?.addEventListener('click', () => pdfCopilot.nextPage());
    $('pdf-zoom-in')?.addEventListener('click', () => pdfCopilot.zoomIn());
    $('pdf-zoom-out')?.addEventListener('click', () => pdfCopilot.zoomOut());

    let copilotSelectionPayload = null;
    const copilotPopover = $('pdf-copilot-popover');
    const copilotViewport = $('pdf-copilot-viewport');

    if (copilotViewport) {
        pdfCopilot.attachResizeObserver(copilotViewport);
    }

    if (copilotViewport && copilotPopover) {
        copilotViewport.addEventListener('mouseup', () => {
            const sel = window.getSelection();
            const text = sel ? sel.toString().trim() : '';
            if (!text || sel.rangeCount === 0) {
                copilotPopover.classList.add('hidden');
                return;
            }
            const rect = sel.getRangeAt(0).getBoundingClientRect();
            const pos = computePopoverPosition(rect, { width: 360, height: 40 });
            copilotSelectionPayload = {
                selectedText: text,
                pageNumber: pdfCopilot.currentPage,
                boundingBox: {
                    top: rect.top,
                    left: rect.left,
                    width: rect.width,
                    height: rect.height,
                },
                surroundingContext: pdfCopilot.currentPageText.slice(0, 600),
            };
            copilotPopover.style.top = `${pos.top}px`;
            copilotPopover.style.left = `${pos.left}px`;
            copilotPopover.classList.remove('hidden');
        });

        copilotPopover.querySelectorAll('.copilot-action-btn').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!copilotSelectionPayload) return;
                const actionType = btn.dataset.action || 'explain_math';
                copilotPopover.classList.add('hidden');
                const outEl = $('pdf-copilot-explanation');
                if (outEl) {
                    outEl.classList.remove('hidden');
                    outEl.textContent = 'Analyzing selection...';
                }
                try {
                    const res = await fetch('/api/pdf-explain-math', {
                        method: 'POST',
                        headers: getHeaders(),
                        body: JSON.stringify({ ...copilotSelectionPayload, actionType }),
                    });
                    const data = await res.json();
                    if (outEl) {
                        outEl.innerHTML = `<div class="font-semibold text-accent">${(data.breakdown || '').replace(/\n/g, '<br/>')}</div><div class="italic mt-1">${data.analogy || ''}</div>`;
                        renderMathInContainer(outEl);
                    }
                } catch {
                    if (outEl) outEl.textContent = 'Failed to analyze selection.';
                }
            });
        });
    }

    if (pdfFileInput) {
        pdfFileInput.addEventListener('change', (e) => {
            if (e.target.files.length > 0) handlePdfFiles(e.target.files);
        });
    }

    function renderLoadedDocumentsBar() {
        const bar = $('loaded-docs-bar');
        if (!bar) return;
        bar.innerHTML = '';
        const palette = [
            'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
            'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
            'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/30',
            'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
        ];
        (state.loadedDocuments || []).forEach((doc, idx) => {
            const pill = document.createElement('span');
            pill.className = `inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono border ${palette[idx % palette.length]}`;
            const label = document.createElement('span');
            label.textContent = doc.filename || `Document ${idx + 1}`;
            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.textContent = '×';
            removeBtn.className = 'hover:opacity-75 font-bold cursor-pointer text-xs px-1';
            removeBtn.title = `Remove ${doc.filename}`;
            removeBtn.addEventListener('click', () => {
                state.loadedDocuments = state.loadedDocuments.filter((d) => d.docId !== doc.docId);
                state.pdfChunks = state.loadedDocuments.flatMap((d) => (d.chunks || []).map((c) => c.text));
                state.formulas = state.loadedDocuments.flatMap((d) => d.formulas || []);
                renderLoadedDocumentsBar();
                renderFormulas();
            });
            pill.appendChild(label);
            pill.appendChild(removeBtn);
            bar.appendChild(pill);
        });
    }

    async function handlePdfFiles(fileList) {
        const pdfFiles = Array.from(fileList).filter((f) => f.type === 'application/pdf');
        if (pdfFiles.length === 0) {
            alert('Please select valid academic PDF document(s).');
            return;
        }

        appendChat(
            'System',
            `🔧 INGESTING ${pdfFiles.length} PDF(S): ${pdfFiles.map((f) => `"${f.name}"`).join(', ')}...`,
        );

        if (typeof window !== 'undefined' && window.pdfjsLib && pdfFiles[0]) {
            pdfCopilot.loadFromFile(pdfFiles[0]).catch((err) => {
                console.warn('PDF visual copilot render skipped:', err);
            });
        }

        const formData = new FormData();
        pdfFiles.slice(0, 5).forEach((f) => formData.append('pdfs', f));

        try {
            const res = await fetch('/api/pdf-upload', {
                method: 'POST',
                headers: {},
                body: formData,
            });

            if (!res.ok) throw new Error('Upload failed');
            trackPdfUploaded();
            const data = await res.json();

            const newDocs = Array.isArray(data.documents) ? data.documents : [];
            state.loadedDocuments = [...(state.loadedDocuments || []), ...newDocs];
            state.pdfChunks =
                state.loadedDocuments.length > 0
                    ? state.loadedDocuments.flatMap((d) => (d.chunks || []).map((c) => c.text))
                    : data.chunks || [];
            state.formulas =
                state.loadedDocuments.length > 0
                    ? state.loadedDocuments.flatMap((d) => d.formulas || [])
                    : data.formulas || [];

            renderLoadedDocumentsBar();

            const combinedPdfText = (state.pdfChunks || [])
                .map((c) => (typeof c === 'string' ? c : c.text || ''))
                .join(' ');
            const pdfMetrics = calculateReadingMetrics(combinedPdfText, {
                formulaCount: state.formulas.length,
            });
            const pdfBadgeHtml = formatReadingTimeBadge(pdfMetrics);

            const folioBadge = $('folio-reading-badge');
            if (folioBadge) {
                folioBadge.innerHTML = pdfBadgeHtml;
                folioBadge.classList.remove('hidden');
            }

            appendChat(
                'AI',
                `✅ SUCCESSFULLY INGESTED <strong>${pdfFiles.map((f) => f.name).join(', ')}</strong><br/>distilled ${data.chunkCount || 0} semantic blocks, ${state.formulas.length} mathematical equations.<br/><div class="mt-2 flex items-center gap-2">${pdfBadgeHtml}</div>You can now prompt the assistant across all loaded documents.`,
            );
            renderFormulas();
        } catch (err) {
            console.error('PDF upload error:', err);
            appendChat('System', `Failed to ingest PDF. Please select an alternate publication.`);
            pdfClear();
        }
    }

    function pdfClear() {
        pdfFileInput.value = '';
        state.pdfChunks = [];
        state.formulas = [];
        state.selectedFormula = null;
        formulaList.innerHTML =
            '<span class="text-[11px] text-secondary italic">Upload a PDF to extract math formulas automatically</span>';
        formulaExplanation.classList.add('hidden');
    }

    // ══════════════════════════════════════════════════════
    //  EQUATION EXPLAINER
    // ══════════════════════════════════════════════════════
    function renderFormulas() {
        formulaList.innerHTML = '';
        if (state.formulas.length === 0) {
            formulaList.innerHTML =
                '<span class="text-[11px] text-secondary italic">No mathematical foundations detected in PDF.</span>';
            return;
        }
        state.formulas.forEach((formula) => {
            const span = document.createElement('span');
            span.className =
                'formula-item font-mono text-xs border border-accent/25 px-2 py-0.5 cursor-pointer hover:bg-accent/5 rounded';
            renderLatex(formula.equation, span, { displayMode: false });
            span.addEventListener('click', () => {
                document
                    .querySelectorAll('.formula-item')
                    .forEach((s) =>
                        s.classList.remove('selected', 'solid-texture-fill', 'text-background'),
                    );
                span.classList.add('selected', 'solid-texture-fill', 'text-background');
                explainEquation(formula);
            });
            formulaList.appendChild(span);
        });
    }

    async function explainEquation(formula) {
        formulaExplanation.classList.remove('hidden');
        selectedFormulaText.innerHTML = '';
        renderLatex(formula.equation, selectedFormulaText, { displayMode: true });
        selectedFormulaDesc.innerHTML = '<div class="spinner" style="margin:10px auto;"></div>';

        try {
            const res = await fetch('/api/pdf-explain-math', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify({ equation: formula.equation, context: formula.context }),
            });
            if (!res.ok) throw new Error();
            const data = await res.json();

            selectedFormulaDesc.innerHTML = `
                <strong class="text-accent not-italic font-bold">Derivation & Variables:</strong><br/>
                ${(data.breakdown || '').replace(/\n/g, '<br/>')}<br/><br/>
                <strong class="text-accent not-italic font-bold">Physical Analogy:</strong><br/>
                <em>${data.analogy || 'N/A'}</em>
            `;
            renderMathInContainer(selectedFormulaDesc);
        } catch {
            selectedFormulaDesc.innerText =
                'Could not compile physical explanation. Verify credentials.';
        }
    }

    // ══════════════════════════════════════════════════════
    //  AGENTIC CHAT ASSISTANT
    // ══════════════════════════════════════════════════════
    chatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const userMsg = chatInput.value.trim();
        if (!userMsg) return;

        appendChat('User', `QUERY: ${userMsg}`);
        chatInput.value = '';
        appendTypingIndicator();

        try {
            const res = await fetch('/api/pdf-chat', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify({
                    message: userMsg,
                    chunks: state.pdfChunks,
                    documents: state.loadedDocuments || [],
                    searchResults: state.searchResults,
                }),
            });

            removeTypingIndicator();

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.message || 'Agent failed to respond.');
            }
            const data = await res.json();

            // Append execution logs as system notifications
            if (data.logs && data.logs.length > 0) {
                data.logs.forEach((log) => appendChat('System', `🔧 ${log}`));
            }

            appendChat('AI', data.reply || 'No response generated.');
        } catch (err) {
            removeTypingIndicator();
            appendChat('AI', `System Failure: ${err.message}`);
        }
    });
});
