import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { searchNasaAds, parseNasaAdsDocs } from '../search/sources/nasa-ads.js';
import {
    searchDblp,
    parseDblpResponse,
    parseDblpAuthors,
    classifyDblpPublicationType,
} from '../search/sources/dblp.js';
import {
    searchDoaj,
    parseDoajResponse,
    extractDoajDoi,
    extractDoajFullTextUrl,
} from '../search/sources/doaj.js';

describe('Specialized Domain Search Integrations: NASA ADS, DBLP, DOAJ (Issue #30)', () => {
    const originalEnv = process.env;

    beforeEach(() => {
        vi.resetModules();
        process.env = { ...originalEnv };
    });

    afterEach(() => {
        process.env = originalEnv;
        vi.restoreAllMocks();
    });

    describe('NASA ADS Adapter', () => {
        it('gracefully returns [] when NASA_ADS_TOKEN is missing', async () => {
            delete process.env.NASA_ADS_TOKEN;
            const fetchSpy = vi.spyOn(globalThis, 'fetch');
            const papers = await searchNasaAds('exoplanet atmosphere');
            expect(papers).toEqual([]);
            expect(fetchSpy).not.toHaveBeenCalled();
        });

        it('sends Bearer authorization header and parses ADS docs', async () => {
            process.env.NASA_ADS_TOKEN = 'test-ads-token-123';
            const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
                ok: true,
                json: async () => ({
                    response: {
                        docs: [
                            {
                                id: '1',
                                bibcode: '2024ApJ...900..100A',
                                title: ['JWST Transmission Spectroscopy of Exoplanets'],
                                author: ['Alderson, L.', 'Wakeford, H.'],
                                year: '2024',
                                abstract:
                                    'We report JWST NIRSpec transmission spectra revealing carbon dioxide and methane absorption features.',
                                doi: ['10.3847/1538-4357/ad0001'],
                                citation_count: 34,
                            },
                        ],
                    },
                }),
            } as any);

            const papers = await searchNasaAds('JWST exoplanet', 5);
            expect(fetchSpy).toHaveBeenCalledTimes(1);
            const [, init] = fetchSpy.mock.calls[0];
            expect((init as RequestInit).headers).toMatchObject({
                Authorization: 'Bearer test-ads-token-123',
            });
            expect(papers).toHaveLength(1);
            expect(papers[0]).toMatchObject({
                id: 'ads:2024ApJ...900..100A',
                title: 'JWST Transmission Spectroscopy of Exoplanets',
                year: 2024,
                citations: 34,
                doi: '10.3847/1538-4357/ad0001',
                primaryCategory: 'Astrophysics',
            });
        });

        it('parseNasaAdsDocs skips docs without sufficient abstract', () => {
            expect(parseNasaAdsDocs([{ title: ['No Abstract'], abstract: 'short' }])).toEqual([]);
        });
    });

    describe('DBLP Adapter', () => {
        it('classifyDblpPublicationType distinguishes Conferences, Journals, and Preprints', () => {
            expect(classifyDblpPublicationType('Conference and Workshop Papers')).toBe(
                'Conference',
            );
            expect(classifyDblpPublicationType('Journal Articles')).toBe('Journal');
            expect(classifyDblpPublicationType('Informal and Other Publications')).toBe('Preprint');
            expect(classifyDblpPublicationType('Books and Theses')).toBe('Other');
        });

        it('parseDblpAuthors handles single object, array, and string forms', () => {
            expect(parseDblpAuthors({ authors: { author: { text: 'Leslie Lamport' } } })).toEqual([
                'Leslie Lamport',
            ]);
            expect(
                parseDblpAuthors({
                    authors: { author: [{ text: 'Barbara Liskov' }, { text: 'Jeannette Wing' }] },
                }),
            ).toEqual(['Barbara Liskov', 'Jeannette Wing']);
        });

        it('parseDblpResponse & searchDblp transform DBLP hits into Paper[]', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValue({
                ok: true,
                json: async () => ({
                    result: {
                        hits: {
                            hit: [
                                {
                                    '@id': 'hit-1',
                                    info: {
                                        title: 'Raft Consensus Algorithm.',
                                        authors: {
                                            author: [
                                                { text: 'Diego Ongaro' },
                                                { text: 'John K. Ousterhout' },
                                            ],
                                        },
                                        venue: 'USENIX ATC',
                                        year: '2014',
                                        type: 'Conference and Workshop Papers',
                                        doi: '10.5555/2643634.2643666',
                                        ee: 'https://www.usenix.org/raft.pdf',
                                        key: 'conf/usenix/OngaroO14',
                                    },
                                },
                            ],
                        },
                    },
                }),
            } as any);

            const papers = await searchDblp('Raft consensus', 10);
            expect(papers).toHaveLength(1);
            expect(papers[0]).toMatchObject({
                id: 'dblp:conf/usenix/OngaroO14',
                title: 'Raft Consensus Algorithm',
                venue: 'USENIX ATC',
                year: 2014,
                primaryCategory: 'Computer Science (Conference)',
                downloadUrl: 'https://www.usenix.org/raft.pdf',
            });
            expect(parseDblpResponse({})).toEqual([]);
        });
    });

    describe('DOAJ Adapter', () => {
        it('extractDoajDoi and extractDoajFullTextUrl parse bibjson fields', () => {
            const bib = {
                identifier: [
                    { type: 'issn', id: '1234-5678' },
                    { type: 'doi', id: 'https://doi.org/10.3390/data1' },
                ],
                link: [
                    {
                        type: 'fulltext',
                        url: 'https://mdpi.com/article.html',
                        content_type: 'text/html',
                    },
                    {
                        type: 'fulltext',
                        url: 'https://mdpi.com/article.pdf',
                        content_type: 'application/pdf',
                    },
                ],
            };
            expect(extractDoajDoi(bib)).toBe('10.3390/data1');
            expect(extractDoajFullTextUrl(bib)).toBe('https://mdpi.com/article.pdf');
        });

        it('searchDoaj parses quality-controlled open-access articles with CC licensing', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValue({
                ok: true,
                json: async () => ({
                    results: [
                        {
                            id: 'doaj-123',
                            bibjson: {
                                title: 'Open Access Publishing Trends',
                                abstract:
                                    'An empirical study of Creative Commons licensing adoption across peer-reviewed open-access journals.',
                                year: '2023',
                                author: [{ name: 'Maria Rossi' }],
                                identifier: [{ type: 'doi', id: '10.1234/doaj.2023.1' }],
                                journal: {
                                    title: 'Journal of Open Science',
                                    publisher: 'Open Press',
                                    license: [{ type: 'CC BY' }],
                                },
                                link: [
                                    { type: 'fulltext', url: 'https://openpress.org/paper.pdf' },
                                ],
                            },
                        },
                    ],
                }),
            } as any);

            const papers = await searchDoaj('open access');
            expect(papers).toHaveLength(1);
            expect(papers[0]).toMatchObject({
                id: 'doaj:doaj-123',
                doi: '10.1234/doaj.2023.1',
                journal: 'Journal of Open Science',
                publisher: 'Open Press',
                primaryCategory: 'Open Access (CC BY)',
                downloadUrl: 'https://openpress.org/paper.pdf',
            });
            expect(parseDoajResponse({})).toEqual([]);
        });

        it('covers empty queries, HTTP errors, timeouts, and missing optional fields across all three adapters', async () => {
            expect(await searchNasaAds('  ')).toEqual([]);
            expect(await searchDblp('  ')).toEqual([]);
            expect(await searchDoaj('  ')).toEqual([]);

            expect(extractDoajDoi(undefined)).toBeUndefined();
            expect(extractDoajFullTextUrl(undefined)).toBeUndefined();
            expect(
                extractDoajFullTextUrl({
                    link: [{ type: 'fulltext', url: 'https://example.org/html' }],
                }),
            ).toBe('https://example.org/html');

            expect(parseDblpAuthors({})).toEqual([]);
            expect(parseDblpAuthors({ authors: { author: 'Single String Author' } })).toEqual([
                'Single String Author',
            ]);
            expect(
                parseDblpResponse({
                    result: {
                        hits: {
                            hit: [
                                {},
                                {
                                    info: {
                                        title: 'Journal Paper',
                                        venue: ['IEEE TSE'],
                                        type: 'Journal Articles',
                                        ee: ['https://example.org/article'],
                                    },
                                },
                            ],
                        },
                    },
                }),
            ).toHaveLength(1);

            expect(
                parseNasaAdsDocs([
                    {
                        title: 'String Title',
                        abstract:
                            'Sufficiently long astrophysics abstract without bibcode, year, or doi.',
                    },
                ]),
            ).toHaveLength(1);

            expect(
                parseDoajResponse({
                    results: [
                        {},
                        { bibjson: { title: 'Short', abstract: 'Too short' } },
                        {
                            bibjson: {
                                title: 'Valid Open Access Paper Without Year or License',
                                abstract:
                                    'A sufficiently long abstract describing open-access peer-reviewed methodology.',
                            },
                        },
                    ],
                }),
            ).toHaveLength(1);

            process.env.NASA_ADS_TOKEN = 'tok';
            vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 500 } as any);
            expect(await searchNasaAds('stars')).toEqual([]);
            expect(await searchDblp('compilers')).toEqual([]);
            expect(await searchDoaj('biology')).toEqual([]);

            const abortErr = new Error('Timeout');
            abortErr.name = 'AbortError';
            vi.spyOn(globalThis, 'fetch').mockRejectedValue(abortErr);
            expect(await searchNasaAds('stars')).toEqual([]);
            expect(await searchDblp('compilers')).toEqual([]);
            expect(await searchDoaj('biology')).toEqual([]);

            vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network down'));
            expect(await searchNasaAds('stars')).toEqual([]);
            expect(await searchDblp('compilers')).toEqual([]);
            expect(await searchDoaj('biology')).toEqual([]);
        });
    });
});
