import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    formatLicenseTooltip,
    isValidHttpUrl,
    fetchOpenAccessStatus,
    applyOpenAccessToCard,
    verifyPaperOpenAccess,
} from '../js/open-access.js';

describe('Open Access Finder (Issue #01)', () => {
    beforeEach(() => {
        sessionStorage.clear();
        vi.restoreAllMocks();
    });

    it('formatLicenseTooltip formats status and license', () => {
        expect(formatLicenseTooltip('cc-by', 'gold')).toBe('Status: GOLD • License: CC-BY');
        expect(formatLicenseTooltip(null, 'closed')).toBe('Open Access Full Text Available');
    });

    it('isValidHttpUrl validates http and https URLs only', () => {
        expect(isValidHttpUrl('https://arxiv.org/pdf/2301.00001.pdf')).toBe(true);
        expect(isValidHttpUrl('javascript:alert(1)')).toBe(false);
        expect(isValidHttpUrl(null)).toBe(false);
    });

    it('fetchOpenAccessStatus queries /api/oa-resolver and caches in sessionStorage', async () => {
        const mockFetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                isOpenAccess: true,
                oaStatus: 'green',
                pdfUrl: 'https://repo.edu/paper.pdf',
                license: 'cc-by',
            }),
        });

        const first = await fetchOpenAccessStatus('10.1038/s41586-020-2649-2', mockFetch);
        expect(first).toEqual({
            isOpenAccess: true,
            oaStatus: 'green',
            pdfUrl: 'https://repo.edu/paper.pdf',
            license: 'cc-by',
        });
        expect(mockFetch).toHaveBeenCalledTimes(1);

        const second = await fetchOpenAccessStatus('10.1038/s41586-020-2649-2', mockFetch);
        expect(second).toEqual(first);
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('fetchOpenAccessStatus falls back to Unpaywall API when backend endpoint fails', async () => {
        const mockFetch = vi
            .fn()
            .mockResolvedValueOnce({ ok: false, status: 500 })
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    is_oa: true,
                    oa_status: 'gold',
                    best_oa_location: {
                        url_for_pdf: 'https://journals.plos.org/paper.pdf',
                        license: 'cc-by',
                    },
                }),
            });

        const res = await fetchOpenAccessStatus('10.1371/journal.pone.0000000', mockFetch);
        expect(res).toEqual({
            isOpenAccess: true,
            oaStatus: 'gold',
            pdfUrl: 'https://journals.plos.org/paper.pdf',
            license: 'cc-by',
        });
    });

    it('fetchOpenAccessStatus returns null for empty DOI or total failure', async () => {
        expect(await fetchOpenAccessStatus('')).toBeNull();
        const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'));
        expect(await fetchOpenAccessStatus('10.1000/fail', mockFetch)).toBeNull();
    });

    it('applyOpenAccessToCard and verifyPaperOpenAccess render OA badge and PDF link', async () => {
        document.body.innerHTML = `
            <div class="paper-card">
                <div class="paper-meta-pills"></div>
                <div class="paper-card-actions"></div>
            </div>
        `;
        const card = document.querySelector('.paper-card');
        const paper = { id: 'p1', doi: '10.1000/oa1' };
        const mockFetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                isOpenAccess: true,
                oaStatus: 'gold',
                pdfUrl: 'https://example.org/free.pdf',
                license: 'cc-by',
            }),
        });

        await verifyPaperOpenAccess(paper, card, 0, mockFetch);
        expect(card.querySelector('.oa-badge')?.textContent).toContain('Open Access');
        const pdfLink = card.querySelector('.oa-pdf-badge');
        expect(pdfLink?.getAttribute('href')).toBe('https://example.org/free.pdf');
        expect(paper.downloadUrl).toBe('https://example.org/free.pdf');

        // Idempotent on second call
        applyOpenAccessToCard(paper, card, {
            isOpenAccess: true,
            oaStatus: 'gold',
            pdfUrl: 'https://example.org/free.pdf',
            license: 'cc-by',
        });
        expect(card.querySelectorAll('.oa-badge')).toHaveLength(1);
    });
});
