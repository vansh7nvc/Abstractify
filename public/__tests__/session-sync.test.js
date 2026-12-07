import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    toCloudSessionPayload,
    fromCloudSessionPayload,
    saveCloudSnapshot,
    hydrateSessionFromCloudOrLocal,
} from '../js/session-sync.js';
import { saveSession } from '../js/sessions.js';

describe('public/js/session-sync.js (Phase 3)', () => {
    let store;
    let mockStorage;

    beforeEach(() => {
        store = {};
        mockStorage = {
            getItem: vi.fn((k) => (store[k] !== undefined ? store[k] : null)),
            setItem: vi.fn((k, v) => {
                store[k] = String(v);
            }),
            removeItem: vi.fn((k) => {
                delete store[k];
            }),
            clear: vi.fn(() => {
                store = {};
            }),
        };
        vi.restoreAllMocks();
    });

    describe('toCloudSessionPayload & fromCloudSessionPayload', () => {
        it('maps local session with non-empty fallback query for PDF-only sessions', () => {
            const payload = toCloudSessionPayload({
                id: 'sess_pdf_1',
                title: 'PDF Study Notes',
                query: '',
                tags: ['Physics', 'Optics'],
                searchResults: [{ id: 'p1', title: 'Paper A' }],
                consensusData: { consensusScore: 80 },
                matrixData: [{ title: 'Paper A' }],
                notes: 'Important note',
                extensions: { canvasId: 'c1' },
            });

            expect(payload.schemaVersion).toBe(1);
            expect(payload.id).toBe('sess_pdf_1');
            expect(payload.query).toBe('PDF Study Notes');
            expect(payload.papers).toHaveLength(1);
            expect(payload.consensus).toEqual({ consensusScore: 80 });
            expect(payload.matrix).toHaveLength(1);
            expect(payload.notes).toBe('Important note');
            expect(payload.extensions).toEqual({ canvasId: 'c1' });

            const untitled = toCloudSessionPayload({});
            expect(untitled.query).toBe('Untitled Research Session');
        });

        it('hydrates cloud payload into local session format with cloudSynced: true', () => {
            const local = fromCloudSessionPayload({
                schemaVersion: 1,
                id: 'sess_cloud_1',
                title: 'Kidney Trials',
                query: 'SGLT2 CKD',
                tags: ['Nephrology'],
                papers: [{ id: 'p1' }, { id: 'p2' }],
                consensus: { consensusScore: 91 },
                matrix: [{ title: 'Trial 1' }],
                notes: 'Synced notes',
                extensions: { extFlag: true },
                createdAt: '2026-01-01T00:00:00Z',
                updatedAt: '2026-01-02T00:00:00Z',
            });

            expect(local).toMatchObject({
                schemaVersion: 1,
                id: 'sess_cloud_1',
                title: 'Kidney Trials',
                query: 'SGLT2 CKD',
                paperCount: 2,
                consensusScore: 91,
                cloudSynced: true,
                notes: 'Synced notes',
                extensions: { extFlag: true },
                createdAt: '2026-01-01T00:00:00Z',
                updatedAt: '2026-01-02T00:00:00Z',
            });

            expect(fromCloudSessionPayload(null)).toBeNull();
            expect(fromCloudSessionPayload([])).toBeNull();
        });
    });

    describe('saveCloudSnapshot', () => {
        it('returns synced: true and shareParam ONLY when status === 201 and success === true', async () => {
            const fetchFn = vi.fn().mockResolvedValueOnce({
                status: 201,
                ok: true,
                json: async () => ({
                    success: true,
                    session: {
                        schemaVersion: 1,
                        id: 'sess_201',
                        title: 'SGLT2',
                        query: 'SGLT2',
                        papers: [],
                        consensus: null,
                        matrix: [],
                        createdAt: '2026-01-01T00:00:00Z',
                        updatedAt: '2026-01-01T00:00:00Z',
                    },
                }),
            });

            const res = await saveCloudSnapshot(
                { id: 'sess_201', title: 'SGLT2', query: 'SGLT2' },
                { fetchFn, headers: { 'x-app-passcode': 'abc' } },
            );

            expect(fetchFn).toHaveBeenCalledWith(
                '/api/sessions',
                expect.objectContaining({
                    method: 'POST',
                    headers: expect.objectContaining({ 'x-app-passcode': 'abc' }),
                }),
            );
            expect(res.synced).toBe(true);
            expect(res.shareParam).toBe('?session=sess_201');
            expect(res.session.cloudSynced).toBe(true);
        });

        it('returns synced: false with warning when Redis is unconfigured (HTTP 200 warning) or request fails', async () => {
            const fetch200Warn = vi.fn().mockResolvedValueOnce({
                status: 200,
                ok: true,
                json: async () => ({
                    warning: 'Redis not configured or write failed, session not persisted server-side',
                    session: { id: 'sess_local', query: 'Q' },
                }),
            });

            const resWarn = await saveCloudSnapshot(
                { id: 'sess_local', query: 'Q' },
                { fetchFn: fetch200Warn },
            );
            expect(resWarn.synced).toBe(false);
            expect(resWarn.warning).toContain('Redis not configured');
            expect(resWarn.session.cloudSynced).toBe(false);

            const fetchErr = vi.fn().mockRejectedValueOnce(new Error('Offline'));
            const resErr = await saveCloudSnapshot(
                { id: 'sess_offline', query: 'Q' },
                { fetchFn: fetchErr },
            );
            expect(resErr.synced).toBe(false);
            expect(resErr.warning).toContain('saved locally');

            const fetch201Minimal = vi.fn().mockResolvedValueOnce({
                status: 201,
                ok: true,
                json: async () => ({ success: true }),
            });
            const resMin = await saveCloudSnapshot(
                { id: 'sess_min', query: 'Q', tags: 'TagA, TagB' },
                { fetchFn: fetch201Minimal },
            );
            expect(resMin.synced).toBe(true);
            expect(resMin.session.cloudSynced).toBe(true);

            const resNoFetch = await saveCloudSnapshot(
                { id: 'sess_nofetch', query: 'Q' },
                { fetchFn: null },
            );
            expect(resNoFetch.synced).toBe(false);
        });
    });

    describe('hydrateSessionFromCloudOrLocal', () => {
        it('hydrates from cloud GET /api/sessions and caches locally', async () => {
            const fetchFn = vi.fn().mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    session: {
                        schemaVersion: 1,
                        id: 'cloud_abc',
                        title: 'Cloud Query',
                        query: 'Cloud Query',
                        papers: [{ id: 'p1' }],
                        consensus: null,
                        matrix: [],
                    },
                }),
            });

            const res = await hydrateSessionFromCloudOrLocal('cloud_abc', {
                fetchFn,
                headers: { 'x-app-passcode': 'p' },
                storage: mockStorage,
            });

            expect(res.source).toBe('cloud');
            expect(res.session.cloudSynced).toBe(true);
            expect(mockStorage.setItem).toHaveBeenCalled();
        });

        it('falls back to localStorage when cloud returns 404 or throws, and returns null when missing everywhere', async () => {
            saveSession(
                { id: 'local_only_1', title: 'Local Inquiry', query: 'Local Inquiry' },
                mockStorage,
            );

            const fetch404 = vi.fn().mockResolvedValueOnce({ ok: false, status: 404 });
            const localRes = await hydrateSessionFromCloudOrLocal('local_only_1', {
                fetchFn: fetch404,
                storage: mockStorage,
            });
            expect(localRes.source).toBe('local');
            expect(localRes.session.id).toBe('local_only_1');

            const fetchReject = vi.fn().mockRejectedValueOnce(new Error('Offline'));
            const missingRes = await hydrateSessionFromCloudOrLocal('does_not_exist', {
                fetchFn: fetchReject,
                storage: mockStorage,
            });
            expect(missingRes).toBeNull();
            expect(await hydrateSessionFromCloudOrLocal('   ', { storage: mockStorage })).toBeNull();
        });
    });
});
