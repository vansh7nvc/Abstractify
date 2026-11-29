import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    fetchAltmetricScore,
    formatAltmetricTooltip,
    applyAltmetricToCard,
    verifyPaperAltmetric,
    sortPapersByCriteria,
} from '../js/altmetric.js';

describe('Altmetric Attention Badges (Issue #07)', () => {
    beforeEach(() => {
        sessionStorage.clear();
        vi.restoreAllMocks();
    });

    it('fetchAltmetricScore fetches, normalizes, and caches attention metrics', async () => {
        const mockFetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                score: 142.54,
                cited_by_msm_count: 12,
                cited_by_tweeters_count: 62,
                cited_by_wikipedia_count: 3,
                cited_by_posts_count: 85,
            }),
        });

        const first = await fetchAltmetricScore('10.1038/s41586-020-2649-2', mockFetch);
        expect(first).toEqual({
            score: 142.5,
            newsCount: 12,
            tweetsCount: 62,
            wikipediaCount: 3,
            postsCount: 85,
            detailsUrl: null,
        });
        expect(mockFetch).toHaveBeenCalledTimes(1);

        const cached = await fetchAltmetricScore('10.1038/s41586-020-2649-2', mockFetch);
        expect(cached).toEqual(first);
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('fetchAltmetricScore handles 404, 0 score, empty DOI, and network errors gracefully', async () => {
        expect(await fetchAltmetricScore('')).toBeNull();
        expect(
            await fetchAltmetricScore('10.1/none', vi.fn().mockResolvedValueOnce({ ok: false, status: 404 })),
        ).toBeNull();
        expect(
            await fetchAltmetricScore(
                '10.1/zero',
                vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ score: 0 }) }),
            ),
        ).toBeNull();
        expect(
            await fetchAltmetricScore('10.1/err', vi.fn().mockRejectedValueOnce(new Error('Offline'))),
        ).toBeNull();
    });

    it('formatAltmetricTooltip & applyAltmetricToCard render badge with breakdown tooltip', async () => {
        document.body.innerHTML = '<div class="paper-card"><div class="paper-meta-pills"></div></div>';
        const card = document.querySelector('.paper-card');
        const paper = { id: 'p1', doi: '10.1000/buzz' };

        const mockFetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                score: 88,
                cited_by_msm_count: 4,
                cited_by_tweeters_count: 30,
                cited_by_wikipedia_count: 1,
                cited_by_posts_count: 40,
            }),
        });

        await verifyPaperAltmetric(paper, card, mockFetch);
        expect(paper.altmetricScore).toBe(88);
        const badge = card.querySelector('.altmetric-badge');
        expect(badge?.textContent).toContain('Buzz 88');
        expect(badge?.getAttribute('title')).toContain('News Outlets: 4');
        expect(formatAltmetricTooltip(null)).toBe('');

        // Idempotent
        applyAltmetricToCard(paper, card, { score: 88, newsCount: 4, tweetsCount: 30, wikipediaCount: 1, postsCount: 40 });
        expect(card.querySelectorAll('.altmetric-badge')).toHaveLength(1);
    });

    it('sortPapersByCriteria sorts by altmetric, citations, and year', () => {
        const papers = [
            { id: 'a', citations: 10, year: 2021, altmetricScore: 150 },
            { id: 'b', citations: 100, year: 2024, altmetricScore: 12 },
            { id: 'c', citations: 50, year: 2019 },
        ];
        expect(sortPapersByCriteria(papers, 'altmetric').map((p) => p.id)).toEqual(['a', 'b', 'c']);
        expect(sortPapersByCriteria(papers, 'citations').map((p) => p.id)).toEqual(['b', 'c', 'a']);
        expect(sortPapersByCriteria(papers, 'year').map((p) => p.id)).toEqual(['b', 'a', 'c']);
    });
});
