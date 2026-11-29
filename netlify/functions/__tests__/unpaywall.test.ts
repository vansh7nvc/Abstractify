import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Paper } from '../_utils.js';

vi.mock('../shared/redis.js', () => ({
    cacheGet: vi.fn(),
    cacheSet: vi.fn(),
}));

import {
    parseUnpaywallResponse,
    resolveUnpaywallDoi,
    enrichPapersWithUnpaywall,
    UNPAYWALL_CACHE_TTL_SECONDS,
} from '../search/sources/unpaywall.js';
import oaResolverHandler from '../oa-resolver.js';
import * as redis from '../shared/redis.js';

describe('Unpaywall Real-Time Open Access PDF Link Resolver (Issue #31)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('parseUnpaywallResponse extracts OA status, PDF url, license, and version', () => {
        const parsed = parseUnpaywallResponse('https://doi.org/10.1038/nature12373', {
            doi: '10.1038/nature12373',
            is_oa: true,
            oa_status: 'green',
            best_oa_location: {
                url_for_pdf: 'https://repository.cam.ac.uk/paper.pdf',
                license: 'cc-by',
                version: 'acceptedVersion',
            },
        });

        expect(parsed).toEqual({
            doi: '10.1038/nature12373',
            isOpenAccess: true,
            oaStatus: 'green',
            pdfUrl: 'https://repository.cam.ac.uk/paper.pdf',
            landingUrl: undefined,
            license: 'cc-by',
            version: 'acceptedVersion',
        });
    });

    it('parseUnpaywallResponse falls back to oa_locations when best_oa_location has no pdf', () => {
        const parsed = parseUnpaywallResponse('10.1000/test', {
            doi: '10.1000/test',
            is_oa: true,
            oa_status: 'hybrid',
            best_oa_location: {
                url_for_landing_page: 'https://journal.org/article',
                url_for_pdf: null,
            },
            oa_locations: [
                {
                    url_for_pdf: 'https://arxiv.org/pdf/2301.00001.pdf',
                    license: 'cc-by',
                    version: 'submittedVersion',
                },
            ],
        });

        expect(parsed.pdfUrl).toBe('https://arxiv.org/pdf/2301.00001.pdf');
        expect(parsed.license).toBe('cc-by');
    });

    it('resolveUnpaywallDoi uses Redis 14-day cache on hit and writes on miss', async () => {
        vi.mocked(redis.cacheGet).mockResolvedValueOnce(null);
        vi.mocked(redis.cacheSet).mockResolvedValueOnce(true as any);
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                doi: '10.1038/nature12373',
                is_oa: true,
                oa_status: 'gold',
                best_oa_location: {
                    url_for_pdf: 'https://nature.com/articles/nature12373.pdf',
                    license: 'cc-by',
                    version: 'publishedVersion',
                },
            }),
        } as any);

        const res = await resolveUnpaywallDoi('10.1038/nature12373');
        expect(redis.cacheGet).toHaveBeenCalledWith('oa:doi:10.1038/nature12373');
        expect(redis.cacheSet).toHaveBeenCalledWith(
            'oa:doi:10.1038/nature12373',
            expect.objectContaining({ isOpenAccess: true }),
            UNPAYWALL_CACHE_TTL_SECONDS,
        );
        expect(res?.pdfUrl).toBe('https://nature.com/articles/nature12373.pdf');
        expect(fetchSpy).toHaveBeenCalledTimes(1);

        // Second call hits cache
        vi.mocked(redis.cacheGet).mockResolvedValueOnce(res);
        const cachedRes = await resolveUnpaywallDoi('10.1038/nature12373');
        expect(cachedRes).toEqual(res);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('enrichPapersWithUnpaywall populates missing downloadUrl for papers with DOIs', async () => {
        vi.mocked(redis.cacheGet).mockResolvedValue(null);
        vi.mocked(redis.cacheSet).mockResolvedValue(true as any);
        vi.spyOn(globalThis, 'fetch').mockResolvedValue({
            ok: true,
            json: async () => ({
                doi: '10.1000/abc',
                is_oa: true,
                oa_status: 'green',
                best_oa_location: { url_for_pdf: 'https://repo.edu/abc.pdf' },
            }),
        } as any);

        const papers: Paper[] = [
            {
                id: '1',
                title: 'Paper 1',
                authors: ['A'],
                year: 2024,
                abstract: 'Abstract 1',
                doi: '10.1000/abc',
                citations: 5,
            },
        ];

        await enrichPapersWithUnpaywall(papers);
        expect(papers[0].downloadUrl).toBe('https://repo.edu/abc.pdf');
    });

    it('/api/oa-resolver endpoint validates DOI and returns OA payload', async () => {
        const badReq = new Request('http://localhost/api/oa-resolver', { method: 'GET' });
        const badRes = await oaResolverHandler(badReq, {} as any);
        expect(badRes.status).toBe(400);

        vi.mocked(redis.cacheGet).mockResolvedValueOnce({
            doi: '10.1038/nature12373',
            isOpenAccess: true,
            oaStatus: 'gold',
            pdfUrl: 'https://nature.com/articles/nature12373.pdf',
            license: 'cc-by',
            version: 'publishedVersion',
        });

        const okReq = new Request('http://localhost/api/oa-resolver?doi=10.1038/nature12373', {
            method: 'GET',
        });
        const okRes = await oaResolverHandler(okReq, {} as any);
        expect(okRes.status).toBe(200);
        const body = await okRes.json();
        expect(body).toEqual({
            doi: '10.1038/nature12373',
            isOpenAccess: true,
            oaStatus: 'gold',
            pdfUrl: 'https://nature.com/articles/nature12373.pdf',
            license: 'cc-by',
            version: 'publishedVersion',
        });
    });
});
