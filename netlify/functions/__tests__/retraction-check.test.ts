import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Context } from '@netlify/functions';

const { checkPasscodeMock } = vi.hoisted(() => ({
    checkPasscodeMock: vi.fn<() => Response | null>(() => null),
}));

vi.mock('../_utils.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../_utils.js')>();
    return {
        ...actual,
        checkPasscode: checkPasscodeMock,
    };
});

vi.mock('../shared/redis.js', () => ({
    cacheGet: vi.fn(),
    cacheSet: vi.fn(),
}));

vi.mock('../search/sources/crossref.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../search/sources/crossref.js')>();
    return {
        ...actual,
        resolveCrossrefDoi: vi.fn(),
    };
});

import retractionCheckHandler from '../retraction-check.js';
import * as redis from '../shared/redis.js';
import * as crossref from '../search/sources/crossref.js';

describe('Retraction & Scientific Reliability Check (Issue #08)', () => {
    const context = {} as Context;

    beforeEach(() => {
        vi.clearAllMocks();
        checkPasscodeMock.mockReturnValue(null);
    });

    it('handles OPTIONS and rejects non-POST methods', async () => {
        const optRes = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', { method: 'OPTIONS' }),
            context,
        );
        expect(optRes.status).toBe(200);

        const getRes = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', { method: 'GET' }),
            context,
        );
        expect(getRes.status).toBe(405);
    });

    it('returns 400 when dois array is missing or empty', async () => {
        const res = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', {
                method: 'POST',
                body: JSON.stringify({ dois: [] }),
            }),
            context,
        );
        expect(res.status).toBe(400);
    });

    it('batch checks DOIs using cache and Crossref fallback', async () => {
        vi.mocked(redis.cacheGet)
            .mockResolvedValueOnce({
                doi: '10.1016/retracted',
                isRetracted: true,
                hasCorrections: false,
                status: 'retracted',
                publisher: 'Elsevier',
                indexedDate: '2020-05-15',
                citations: 10,
                noticeDoi: '10.1016/notice',
                updateType: 'retraction',
                updatedDate: '2020-05-15',
            })
            .mockResolvedValueOnce(null);

        vi.mocked(crossref.resolveCrossrefDoi).mockResolvedValueOnce({
            doi: '10.1038/valid',
            isRetracted: false,
            hasCorrections: true,
            status: 'correction',
            publisher: 'Nature',
            indexedDate: '2024-01-01',
            citations: 50,
            updateType: 'correction',
            updatedDate: '2024-02-01',
        });

        const res = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', {
                method: 'POST',
                body: JSON.stringify({
                    dois: ['https://doi.org/10.1016/retracted', '10.1038/valid'],
                }),
            }),
            context,
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body['10.1016/retracted']).toEqual({
            isRetracted: true,
            hasCorrections: false,
            type: 'retraction',
            noticeDoi: '10.1016/notice',
            updatedDate: '2020-05-15',
        });
        expect(body['10.1038/valid']).toEqual({
            isRetracted: false,
            hasCorrections: true,
            type: 'correction',
            noticeDoi: null,
            updatedDate: '2024-02-01',
        });
    });

    it('deduplicates DOIs case-insensitively while preserving first-seen normalized casing', async () => {
        vi.mocked(redis.cacheGet).mockResolvedValueOnce(null);
        vi.mocked(crossref.resolveCrossrefDoi).mockResolvedValueOnce({
            doi: '10.1016/ABC',
            isRetracted: false,
            hasCorrections: false,
            status: 'valid',
            publisher: 'Elsevier',
            indexedDate: '2024-01-01',
            citations: 5,
        });

        const res = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', {
                method: 'POST',
                body: JSON.stringify({
                    dois: ['https://doi.org/10.1016/ABC', '10.1016/abc', 'doi:10.1016/AbC'],
                }),
            }),
            context,
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(Object.keys(body)).toEqual(['10.1016/ABC']);
        expect(redis.cacheGet).toHaveBeenCalledTimes(1);
        expect(redis.cacheGet).toHaveBeenCalledWith('crossref:doi:10.1016/abc');
        expect(crossref.resolveCrossrefDoi).toHaveBeenCalledTimes(1);
        expect(crossref.resolveCrossrefDoi).toHaveBeenCalledWith('10.1016/ABC');
    });

    it('isolates per-DOI resolveCrossrefDoi rejections to unknown without failing the batch', async () => {
        vi.mocked(redis.cacheGet)
            .mockRejectedValueOnce(new Error('redis down'))
            .mockResolvedValueOnce(null);

        vi.mocked(crossref.resolveCrossrefDoi)
            .mockRejectedValueOnce(new Error('Crossref timeout'))
            .mockResolvedValueOnce({
                doi: '10.1000/ok',
                isRetracted: false,
                hasCorrections: false,
                status: 'valid',
                publisher: 'Publisher',
                indexedDate: '2024-01-01',
                citations: 1,
            });

        const res = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', {
                method: 'POST',
                body: JSON.stringify({
                    dois: ['10.1000/failing', '10.1000/ok'],
                }),
            }),
            context,
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body['10.1000/failing']).toEqual({
            isRetracted: false,
            hasCorrections: false,
            type: 'unknown',
            noticeDoi: null,
            updatedDate: null,
        });
        expect(body['10.1000/ok']).toEqual({
            isRetracted: false,
            hasCorrections: false,
            type: 'valid',
            noticeDoi: null,
            updatedDate: null,
        });
    });

    it('caps concurrent in-flight resolveCrossrefDoi calls at 4 with cache hits served first', async () => {
        const hitEntry = {
            doi: '10.1000/hit',
            isRetracted: false,
            hasCorrections: false,
            status: 'valid' as const,
            publisher: 'CachePub',
            indexedDate: '2024-01-01',
            citations: 3,
        };

        vi.mocked(redis.cacheGet).mockImplementation(async (key: string) => {
            if (key.includes('hit-')) return hitEntry;
            return null;
        });

        let inFlight = 0;
        let maxInFlight = 0;
        const deferreds: Array<{ doi: string; resolve: () => void }> = [];

        vi.mocked(crossref.resolveCrossrefDoi).mockImplementation(
            (doi: string) =>
                new Promise((resolve) => {
                    inFlight++;
                    maxInFlight = Math.max(maxInFlight, inFlight);
                    deferreds.push({
                        doi,
                        resolve: () => {
                            inFlight--;
                            resolve({
                                doi,
                                isRetracted: false,
                                hasCorrections: false,
                                status: 'valid',
                                publisher: 'Crossref',
                                indexedDate: '2024-01-01',
                                citations: 0,
                            });
                        },
                    });
                }),
        );

        const dois = [
            '10.1000/hit-1',
            '10.1000/hit-2',
            ...Array.from({ length: 8 }, (_, idx) => `10.1000/miss-${idx + 1}`),
        ];

        const responsePromise = retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', {
                method: 'POST',
                body: JSON.stringify({ dois }),
            }),
            context,
        );

        await vi.waitFor(() => expect(deferreds.length).toBe(4));
        expect(maxInFlight).toBeLessThanOrEqual(4);

        // Drain deferred queue in batches as new workers pick up remaining misses
        while (deferreds.length > 0) {
            const batch = deferreds.splice(0, deferreds.length);
            batch.forEach((d) => d.resolve());
            await new Promise((r) => setTimeout(r, 0));
        }

        const res = await responsePromise;
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(Object.keys(body)).toHaveLength(10);
        expect(crossref.resolveCrossrefDoi).toHaveBeenCalledTimes(8);
        expect(maxInFlight).toBe(4);
    });

    it('merges CORS_HEADERS onto checkPasscode rejection responses', async () => {
        checkPasscodeMock.mockReturnValueOnce(
            new Response(JSON.stringify({ error: 'Unauthorized' }), {
                status: 403,
                headers: { 'Content-Type': 'application/json' },
            }),
        );

        const res = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', {
                method: 'POST',
                body: JSON.stringify({ dois: ['10.1000/test'] }),
            }),
            context,
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Unauthorized' });
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
        expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS');
        expect(res.headers.get('Access-Control-Allow-Headers')).toContain('x-app-passcode');
    });
});
