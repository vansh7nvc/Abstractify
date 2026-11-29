import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    searchEuropePmc,
    parseEuropePmcResponse,
    parsePmcid,
    parseEuropePmcAuthors,
    resolveEuropePmcPdfUrl,
} from '../search/sources/europe-pmc.js';
import {
    searchBiorxiv,
    fetchBiorxivByDoi,
    parseBiorxivCollection,
    parseBiorxivAuthors,
    parseBiorxivYear,
    matchesBiorxivQuery,
} from '../search/sources/biorxiv.js';

describe('Europe PMC & bioRxiv Life Sciences Search Integration (Issue #29)', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('Europe PMC Adapter', () => {
        it('parsePmcid normalizes PMCID strings', () => {
            expect(parsePmcid('PMC7654321')).toBe('PMC7654321');
            expect(parsePmcid('7654321')).toBe('PMC7654321');
            expect(parsePmcid('  pmc12345  ')).toBe('PMC12345');
            expect(parsePmcid('')).toBeUndefined();
        });

        it('parseEuropePmcAuthors prefers authorList and falls back to authorString', () => {
            expect(
                parseEuropePmcAuthors({
                    authorList: {
                        author: [
                            { fullName: 'Jane Doe' },
                            { firstName: 'John', lastName: 'Smith' },
                        ],
                    },
                }),
            ).toEqual(['Jane Doe', 'John Smith']);

            expect(
                parseEuropePmcAuthors({
                    authorString: 'Alice Johnson, Bob Lee.',
                }),
            ).toEqual(['Alice Johnson', 'Bob Lee']);
        });

        it('resolveEuropePmcPdfUrl extracts PDF link or constructs OA fallback', () => {
            expect(
                resolveEuropePmcPdfUrl(
                    {
                        fullTextUrlList: {
                            fullTextUrl: [
                                { documentStyle: 'html', url: 'https://example.org/html' },
                                { documentStyle: 'pdf', url: 'http://example.org/paper.pdf' },
                            ],
                        },
                    },
                    'PMC111',
                ),
            ).toBe('https://example.org/paper.pdf');

            expect(resolveEuropePmcPdfUrl({ isOpenAccess: 'Y' }, 'PMC222')).toBe(
                'https://europepmc.org/articles/PMC222?pdf=render',
            );
            expect(resolveEuropePmcPdfUrl({ isOpenAccess: 'N' }, 'PMC222')).toBeUndefined();
        });

        it('parseEuropePmcResponse filters short abstracts and maps fields', () => {
            const parsed = parseEuropePmcResponse({
                resultList: {
                    result: [
                        {
                            id: '12345',
                            pmid: '38000001',
                            pmcid: 'PMC9999999',
                            doi: '10.1093/nar/gkad001',
                            title: '<b>CRISPR-Cas9</b> Gene Editing Advances',
                            authorString: 'Doudna J, Charpentier E',
                            journalTitle: 'Nucleic Acids Research',
                            pubYear: '2024',
                            abstractText:
                                '<p>Comprehensive analysis of CRISPR-Cas9 gene editing specificity and off-target mitigation in human cells.</p>',
                            isOpenAccess: 'Y',
                            citedByCount: 42,
                        },
                        {
                            id: 'short',
                            title: 'Too short',
                            abstractText: 'Short.',
                        },
                    ],
                },
            });

            expect(parsed).toHaveLength(1);
            expect(parsed[0]).toMatchObject({
                id: 'PMC9999999',
                pmid: '38000001',
                pmcid: 'PMC9999999',
                doi: '10.1093/nar/gkad001',
                title: 'CRISPR-Cas9 Gene Editing Advances',
                authors: ['Doudna J', 'Charpentier E'],
                journal: 'Nucleic Acids Research',
                year: 2024,
                isOpenAccess: true,
                citations: 42,
                downloadUrl: 'https://europepmc.org/articles/PMC9999999?pdf=render',
            });
        });

        it('searchEuropePmc fetches and transforms results into Paper[]', async () => {
            const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
                ok: true,
                json: async () => ({
                    resultList: {
                        result: [
                            {
                                pmid: '123456',
                                pmcid: 'PMC123456',
                                doi: '10.1000/epmc1',
                                title: 'mRNA Vaccine Durability',
                                authorString: 'Kariko K, Weissman D',
                                journalTitle: 'Nature Medicine',
                                pubYear: '2023',
                                abstractText:
                                    'Longitudinal immune profiling demonstrates durable germinal center responses following mRNA vaccination.',
                                isOpenAccess: 'Y',
                                citedByCount: 120,
                            },
                        ],
                    },
                }),
            } as any);

            const papers = await searchEuropePmc('mRNA vaccine', 10);
            expect(mockFetch).toHaveBeenCalledTimes(1);
            expect(papers).toHaveLength(1);
            expect(papers[0]).toMatchObject({
                id: 'PMC123456',
                title: 'mRNA Vaccine Durability',
                year: 2023,
                citations: 120,
                journal: 'Nature Medicine',
                primaryCategory: 'Life Sciences',
            });
        });

        it('searchEuropePmc returns [] on HTTP error', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValue({
                ok: false,
                status: 503,
            } as any);

            const papers = await searchEuropePmc('protein folding');
            expect(papers).toEqual([]);
        });
    });

    describe('bioRxiv / medRxiv Adapter', () => {
        it('parseBiorxivAuthors splits semicolon-delimited authors', () => {
            expect(parseBiorxivAuthors('Smith, J.; Doe, A.;  ')).toEqual(['Smith, J', 'Doe, A']);
            expect(parseBiorxivAuthors('')).toEqual([]);
        });

        it('parseBiorxivYear extracts year from ISO date', () => {
            expect(parseBiorxivYear('2025-03-14')).toBe(2025);
        });

        it('parseBiorxivCollection extracts version, category, license, server, and PDF url', () => {
            const items = parseBiorxivCollection(
                [
                    {
                        doi: '10.1101/2025.01.01.000001',
                        title: 'Single-cell transcriptomics of neural organoids',
                        authors: 'Lee, S.; Patel, R.',
                        date: '2025-01-15',
                        version: '2',
                        category: 'neuroscience',
                        license: 'cc_by',
                        server: 'biorxiv',
                        abstract:
                            'We present a high-resolution single-cell atlas of human cortical organoids across developmental stages.',
                    },
                ],
                'biorxiv',
            );

            expect(items).toHaveLength(1);
            expect(items[0]).toMatchObject({
                id: 'biorxiv:10.1101/2025.01.01.000001',
                version: '2',
                category: 'neuroscience',
                license: 'cc_by',
                server: 'biorxiv',
                downloadUrl: 'https://www.biorxiv.org/content/10.1101/2025.01.01.000001v2.full.pdf',
            });
            expect(matchesBiorxivQuery(items[0], 'cortical organoids')).toBe(true);
            expect(matchesBiorxivQuery(items[0], 'quantum gravity')).toBe(false);
        });

        it('searchBiorxiv filters by date range and query tokens', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValue({
                ok: true,
                json: async () => ({
                    collection: [
                        {
                            doi: '10.1101/2025.02.01.111111',
                            title: 'AlphaFold3 multimer benchmarking',
                            authors: 'Kim, H.',
                            date: '2025-02-01',
                            version: '1',
                            category: 'bioinformatics',
                            server: 'biorxiv',
                            abstract:
                                'Systematic evaluation of protein-ligand complex prediction accuracy using AlphaFold3.',
                        },
                        {
                            doi: '10.1101/2025.02.01.222222',
                            title: 'Plant root microbiome dynamics',
                            authors: 'Garcia, M.',
                            date: '2025-02-01',
                            version: '1',
                            category: 'plant biology',
                            server: 'biorxiv',
                            abstract:
                                'Metagenomic profiling of rhizosphere bacteria under drought stress conditions.',
                        },
                    ],
                }),
            } as any);

            const papers = await searchBiorxiv('AlphaFold3 protein', 10, {
                startDate: '2025-02-01',
                endDate: '2025-02-10',
            });
            expect(papers).toHaveLength(1);
            expect(papers[0].doi).toBe('10.1101/2025.02.01.111111');
            expect(papers[0].venue).toBe('biorxiv');
        });

        it('fetchBiorxivByDoi resolves latest preprint version by DOI', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValue({
                ok: true,
                json: async () => ({
                    collection: [
                        {
                            doi: '10.1101/2024.05.05.999999',
                            title: 'Clinical trial meta-analysis',
                            authors: 'Brown, T.',
                            date: '2024-05-05',
                            version: '3',
                            category: 'epidemiology',
                            server: 'medrxiv',
                            abstract:
                                'A large-scale meta-analysis of randomized controlled trials evaluating cardiovascular outcomes.',
                        },
                    ],
                }),
            } as any);

            const paper = await fetchBiorxivByDoi(
                'https://doi.org/10.1101/2024.05.05.999999',
                'medrxiv',
            );
            expect(paper).not.toBeNull();
            expect(paper?.venue).toBe('medrxiv');
            expect(paper?.downloadUrl).toBe(
                'https://www.medrxiv.org/content/10.1101/2024.05.05.999999v3.full.pdf',
            );
        });

        it('handles empty queries, timeouts, and network failures gracefully', async () => {
            expect(await searchEuropePmc('   ')).toEqual([]);
            expect(await searchBiorxiv('   ')).toEqual([]);
            expect(await fetchBiorxivByDoi('')).toBeNull();
            expect(parseEuropePmcResponse({})).toEqual([]);
            expect(parseEuropePmcAuthors({})).toEqual([]);
            expect(parsePmcid(undefined)).toBeUndefined();
            expect(parseBiorxivYear('')).toBe(new Date().getFullYear());
            expect(parseBiorxivCollection([])).toEqual([]);

            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            vi.spyOn(globalThis, 'fetch').mockRejectedValue(abortErr);
            expect(await searchEuropePmc('test')).toEqual([]);
            expect(await searchBiorxiv('test')).toEqual([]);
            expect(await fetchBiorxivByDoi('10.1101/123')).toBeNull();

            vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 500 } as any);
            expect(await searchBiorxiv('test')).toEqual([]);
            expect(await fetchBiorxivByDoi('10.1101/123')).toBeNull();
        });
    });
});
