/**
 * DOAJ (Directory of Open Access Journals) Search Integration
 * Issue #30: Queries doaj.org/api/v2/search/articles for peer-reviewed,
 * quality-controlled open-access journal articles with CC licensing tags.
 */

import { Paper } from '../../_utils.js';
import { sanitizeTitle } from './pubmed.js';
import { sanitizeAbstract } from './core-api.js';

export interface DoajOptions {
    timeoutMs?: number;
}

export interface DoajBibjson {
    title?: string;
    abstract?: string;
    year?: string | number;
    author?: Array<{ name?: string }>;
    identifier?: Array<{ type?: string; id?: string }>;
    journal?: {
        title?: string;
        publisher?: string;
        license?: Array<{ type?: string; url?: string }>;
    };
    link?: Array<{ type?: string; url?: string; content_type?: string }>;
}

export interface DoajResultItem {
    id?: string;
    bibjson?: DoajBibjson;
}

export interface DoajResponse {
    total?: number;
    results?: DoajResultItem[];
}

/**
 * Extracts DOI from DOAJ bibjson.identifier array.
 */
export function extractDoajDoi(bibjson?: DoajBibjson): string | undefined {
    const ids = bibjson?.identifier;
    if (!Array.isArray(ids)) return undefined;
    const doiEntry = ids.find((i) => i.type?.toLowerCase() === 'doi' && i.id);
    return doiEntry?.id
        ?.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
        .trim();
}

/**
 * Extracts full-text URL (preferring PDF) from DOAJ bibjson.link array.
 */
export function extractDoajFullTextUrl(bibjson?: DoajBibjson): string | undefined {
    const links = bibjson?.link;
    if (!Array.isArray(links)) return undefined;

    const pdfLink = links.find(
        (l) =>
            l.url &&
            (l.content_type?.toLowerCase().includes('pdf') ||
                l.url.toLowerCase().endsWith('.pdf')),
    );
    if (pdfLink?.url) return pdfLink.url;

    const fulltextLink = links.find((l) => l.type?.toLowerCase() === 'fulltext' && l.url);
    return fulltextLink?.url;
}

/**
 * Parses DOAJ v2 API response into Paper[].
 */
export function parseDoajResponse(data: DoajResponse): Paper[] {
    const results = data?.results;
    if (!Array.isArray(results)) return [];

    const papers: Paper[] = [];
    for (const item of results) {
        const bib = item.bibjson;
        if (!bib) continue;

        const title = sanitizeTitle(bib.title || '');
        const abstract = sanitizeAbstract(bib.abstract || '');
        if (!title || abstract.length < 30) continue;

        const yearNum = bib.year ? parseInt(String(bib.year), 10) : NaN;
        const year = !isNaN(yearNum) ? yearNum : new Date().getFullYear();
        const licenseType = bib.journal?.license?.[0]?.type;

        papers.push({
            id: item.id ? `doaj:${item.id}` : `doaj-${papers.length}`,
            title,
            authors: Array.isArray(bib.author)
                ? bib.author.map((a) => sanitizeTitle(a.name || '')).filter(Boolean)
                : [],
            year,
            abstract,
            doi: extractDoajDoi(bib),
            citations: 0,
            journal: bib.journal?.title,
            venue: bib.journal?.title,
            publisher: bib.journal?.publisher,
            primaryCategory: licenseType ? `Open Access (${licenseType})` : 'Open Access',
            downloadUrl: extractDoajFullTextUrl(bib),
        });
    }

    return papers;
}

/**
 * Searches DOAJ v2 API for peer-reviewed open-access articles.
 */
export async function searchDoaj(
    query: string,
    limit = 15,
    options: DoajOptions = {},
): Promise<Paper[]> {
    if (!query || !query.trim()) return [];

    const pageSize = Math.min(Math.max(1, limit), 50);
    const timeoutMs = options.timeoutMs ?? 8000;
    const url = `https://doaj.org/api/v2/search/articles/${encodeURIComponent(query.trim())}?pageSize=${pageSize}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            headers: { Accept: 'application/json' },
            signal: controller.signal,
        });

        if (!response.ok) {
            console.warn(`[DOAJ] HTTP ${response.status} for query "${query}"`);
            return [];
        }

        const data = (await response.json()) as DoajResponse;
        return parseDoajResponse(data).slice(0, limit);
    } catch (error: any) {
        if (error?.name === 'AbortError') {
            console.warn(`[DOAJ] Request timed out after ${timeoutMs}ms`);
        } else {
            console.warn('[DOAJ] Search failed:', error);
        }
        return [];
    } finally {
        clearTimeout(timer);
    }
}
