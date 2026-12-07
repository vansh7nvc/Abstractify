import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const publicDir = path.resolve(process.cwd(), 'public');
const indexHtml = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
const stylesCss = fs.readFileSync(path.join(publicDir, 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(publicDir, 'app.js'), 'utf8');

function parseHtmlDocument(html) {
    const parser = new DOMParser();
    return parser.parseFromString(html, 'text/html');
}

describe('M2 Layout, DOM IDs, Header Drawer, Toasts & Copy Guardrails', () => {
    it('enforces single unique DOM ID invariant across public/index.html', () => {
        const doc = parseHtmlDocument(indexHtml);
        const allWithId = Array.from(doc.querySelectorAll('[id]'));
        const counts = new Map();
        for (const el of allWithId) {
            counts.set(el.id, (counts.get(el.id) || 0) + 1);
        }

        const duplicates = Array.from(counts.entries()).filter(([, count]) => count > 1);
        expect(duplicates).toEqual([]);

        const requiredIds = [
            'landing-view',
            'app-view',
            'hero-3d-canvas',
            'landing-shortcuts-btn',
            'landing-theme-toggle',
            'landing-search-form',
            'landing-search-input',
            'landing-settings-btn',
            'nav-brand-btn',
            'nav-landing-link',
            'search-form',
            'search-input',
            'export-bib-btn',
            'sessions-btn',
            'sessions-count-badge',
            'upload-pdf-btn',
            'pdf-file-input',
            'shortcuts-btn',
            'theme-toggle',
            'theme-toggle-icon',
            'settings-btn',
            'nav-settings-link',
            'workspace-overflow-btn',
            'workspace-action-toolbar',
            'workspace-title',
            'save-session-btn',
            'papers-sampled-badge',
            'tab-consensus',
            'tab-matrix',
            'tab-graph',
            'tab-literature',
            'tab-copilot',
            'tab-badge-consensus',
            'tab-badge-matrix',
            'tab-badge-graph',
            'tab-badge-literature',
            'tab-badge-copilot',
            'network-container',
            'network-stats-badge',
            'research-map-container',
            'research-map-summary',
            'trend-timeline-container',
            'trend-timeline-chart',
            'pdf-copilot-viewport',
            'pdf-copilot-canvas',
            'pdf-copilot-text-layer',
            'pdf-page-indicator',
            'pdf-prev-page',
            'pdf-next-page',
            'pdf-zoom-in',
            'pdf-zoom-out',
            'pdf-copilot-explanation',
            'pdf-copilot-popover',
            'command-palette-modal',
            'palette-search-input',
            'shortcuts-modal',
            'shortcuts-close-btn',
            'settings-modal',
            'settings-close-btn',
            'bibliography-modal',
            'sessions-modal',
            'recommend-modal',
            'toast-stack',
            'session-toast',
            'session-toast-msg',
            'screenshot-toast',
            'screenshot-toast-msg',
            'deep-synthesis-btn',
            'multi-query-trace-strip',
            'multi-query-status-label',
            'multi-query-cancel-btn',
            'multi-query-collapse-btn',
            'multi-query-trace-body',
            'multi-query-agent-pills',
            'multi-query-synthesis-result',
            'btn-cloud-sync-session',
            'cloud-sync-status-badge',
        ];

        for (const id of requiredIds) {
            expect(doc.querySelectorAll(`#${id}`)).toHaveLength(1);
        }
    });

    it('consolidates secondary actions inside #workspace-action-toolbar with #theme-toggle outside', () => {
        const doc = parseHtmlDocument(indexHtml);
        const toolbar = doc.getElementById('workspace-action-toolbar');
        const overflowBtn = doc.getElementById('workspace-overflow-btn');
        const themeToggle = doc.getElementById('theme-toggle');

        expect(toolbar).not.toBeNull();
        expect(toolbar.getAttribute('role')).toBe('toolbar');
        expect(overflowBtn).not.toBeNull();
        expect(overflowBtn.getAttribute('aria-controls')).toBe('workspace-action-toolbar');
        expect(overflowBtn.getAttribute('aria-expanded')).toBe('false');

        for (const btnId of [
            'export-bib-btn',
            'sessions-btn',
            'upload-pdf-btn',
            'shortcuts-btn',
            'settings-btn',
        ]) {
            expect(toolbar.querySelector(`#${btnId}`)).not.toBeNull();
        }
        expect(toolbar.querySelector('#theme-toggle')).toBeNull();
        expect(themeToggle).not.toBeNull();
    });

    it('stacks #session-toast and #screenshot-toast inside #toast-stack', () => {
        const doc = parseHtmlDocument(indexHtml);
        const stack = doc.getElementById('toast-stack');
        const sessionToast = doc.getElementById('session-toast');
        const screenshotToast = doc.getElementById('screenshot-toast');

        expect(stack).not.toBeNull();
        expect(stack.contains(sessionToast)).toBe(true);
        expect(stack.contains(screenshotToast)).toBe(true);
        expect(sessionToast.classList.contains('fixed')).toBe(false);
        expect(screenshotToast.classList.contains('fixed')).toBe(false);
        expect(sessionToast.classList.contains('hidden')).toBe(true);
        expect(screenshotToast.classList.contains('hidden')).toBe(true);
    });

    it('replaces stale Folio/MMXXIV/Dialectical copy and updates matrix colspan to 6', () => {
        expect(indexHtml).not.toContain('MMXXIV');
        expect(indexHtml).not.toContain('Upload Folio');
        expect(indexHtml).not.toContain('Folio Ingestion Engine');
        expect(indexHtml).not.toContain('Assistant & Folio Copilot');
        expect(indexHtml).not.toContain('Dialectical Boundary Resolution');
        expect(indexHtml).not.toContain('Global Repository Ingestion');

        expect(indexHtml).toContain('© 2026');
        expect(indexHtml).toContain('Why Studies Disagree');
        expect(indexHtml).toContain('Paper Search Results');
        expect(indexHtml).toContain('Assistant & PDF Copilot');
        expect(indexHtml).toContain('Related Literature Recommendations');
        expect(indexHtml).toContain('Welcome to AbstractiFy Research Workspace.');

        expect(appJs).not.toContain('colspan="5"');
        expect(appJs).toContain('colspan="6"');
        expect(appJs).not.toContain('performSearch(');
        expect(appJs).toContain('triggerWorkspaceSearch(q)');
        expect(appJs).toContain('pdfCopilot.loadFromFile(');
        expect(appJs).toContain("from './js/tts.js'");
        expect(appJs).toContain("from './js/research-map.js'");
        expect(appJs).toContain("from './js/analytics.js'");
        expect(appJs).not.toContain('bg-[#FDFAF6]/90');
    });

    it('defines unified RGB tokens and scroll-snap tabs in styles.css without !important utility overrides', () => {
        expect(stylesCss).toContain('--brand-primary-rgb:');
        expect(stylesCss).toContain('--accent-rgb:');
        expect(stylesCss).toContain('scroll-snap-type: x proximity');
        expect(stylesCss).toContain('[data-theme="dark"] .oa-badge');
        expect(stylesCss).not.toMatch(/\[data-theme="dark"\]\s+\.text-primary\s*\{[^}]*!important/);
        expect(stylesCss).not.toMatch(/\[data-theme="dark"\]\s+\.bg-surface\b[^}]*!important/);
    });

    it('wires Phase 3 opt-in multi-query trace strip, retraction batching, and cloud session sync', () => {
        const doc = parseHtmlDocument(indexHtml);
        const strip = doc.getElementById('multi-query-trace-strip');
        expect(strip).not.toBeNull();
        expect(strip.classList.contains('hidden')).toBe(true);
        expect(strip.classList.contains('max-h-56')).toBe(true);
        expect(strip.classList.contains('overflow-y-auto')).toBe(true);

        const pills = Array.from(strip.querySelectorAll('.agent-pill')).map((el) =>
            el.getAttribute('data-agent'),
        );
        expect(pills).toEqual(['memory', 'search', 'analysis', 'methodology', 'writing']);

        expect(appJs).not.toContain('/api/doi-check');
        expect(appJs).not.toContain('verifyPaperRetraction');
        expect(appJs).toContain("from './js/retraction-batch.js'");
        expect(appJs).toContain("from './js/multi-query-client.js'");
        expect(appJs).toContain("from './js/session-sync.js'");
        expect(appJs).toContain('fetchRetractionBatch(');
        expect(appJs).toContain('createMultiQueryClient(');
        expect(appJs).toContain('saveCloudSnapshot(');
        expect(appJs).toContain('hydrateSessionFromCloudOrLocal(');
    });
});
