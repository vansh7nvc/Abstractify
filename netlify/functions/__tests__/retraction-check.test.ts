import { describe, it, expect, vi, beforeEach } from 'vitest';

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
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('handles OPTIONS and rejects non-POST methods', async () => {
        const optRes = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', { method: 'OPTIONS' }),
            {} as any,
        );
        expect(optRes.status).toBe(200);

        const getRes = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', { method: 'GET' }),
            {} as any,
        );
        expect(getRes.status).toBe(405);
    });

    it('returns 400 when dois array is missing or empty', async () => {
        const res = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', {
                method: 'POST',
                body: JSON.stringify({ dois: [] }),
            }),
            {} as any,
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
            {} as any,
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
});
