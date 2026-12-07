import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    normalizeDoiClient,
    chunkDois,
    getRetractionState,
    fetchRetractionBatch,
    applyRetractionStateToCard,
} from '../js/retraction-batch.js';

describe('public/js/retraction-batch.js (Phase 3)', () => {
    beforeEach(() => {
        sessionStorage.clear();
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    describe('normalizeDoiClient', () => {
        it('strips https/http doi.org, dx.doi.org, doi: prefix, slashes, and whitespace', () => {
            expect(normalizeDoiClient(' https://doi.org/10.1016/j.cell.2020.01.001/ ')).toBe(
                '10.1016/j.cell.2020.01.001',
            );
            expect(normalizeDoiClient('http://dx.doi.org/10.1038/nature12373')).toBe(
                '10.1038/nature12373',
            );
            expect(normalizeDoiClient('doi: 10.1126/science.1234567')).toBe(
                '10.1126/science.1234567',
            );
            expect(normalizeDoiClient('')).toBe('');
            expect(normalizeDoiClient(null)).toBe('');
        });
    });

    describe('chunkDois', () => {
        it('deduplicates case-insensitively while preserving first-seen casing and visible-first order', () => {
            const chunks = chunkDois([
                'https://doi.org/10.1016/ABC',
                '10.1016/abc',
                'doi:10.1038/DEF',
                '',
                '10.1038/def',
                '10.1126/XYZ',
            ]);
            expect(chunks).toEqual([['10.1016/ABC', '10.1038/DEF', '10.1126/XYZ']]);
        });

        it('splits unique DOIs into chunks of at most maxSize (default 25)', () => {
            const dois = Array.from({ length: 53 }, (_, i) => `10.1000/paper-${i}`);
            const chunks = chunkDois(dois);
            expect(chunks).toHaveLength(3);
            expect(chunks[0]).toHaveLength(25);
            expect(chunks[1]).toHaveLength(25);
            expect(chunks[2]).toHaveLength(3);
        });

        it('returns empty array for empty or non-array input', () => {
            expect(chunkDois([])).toEqual([]);
            expect(chunkDois(null)).toEqual([]);
        });
    });

    describe('getRetractionState', () => {
        it('returns the 4 explicit states accurately', () => {
            expect(
                getRetractionState(
                    { id: '1' },
                    { isRetracted: true, hasCorrections: false, type: 'retraction', noticeDoi: '10.1/n', updatedDate: '2024-01-02' },
                ),
            ).toMatchObject({
                status: 'retracted',
                label: 'Retracted',
                noticeDoi: '10.1/n',
                updatedDate: '2024-01-02',
            });

            expect(
                getRetractionState(
                    { id: '2' },
                    { isRetracted: false, hasCorrections: true, type: 'correction' },
                ),
            ).toMatchObject({
                status: 'corrected',
                label: 'Corrected',
            });

            expect(
                getRetractionState(
                    { id: '3' },
                    { isRetracted: false, hasCorrections: false, type: 'valid' },
                ),
            ).toMatchObject({
                status: 'checked-clean',
                label: 'Checked (No Notices)',
            });

            expect(
                getRetractionState(
                    { id: '4' },
                    { isRetracted: false, hasCorrections: false, type: 'unknown' },
                ),
            ).toMatchObject({
                status: 'unchecked',
                label: 'Unchecked / No DOI',
            });

            expect(getRetractionState({ id: '5' }, null)).toMatchObject({
                status: 'unchecked',
                label: 'Unchecked / No DOI',
            });
        });

        it('honors paper flags and stored _retractionEntry', () => {
            expect(getRetractionState({ isRetracted: true })).toMatchObject({ status: 'retracted' });
            expect(getRetractionState({ hasCorrections: true })).toMatchObject({ status: 'corrected' });
            expect(
                getRetractionState({ _retractionEntry: { isRetracted: false, hasCorrections: false, type: 'valid' } }),
            ).toMatchObject({ status: 'checked-clean' });
        });
    });

    describe('fetchRetractionBatch', () => {
        it('chunks > 25 DOIs, matches response keys case-insensitively, caches non-unknown entries, and updates papers', async () => {
            const papers = Array.from({ length: 27 }, (_, i) => ({
                id: `p${i}`,
                doi: i === 0 ? 'https://doi.org/10.1000/Case-0' : `10.1000/paper-${i}`,
            }));

            const fetchFn = vi
                .fn()
                .mockResolvedValueOnce({
                    ok: true,
                    json: async () => {
                        const out = {
                            '10.1000/case-0': {
                                isRetracted: true,
                                hasCorrections: false,
                                type: 'retraction',
                                noticeDoi: '10.1000/notice-0',
                                updatedDate: '2025-05-01',
                            },
                            '10.1000/paper-1': {
                                isRetracted: false,
                                hasCorrections: false,
                                type: 'unknown',
                                noticeDoi: null,
                                updatedDate: null,
                            },
                        };
                        for (let i = 2; i < 25; i++) {
                            out[`10.1000/paper-${i}`] = {
                                isRetracted: false,
                                hasCorrections: false,
                                type: 'valid',
                                noticeDoi: null,
                                updatedDate: null,
                            };
                        }
                        return out;
                    },
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: async () => ({
                        '10.1000/paper-25': {
                            isRetracted: false,
                            hasCorrections: true,
                            type: 'correction',
                            noticeDoi: '10.1000/err-25',
                            updatedDate: '2025-02-10',
                        },
                        '10.1000/paper-26': {
                            isRetracted: false,
                            hasCorrections: false,
                            type: 'valid',
                            noticeDoi: null,
                            updatedDate: null,
                        },
                    }),
                });

            const res = await fetchRetractionBatch(papers, {
                fetchFn,
                headers: { 'x-app-passcode': 'secret' },
            });

            expect(fetchFn).toHaveBeenCalledTimes(2);
            expect(fetchFn.mock.calls[0][0]).toBe('/api/retraction-check');
            expect(fetchFn.mock.calls[0][1].headers['x-app-passcode']).toBe('secret');
            expect(JSON.parse(fetchFn.mock.calls[0][1].body).dois).toHaveLength(25);
            expect(JSON.parse(fetchFn.mock.calls[1][1].body).dois).toHaveLength(2);

            expect(papers[0].isRetracted).toBe(true);
            expect(papers[0].retractionStatus).toBe('retracted');
            expect(papers[1].retractionStatus).toBe('unchecked');
            expect(papers[25].hasCorrections).toBe(true);
            expect(papers[25].retractionStatus).toBe('corrected');
            expect(papers[26].retractionStatus).toBe('checked-clean');
            expect(res['10.1000/Case-0'].isRetracted).toBe(true);

            // Non-unknown entries cached in sessionStorage; unknown NOT cached
            expect(sessionStorage.getItem('doi_retraction_10.1000/case-0')).not.toBeNull();
            expect(sessionStorage.getItem('doi_retraction_10.1000/paper-1')).toBeNull();

            // Re-running uses cache for non-unknown entries and only fetches paper-1
            const fetchFn2 = vi.fn().mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    '10.1000/paper-1': {
                        isRetracted: false,
                        hasCorrections: false,
                        type: 'valid',
                        noticeDoi: null,
                        updatedDate: null,
                    },
                }),
            });

            // Reset in-memory marker on papers[2] to verify sessionStorage hit
            delete papers[2]._retractionEntry;
            await fetchRetractionBatch(papers, { fetchFn: fetchFn2 });
            expect(fetchFn2).toHaveBeenCalledTimes(1);
            expect(JSON.parse(fetchFn2.mock.calls[0][1].body).dois).toEqual(['10.1000/paper-1']);
        });

        it('never throws on HTTP error or network rejection', async () => {
            const papers = [{ id: 'p1', doi: '10.1000/fail' }, { id: 'p2' }];
            const failingFetch = vi.fn().mockRejectedValueOnce(new Error('Network down'));
            const res = await fetchRetractionBatch(papers, { fetchFn: failingFetch });
            expect(res).toEqual({});
            expect(papers[0].retractionStatus).toBe('unchecked');
            expect(papers[1].retractionStatus).toBe('unchecked');

            const httpErrFetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 500 });
            await expect(fetchRetractionBatch(papers, { fetchFn: httpErrFetch })).resolves.toEqual({});
        });
    });

    describe('applyRetractionStateToCard', () => {
        it('updates .retraction-slot and injects .retraction-banner idempotently', () => {
            document.body.innerHTML = `
                <div class="paper-card">
                    <div class="paper-card-content">
                        <div class="paper-meta-pills">
                            <span class="retraction-slot"></span>
                        </div>
                    </div>
                </div>
            `;
            const card = document.querySelector('.paper-card');
            const paper = { id: 'p1', doi: '10.1000/ret' };

            applyRetractionStateToCard(paper, card, null);
            expect(card.querySelector('.retraction-slot').textContent).toContain('Unchecked / No DOI');
            expect(card.querySelector('.retraction-banner')).toBeNull();

            applyRetractionStateToCard(paper, card, {
                isRetracted: true,
                hasCorrections: false,
                type: 'retraction',
                noticeDoi: '10.1000/notice',
                updatedDate: '2025-01-15',
            });

            expect(card.querySelector('.retraction-slot').textContent).toContain('Retracted');
            const banner = card.querySelector('.retraction-banner');
            expect(banner).not.toBeNull();
            expect(banner.querySelector('a').getAttribute('href')).toBe(
                'https://doi.org/10.1000%2Fnotice',
            );

            // Re-applying does not duplicate badge or banner
            applyRetractionStateToCard(paper, card, paper._retractionEntry);
            expect(card.querySelectorAll('.retraction-banner')).toHaveLength(1);
            expect(card.querySelectorAll('.retraction-badge')).toHaveLength(1);
        });

        it('renders corrected and checked-clean states and creates .retraction-slot when absent', () => {
            document.body.innerHTML = `
                <div class="paper-card">
                    <div class="paper-card-content">
                        <div class="paper-meta-pills"></div>
                    </div>
                </div>
            `;
            const card = document.querySelector('.paper-card');
            const paper = { id: 'p2', doi: '10.1000/clean' };

            applyRetractionStateToCard(paper, card, {
                isRetracted: false,
                hasCorrections: true,
                type: 'correction',
            });
            expect(card.querySelector('.correction-badge').textContent).toContain('Corrected');

            const cleanPaper = { id: 'p3', doi: '10.1000/ok' };
            applyRetractionStateToCard(cleanPaper, card, {
                isRetracted: false,
                hasCorrections: false,
                type: 'valid',
            });
            expect(card.querySelector('.retraction-clean-badge').textContent).toContain(
                'Checked (No Notices)',
            );
        });
    });
});
