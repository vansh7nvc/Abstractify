/**
 * Europe PMC RESTful Web Service Search Integration
 * Issue #29: Queries the Europe PMC REST API for life sciences, biomedical,
 * and open-access full-text articles with PMCID and PDF resolution.
 */

import { Paper } from '../../_utils.js';
import { sanitizeTitle } from './pubmed.js';
import { sanitizeAbstract } from './core-api.js';

export interface EuropePmcOptions {
    timeoutMs?: number;
    resultType?: 'core' | 'lite';
}

export interface EuropePmcFullTextUrl {
    url?: string;
    documentStyle?: string;
    availability?: string;
    availabilityCode?: string;
}

export interface EuropePmcResultItem {
    id?: string;
    source?: string;
    pmid?: string;
    pmcid?: string;
    doi?: string;
    title?: string;
    authorString?: string;
    authorList?: {
        author?: Array<{ fullName?: string; firstName?: string; lastName?: string }>;
    };
    journalTitle?: string;
    journalInfo?: {
        journal?: { title?: string };
    };
    pubYear?: string | number;
    abstractText?: string;
    isOpenAccess?: string;
    citedByCount?: number;
    fullTextUrlList?: {
        fullTextUrl?: EuropePmcFullTextUrl[];
    };
}

export interface EuropePmcResponse {
    hitCount?: number;
    resultList?: {
        result?: EuropePmcResultItem[];
    };
}

export interface EuropePmcParsedItem {
    id: string;
    pmid?: string;
    pmcid?: string;
    doi?: string;
    title: string;
    authors: string[];
    journal?: string;
    year: number;
    abstract: string;
    isOpenAccess: boolean;
    citations: number;
    downloadUrl?: string;
}

/**
 * Normalizes PMCID strings (e.g., "PMC1234567").
 */
export function parsePmcid(rawPmcid?: string): string | undefined {
    if (!rawPmcid || typeof rawPmcid !== 'string') return undefined;
    const trimmed = rawPmcid.trim().toUpperCase();
    if (!trimmed) return undefined;
    return trimmed.startsWith('PMC') ? trimmed : `PMC${trimmed}`;
}

/**
 * Extracts authors from authorList or comma-separated authorString.
 */
export function parseEuropePmcAuthors(item: EuropePmcResultItem): string[] {
    if (item.authorList?.author && Array.isArray(item.authorList.author)) {
        const list = item.authorList.author
            .map((a) => {
                if (a.fullName) return sanitizeTitle(a.fullName);
                const combined = [a.firstName, a.lastName].filter(Boolean).join(' ');
                return sanitizeTitle(combined);
            })
            .filter(Boolean);
        if (list.length > 0) return list;
    }

    if (item.authorString && typeof item.authorString === 'string') {
        return item.authorString
            .split(',')
            .map((s) => sanitizeTitle(s.replace(/\.$/, '')))
            .filter(Boolean);
    }

    return [];
}

/**
 * Resolves a direct open-access PDF URL from Europe PMC metadata.
 */
export function resolveEuropePmcPdfUrl(
    item: EuropePmcResultItem,
    pmcid?: string,
): string | undefined {
    const urls = item.fullTextUrlList?.fullTextUrl;
    if (Array.isArray(urls)) {
        const pdfEntry = urls.find(
            (u) =>
                u.url &&
                (u.documentStyle?.toLowerCase() === 'pdf' ||
                    u.url.toLowerCase().endsWith('.pdf')),
        );
        if (pdfEntry?.url) {
            return pdfEntry.url.replace(/^http:\/\//i, 'https://');
        }
    }

    if (pmcid && item.isOpenAccess === 'Y') {
        return `https://europepmc.org/articles/${pmcid}?pdf=render`;
    }

    return undefined;
}

/**
 * Parses a Europe PMC JSON response into normalized intermediate items.
 */
export function parseEuropePmcResponse(data: EuropePmcResponse): EuropePmcParsedItem[] {
    const results = data?.resultList?.result;
    if (!Array.isArray(results)) return [];

    const parsed: EuropePmcParsedItem[] = [];

    for (const item of results) {
        const title = sanitizeTitle(item.title || '');
        const abstract = sanitizeAbstract(item.abstractText || '');
        if (!title || abstract.length < 30) continue;

        const pmcid = parsePmcid(item.pmcid);
        const pmid = item.pmid?.trim() || undefined;
        const doi = item.doi?.trim() || undefined;
        const yearNum = item.pubYear ? parseInt(String(item.pubYear), 10) : NaN;
        const year = !isNaN(yearNum) ? yearNum : new Date().getFullYear();
        const isOpenAccess = item.isOpenAccess === 'Y';

        parsed.push({
            id: pmcid || (pmid ? `PMID:${pmid}` : item.id || `epmc-${parsed.length}`),
            pmid,
            pmcid,
            doi,
            title,
            authors: parseEuropePmcAuthors(item),
            journal: item.journalTitle || item.journalInfo?.journal?.title || undefined,
            year,
            abstract,
            isOpenAccess,
            citations: typeof item.citedByCount === 'number' ? item.citedByCount : 0,
            downloadUrl: resolveEuropePmcPdfUrl(item, pmcid),
        });
    }

    return parsed;
}

/**
 * Searches Europe PMC REST API and returns normalized Paper[] results.
 */
export async function searchEuropePmc(
    query: string,
    limit = 15,
    options: EuropePmcOptions = {},
): Promise<Paper[]> {
    if (!query || !query.trim()) return [];

    const pageSize = Math.min(Math.max(1, limit), 50);
    const resultType = options.resultType || 'core';
    const timeoutMs = options.timeoutMs ?? 8000;

    const url =
        `https://www.ebi.ac.uk/europepmc/webservices/rest/search` +
        `?query=${encodeURIComponent(query.trim())}&format=json&pageSize=${pageSize}&resultType=${resultType}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            headers: {
                Accept: 'application/json',
                'User-Agent': 'AbstractiFy/2.0 (mailto:dev@abstractify.app)',
            },
            signal: controller.signal,
        });

        if (!response.ok) {
            console.warn(`[Europe PMC] HTTP ${response.status} for query "${query}"`);
            return [];
        }

        const data = (await response.json()) as EuropePmcResponse;
        const items = parseEuropePmcResponse(data);

        return items.slice(0, limit).map((item) => ({
            id: item.id,
            title: item.title,
            authors: item.authors,
            year: item.year,
            abstract: item.abstract,
            doi: item.doi,
            citations: item.citations,
            downloadUrl: item.downloadUrl,
            journal: item.journal,
            venue: item.journal,
            primaryCategory: 'Life Sciences',
        }));
    } catch (error: any) {
        if (error?.name === 'AbortError') {
            console.warn(`[Europe PMC] Request timed out after ${timeoutMs}ms`);
        } else {
            console.warn('[Europe PMC] Search failed:', error);
        }
        return [];
    } finally {
        clearTimeout(timer);
    }
}
