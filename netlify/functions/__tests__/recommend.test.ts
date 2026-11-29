import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../shared/redis.js', () => ({
    cacheGet: vi.fn(),
    cacheSet: vi.fn(),
}));

import recommendHandler, {
    normalizeSemanticScholarRecommendations,
    resetRecommendRateLimiter,
} from '../recommend.js';
import * as redis from '../shared/redis.js';

describe('Paper Recommendation Engine (Issue #09)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetRecommendRateLimiter();
    });

    it('handles OPTIONS, non-POST (405), and missing paperId/doi (400)', async () => {
        const opt = await recommendHandler(
            new Request('http://localhost/api/recommend', { method: 'OPTIONS' }),
            {} as any,
        );
        expect(opt.status).toBe(200);

        const getRes = await recommendHandler(
            new Request('http://localhost/api/recommend', { method: 'GET' }),
            {} as any,
        );
        expect(getRes.status).toBe(405);

        const badRes = await recommendHandler(
            new Request('http://localhost/api/recommend', {
                method: 'POST',
                body: JSON.stringify({}),
            }),
            {} as any,
        );
        expect(badRes.status).toBe(400);
    });

    it('fetches and normalizes Semantic Scholar recommendations using DOI fallback', async () => {
        vi.mocked(redis.cacheGet).mockResolvedValueOnce(null);
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                recommendedPapers: [
                    {
                        paperId: 'rec-1',
                        title: 'Transformer-XL',
                        authors: [{ name: 'Zihang Dai' }],
                        year: 2019,
                        abstract: 'Attentive language models beyond a fixed-length context.',
                        citationCount: 2500,
                        externalIds: { DOI: '10.18653/v1/P19-1285' },
                        openAccessPdf: { url: 'https://aclanthology.org/P19-1285.pdf' },
                    },
                ],
            }),
        } as any);

        const res = await recommendHandler(
            new Request('http://localhost/api/recommend', {
                method: 'POST',
                body: JSON.stringify({
                    doi: 'https://doi.org/10.48550/arXiv.1706.03762',
                    limit: 5,
                }),
            }),
            {} as any,
        );

        expect(res.status).toBe(200);
        expect(fetchSpy.mock.calls[0][0]).toContain('DOI%3A10.48550%2FarXiv.1706.03762');
        const body = await res.json();
        expect(body.papers).toHaveLength(1);
        expect(body.papers[0]).toMatchObject({
            id: 'rec-1',
            title: 'Transformer-XL',
            doi: '10.18653/v1/P19-1285',
            downloadUrl: 'https://aclanthology.org/P19-1285.pdf',
            similarityScore: 0.98,
        });
    });

    it('enforces 5 req/min rate limit safeguard', async () => {
        vi.mocked(redis.cacheGet).mockResolvedValue([
            {
                id: 'cached-1',
                title: 'Cached',
                authors: [],
                year: 2024,
                abstract: 'Cached',
                citations: 1,
                similarityScore: 0.95,
            },
        ]);

        for (let i = 0; i < 5; i++) {
            const res = await recommendHandler(
                new Request('http://localhost/api/recommend', {
                    method: 'POST',
                    headers: { 'x-forwarded-for': '1.2.3.4' },
                    body: JSON.stringify({ paperId: 'abc' }),
                }),
                {} as any,
            );
            expect(res.status).toBe(200);
        }

        const limited = await recommendHandler(
            new Request('http://localhost/api/recommend', {
                method: 'POST',
                headers: { 'x-forwarded-for': '1.2.3.4' },
                body: JSON.stringify({ paperId: 'abc' }),
            }),
            {} as any,
        );
        expect(limited.status).toBe(429);
        expect(normalizeSemanticScholarRecommendations(null as any)).toEqual([]);
    });
});
