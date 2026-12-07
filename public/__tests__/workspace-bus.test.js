import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    WORKSPACE_EVENTS,
    normalizeDoiList,
    parseIntakeUrlParams,
    createSanitizedSnapshot,
    emitWorkspaceStateChange,
    initWorkspaceBus,
} from '../js/workspace-bus.js';

describe('public/js/workspace-bus.js (Phase 4)', () => {
    let bus;

    beforeEach(() => {
        bus = null;
        delete window.AbstractifyBridge;
    });

    afterEach(() => {
        if (bus && typeof bus.cleanup === 'function') {
            bus.cleanup();
        }
        delete window.AbstractifyBridge;
        vi.restoreAllMocks();
    });

    describe('WORKSPACE_EVENTS', () => {
        it('exports the canonical CustomEvent names', () => {
            expect(WORKSPACE_EVENTS).toEqual({
                SEARCH: 'abstractify:search',
                IMPORT_DOI: 'abstractify:import-doi',
                LOAD_SESSION: 'abstractify:load-session',
                STATE_CHANGE: 'abstractify:state-change',
            });
        });
    });

    describe('normalizeDoiList & parseIntakeUrlParams', () => {
        it('returns empty defaults for empty or non-string search inputs', () => {
            expect(parseIntakeUrlParams('')).toEqual({ query: null, dois: [], sessionId: null });
            expect(parseIntakeUrlParams('   ')).toEqual({ query: null, dois: [], sessionId: null });
            expect(parseIntakeUrlParams(null)).toEqual({ query: null, dois: [], sessionId: null });
            expect(normalizeDoiList(null)).toEqual([]);
            expect(normalizeDoiList([123, '', '  '])).toEqual([]);
        });

        it('parses ?q=, ?session=, and ?doi= with trimming', () => {
            expect(parseIntakeUrlParams('?q=%20CRISPR%20Cas9%20')).toEqual({
                query: 'CRISPR Cas9',
                dois: [],
                sessionId: null,
            });

            expect(parseIntakeUrlParams('session=sess_abc_123')).toEqual({
                query: null,
                dois: [],
                sessionId: 'sess_abc_123',
            });

            expect(parseIntakeUrlParams('?doi=https://doi.org/10.1038/s41586-020-2649-2')).toEqual({
                query: null,
                dois: ['10.1038/s41586-020-2649-2'],
                sessionId: null,
            });
        });

        it('supports multiple ?doi= params and comma-separated DOIs, deduplicated case-insensitively', () => {
            const parsed = parseIntakeUrlParams(
                '?doi=https://doi.org/10.1016/ABC,doi:10.1038/DEF&doi=10.1016/abc&doi=10.1126/XYZ,%20',
            );
            expect(parsed).toEqual({
                query: null,
                dois: ['10.1016/ABC', '10.1038/DEF', '10.1126/XYZ'],
                sessionId: null,
            });
        });
    });

    describe('initWorkspaceBus URL intake priority', () => {
        it('runs URL intake in priority order: session > query > doi', () => {
            const onLoadSession = vi.fn();
            const onSearch = vi.fn();
            const onImportDoi = vi.fn();

            bus = initWorkspaceBus({
                searchString: '?session=sess_1&q=mRNA&doi=10.1000/a',
                handlers: { onLoadSession, onSearch, onImportDoi },
            });

            expect(onLoadSession).toHaveBeenCalledTimes(1);
            expect(onLoadSession).toHaveBeenCalledWith('sess_1', { source: 'url' });
            expect(onSearch).not.toHaveBeenCalled();
            expect(onImportDoi).not.toHaveBeenCalled();

            onLoadSession.mockClear();
            const parsedQuery = bus.handleIntakeParams('?q=Quantum+Dots&doi=10.1000/b');
            expect(parsedQuery.query).toBe('Quantum Dots');
            expect(onSearch).toHaveBeenCalledWith('Quantum Dots', {
                source: 'url',
                autoSwitch: true,
            });
            expect(onImportDoi).not.toHaveBeenCalled();

            onSearch.mockClear();
            const parsedDoi = bus.handleIntakeParams('?doi=10.1000/c,10.1000/d');
            expect(parsedDoi.dois).toEqual(['10.1000/c', '10.1000/d']);
            expect(onImportDoi).toHaveBeenCalledWith(['10.1000/c', '10.1000/d'], {
                source: 'url',
            });
        });

        it('falls back to target.location.search when searchString is omitted', () => {
            const onSearch = vi.fn();
            const mockTarget = new EventTarget();
            mockTarget.location = { search: '?q=AlphaFold' };

            const localBus = initWorkspaceBus({
                target: mockTarget,
                handlers: { onSearch },
            });

            expect(onSearch).toHaveBeenCalledWith('AlphaFold', {
                source: 'url',
                autoSwitch: true,
            });
            localBus.cleanup();
        });
    });

    describe('CustomEvent listeners & AbstractifyBridge', () => {
        it('handles abstractify:search, abstractify:import-doi, and abstractify:load-session events', () => {
            const onSearch = vi.fn();
            const onImportDoi = vi.fn();
            const onLoadSession = vi.fn();

            bus = initWorkspaceBus({
                searchString: '',
                handlers: { onSearch, onImportDoi, onLoadSession },
            });

            expect(window.AbstractifyBridge).toBeDefined();

            window.AbstractifyBridge.dispatchSearch('  SGLT2 inhibitors  ', { autoSwitch: false });
            expect(onSearch).toHaveBeenCalledWith('SGLT2 inhibitors', {
                query: '  SGLT2 inhibitors  ',
                autoSwitch: false,
            });

            // Ignores blank query
            window.AbstractifyBridge.dispatchSearch('   ');
            expect(onSearch).toHaveBeenCalledTimes(1);

            window.AbstractifyBridge.dispatchImportDoi('https://doi.org/10.1016/j.cell.2024.01.001');
            expect(onImportDoi).toHaveBeenCalledWith(['10.1016/j.cell.2024.01.001'], {
                doi: '10.1016/j.cell.2024.01.001',
                dois: ['10.1016/j.cell.2024.01.001'],
            });

            window.dispatchEvent(
                new CustomEvent(WORKSPACE_EVENTS.IMPORT_DOI, {
                    detail: { dois: ['doi:10.1000/one', '10.1000/TWO'], doi: '10.1000/one' },
                }),
            );
            expect(onImportDoi).toHaveBeenLastCalledWith(['10.1000/one', '10.1000/TWO'], {
                dois: ['doi:10.1000/one', '10.1000/TWO'],
                doi: '10.1000/one',
            });

            window.AbstractifyBridge.dispatchLoadSession('sess_cloud_9');
            expect(onLoadSession).toHaveBeenCalledWith('sess_cloud_9', {
                sessionId: 'sess_cloud_9',
            });

            const sessionObj = { id: 'sess_inline', query: 'Inline', searchResults: [] };
            window.AbstractifyBridge.dispatchLoadSession(sessionObj);
            expect(onLoadSession).toHaveBeenLastCalledWith(sessionObj, { session: sessionObj });

            window.dispatchEvent(
                new CustomEvent(WORKSPACE_EVENTS.LOAD_SESSION, {
                    detail: { session: 'sess_string_fallback' },
                }),
            );
            expect(onLoadSession).toHaveBeenLastCalledWith('sess_string_fallback', {
                session: 'sess_string_fallback',
            });
        });

        it('returns sanitized credential-free read-only snapshot from AbstractifyBridge.getSnapshot()', () => {
            const livePapers = [{ id: 'p1', title: 'Paper 1', doi: '10.1000/1' }];
            bus = initWorkspaceBus({
                searchString: '',
                getSnapshot: () => ({
                    query: 'CRISPR',
                    paperCount: 1,
                    papers: livePapers,
                    hasConsensus: true,
                    activeTab: 'tab-consensus',
                    sessionId: 'sess_1',
                    apiKeys: { gemini: 'SECRET_GEMINI', groq: 'SECRET_GROQ' },
                    geminiKeyMode: 'byok',
                    appPasscode: 'SECRET_PASS',
                    token: 'SECRET_TOKEN',
                    nested: {
                        ok: true,
                        authToken: 'NESTED_SECRET',
                        headers: { 'x-gemini-key': 'SECRET' },
                    },
                }),
            });

            const snap = window.AbstractifyBridge.getSnapshot();
            expect(snap).toEqual({
                query: 'CRISPR',
                paperCount: 1,
                papers: [{ id: 'p1', title: 'Paper 1', doi: '10.1000/1' }],
                hasConsensus: true,
                activeTab: 'tab-consensus',
                sessionId: 'sess_1',
                nested: { ok: true },
            });
            expect(snap.apiKeys).toBeUndefined();
            expect(snap.geminiKeyMode).toBeUndefined();
            expect(snap.appPasscode).toBeUndefined();
            expect(snap.token).toBeUndefined();
            expect(snap.nested.authToken).toBeUndefined();
            expect(snap.nested.headers).toBeUndefined();

            // Mutating snapshot does not mutate source array
            snap.papers.push({ id: 'injected' });
            expect(livePapers).toHaveLength(1);
        });

        it('handles throwing or invalid getSnapshot providers gracefully', () => {
            expect(createSanitizedSnapshot(() => { throw new Error('boom'); })).toEqual({});
            expect(createSanitizedSnapshot(() => null)).toEqual({});
            expect(createSanitizedSnapshot(() => ['not-an-object'])).toEqual({});
        });

        it('emits sanitized abstractify:state-change events via emitWorkspaceStateChange', () => {
            const received = [];
            window.addEventListener(WORKSPACE_EVENTS.STATE_CHANGE, (e) => {
                received.push(e.detail);
            });

            const ok = emitWorkspaceStateChange(window, {
                query: 'Optogenetics',
                paperCount: 4,
                apiKeys: { gemini: 'NOPE' },
            });

            expect(ok).toBe(true);
            expect(received).toEqual([{ query: 'Optogenetics', paperCount: 4 }]);
            expect(emitWorkspaceStateChange(null, {})).toBe(false);
        });

        it('removes event listeners and AbstractifyBridge on cleanup()', () => {
            const onSearch = vi.fn();
            const onImportDoi = vi.fn();
            const onLoadSession = vi.fn();

            bus = initWorkspaceBus({
                searchString: '',
                handlers: { onSearch, onImportDoi, onLoadSession },
            });

            expect(window.AbstractifyBridge).toBeDefined();
            bus.cleanup();
            expect(window.AbstractifyBridge).toBeUndefined();

            window.dispatchEvent(
                new CustomEvent(WORKSPACE_EVENTS.SEARCH, { detail: { query: 'Ignored' } }),
            );
            window.dispatchEvent(
                new CustomEvent(WORKSPACE_EVENTS.IMPORT_DOI, { detail: { doi: '10.1000/ignored' } }),
            );
            window.dispatchEvent(
                new CustomEvent(WORKSPACE_EVENTS.LOAD_SESSION, { detail: { sessionId: 'ignored' } }),
            );

            expect(onSearch).not.toHaveBeenCalled();
            expect(onImportDoi).not.toHaveBeenCalled();
            expect(onLoadSession).not.toHaveBeenCalled();
        });
    });

    describe('public/app.js Phase 4 integration invariants', () => {
        it('wires initWorkspaceBus and consolidates ?session= boot hydration without duplicate fetch', () => {
            const appJs = fs.readFileSync(
                path.resolve(process.cwd(), 'public', 'app.js'),
                'utf8',
            );

            expect(appJs).toContain("from './js/workspace-bus.js'");
            expect(appJs).toContain('initWorkspaceBus(');
            expect(appJs).toContain('importDoisToWorkspace(');
            expect(appJs).toContain('getWorkspaceSnapshot');
            expect(appJs).not.toContain('bootSessionId');
        });
    });
});
