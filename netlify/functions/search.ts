import { Context } from '@netlify/functions';
import {
    getApiKey,
    retryWithBackoff,
    callGeminiEmbedding,
    cosineSimilarity,
    Paper,
    checkPasscode,
} from './_utils.js';
import { cacheGet, cacheSet } from './shared/redis.js';
import { searchPubMed } from './search/sources/pubmed.js';
import { searchCoreApi } from './search/sources/core-api.js';
import { searchArxiv } from './search/sources/arxiv.js';
import { searchCrossref } from './search/sources/crossref.js';
import { searchEuropePmc } from './search/sources/europe-pmc.js';
import { searchBiorxiv } from './search/sources/biorxiv.js';
import { searchNasaAds } from './search/sources/nasa-ads.js';
import { searchDblp } from './search/sources/dblp.js';
import { searchDoaj } from './search/sources/doaj.js';
import { enrichPapersWithUnpaywall } from './search/sources/unpaywall.js';
import { deduplicatePapers } from './search/deduplicator.js';
import { rankPapersHybrid } from './search/ranker.js';

export default async (req: Request, context: Context) => {
    // Enable CORS for localhost testing if needed (though Netlify takes care of routing)
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*' } });
    }

    const unauthorized = checkPasscode(req.headers);
    if (unauthorized) return unauthorized;

    try {
        const body = (await req.json()) as { query: string };
        const query = body.query;
        if (!query) {
            return new Response(JSON.stringify({ message: 'Query parameter is required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        // Check Redis distributed cache first
        const cacheKey = `search:${query.trim().toLowerCase()}`;
        const cachedResults = await cacheGet<Paper[]>(cacheKey);
        if (cachedResults && cachedResults.length > 0) {
            return new Response(JSON.stringify({ papers: cachedResults, fromCache: true }), {
                headers: {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                },
            });
        }

        const geminiKey = getApiKey(req.headers, 'gemini');

        // 1. Fetch papers from Semantic Scholar search API
        const sScholarUrl = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=25&fields=title,authors,year,abstract,externalIds,citationCount`;

        let papers: Paper[] = [];

        try {
            const fetchPromise = retryWithBackoff(async () => {
                const response = await fetch(sScholarUrl, {
                    headers: { 'User-Agent': 'AbstractiFy Research App' },
                });
                if (!response.ok) {
                    throw new Error(`Semantic Scholar response not OK (HTTP ${response.status})`);
                }
                const data = (await response.json()) as any;
                return data.data || [];
            });

            const ssData = await fetchPromise;

            papers = ssData
                .map((item: any) => ({
                    id: item.paperId || Math.random().toString(36).substr(2, 9),
                    title: item.title || '',
                    authors: item.authors ? item.authors.map((a: any) => a.name) : [],
                    year: item.year || null,
                    abstract: item.abstract || '',
                    doi: item.externalIds ? item.externalIds.DOI : undefined,
                    citations: item.citationCount || 0,
                }))
                .filter((p: Paper) => p.abstract.length > 30); // only keep papers with abstracts
        } catch (err) {
            console.error('Semantic Scholar search error:', err);
            // Fallback to OpenAlex
            console.log('Searching OpenAlex as fallback...');
            const openAlexUrl = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per_page=15`;
            const response = await fetch(openAlexUrl);
            if (response.ok) {
                const data = (await response.json()) as any;
                papers = (data.results || [])
                    .map((item: any) => {
                        const abstractObj = item.abstract_inverted_index || {};
                        // Reconstruct abstract from inverted index
                        let abstract = '';
                        try {
                            const words: string[] = [];
                            Object.keys(abstractObj).forEach((word) => {
                                abstractObj[word].forEach((pos: number) => {
                                    words[pos] = word;
                                });
                            });
                            abstract = words.join(' ');
                        } catch (e) {
                            abstract = '';
                        }

                        return {
                            id: item.id || Math.random().toString(36).substr(2, 9),
                            title: item.display_name || '',
                            authors: item.authorships
                                ? item.authorships.map((a: any) => a.author.display_name)
                                : [],
                            year: item.publication_year || null,
                            abstract: abstract,
                            doi: item.doi ? item.doi.replace('https://doi.org/', '') : undefined,
                            citations: item.cited_by_count || 0,
                        };
                    })
                    .filter((p: Paper) => p.abstract.length > 30);
            }
        }

        // 2. Query all specialized literature repositories in parallel (Issues #25-#30)
        const sourceTasks: Array<{ name: string; promise: Promise<Paper[]> }> = [
            { name: 'PubMed', promise: searchPubMed(query, 15) },
            { name: 'CORE', promise: searchCoreApi(query, 15) },
            { name: 'arXiv', promise: searchArxiv(query, 15) },
            { name: 'Crossref', promise: searchCrossref(query, 15) },
            { name: 'Europe PMC', promise: searchEuropePmc(query, 15) },
            { name: 'bioRxiv', promise: searchBiorxiv(query, 10) },
            { name: 'NASA ADS', promise: searchNasaAds(query, 10) },
            { name: 'DBLP', promise: searchDblp(query, 10) },
            { name: 'DOAJ', promise: searchDoaj(query, 10) },
        ];

        const settled = await Promise.allSettled(sourceTasks.map((t) => t.promise));
        settled.forEach((outcome, idx) => {
            const sourceName = sourceTasks[idx].name;
            if (outcome.status === 'fulfilled' && Array.isArray(outcome.value)) {
                for (const p of outcome.value) {
                    if (!p.sources || p.sources.length === 0) {
                        p.sources = [sourceName];
                    }
                    papers.push(p);
                }
            } else if (outcome.status === 'rejected') {
                console.warn(`[Search] ${sourceName} integration error:`, outcome.reason);
            }
        });

        // 3. Deduplicate across all sources (Issue #35)
        papers = deduplicatePapers(papers);

        if (papers.length === 0) {
            return new Response(JSON.stringify({ papers: [] }), {
                headers: { 'Content-Type': 'application/json' },
            });
        }

        // 4. Hybrid Cross-Ranking with optional Gemini vector similarity (Issue #35)
        const vectorScores = new Map<string, number>();
        if (geminiKey) {
            try {
                const queryVector = await callGeminiEmbedding(query, geminiKey);
                await Promise.all(
                    papers.map(async (paper) => {
                        try {
                            const textToEmbed = `${paper.title}. ${paper.abstract}`;
                            const vector = await callGeminiEmbedding(textToEmbed, geminiKey);
                            vectorScores.set(paper.id, cosineSimilarity(queryVector, vector));
                        } catch {
                            vectorScores.set(paper.id, 0);
                        }
                    }),
                );
            } catch (err) {
                console.error('Vector embedding failed; ranking with BM25 + citations:', err);
            }
        }

        papers = rankPapersHybrid(query, papers, {
            vectorScores: vectorScores.size > 0 ? vectorScores : undefined,
        });

        // Keep top 10 papers and enrich missing PDFs via Unpaywall (Issue #31)
        const finalPapers = papers.slice(0, 10);
        await enrichPapersWithUnpaywall(finalPapers).catch((err) =>
            console.warn('[Search] Unpaywall enrichment error:', err),
        );

        // Asynchronously populate Redis cache
        cacheSet(cacheKey, finalPapers, 86400).catch((err) =>
            console.warn('[Search Cache] Failed to write to Redis:', err),
        );

        return new Response(JSON.stringify({ papers: finalPapers }), {
            headers: {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
            },
        });
    } catch (error: any) {
        console.error('Global search error handler:', error);
        return new Response(JSON.stringify({ message: error.message }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
};

export const config = {
    path: '/api/search',
};
