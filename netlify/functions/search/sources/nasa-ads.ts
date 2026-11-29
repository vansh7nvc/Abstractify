/**
 * NASA ADS (Astrophysics Data System) Search Integration
 * Issue #30: Queries api.adsabs.harvard.edu/v1/search/query using NASA_ADS_TOKEN.
 * Gracefully bypasses if no token is configured.
 */

import { Paper } from '../../_utils.js';
import { sanitizeTitle } from './pubmed.js';
import { sanitizeAbstract } from './core-api.js';

export interface NasaAdsOptions {
    apiKey?: string;
    timeoutMs?: number;
}

export interface NasaAdsDoc {
    id?: string;
    bibcode?: string;
    title?: string[] | string;
    author?: string[];
    year?: string | number;
    abstract?: string;
    doi?: string[];
    citation_count?: number;
}

export interface NasaAdsResponse {
    response?: {
        numFound?: number;
        docs?: NasaAdsDoc[];
    };
}

/**
 * Parses NASA ADS response documents into Paper[].
 */
export function parseNasaAdsDocs(docs: NasaAdsDoc[]): Paper[] {
    if (!Array.isArray(docs)) return [];

    const papers: Paper[] = [];
    for (const doc of docs) {
        const rawTitle = Array.isArray(doc.title) ? doc.title[0] : doc.title;
        const title = sanitizeTitle(rawTitle || '');
        const abstract = sanitizeAbstract(doc.abstract || '');
        if (!title || abstract.length < 30) continue;

        const yearNum = doc.year ? parseInt(String(doc.year), 10) : NaN;
        const year = !isNaN(yearNum) ? yearNum : new Date().getFullYear();
        const doi = Array.isArray(doc.doi) && doc.doi.length > 0 ? doc.doi[0].trim() : undefined;
        const bibcode = doc.bibcode?.trim();

        papers.push({
            id: bibcode ? `ads:${bibcode}` : doc.id || `ads-${papers.length}`,
            title,
            authors: Array.isArray(doc.author)
                ? doc.author.map((a) => sanitizeTitle(a)).filter(Boolean)
                : [],
            year,
            abstract,
            doi,
            citations: typeof doc.citation_count === 'number' ? doc.citation_count : 0,
            primaryCategory: 'Astrophysics',
            downloadUrl: bibcode
                ? `https://ui.adsabs.harvard.edu/abs/${encodeURIComponent(bibcode)}/abstract`
                : undefined,
        });
    }

    return papers;
}

/**
 * Searches NASA ADS API. Returns [] gracefully if NASA_ADS_TOKEN is missing.
 */
export async function searchNasaAds(
    query: string,
    limit = 15,
    options: NasaAdsOptions = {},
): Promise<Paper[]> {
    if (!query || !query.trim()) return [];

    const token = (options.apiKey ?? process.env.NASA_ADS_TOKEN ?? '').trim();
    if (!token) {
        return [];
    }

    const rows = Math.min(Math.max(1, limit), 50);
    const timeoutMs = options.timeoutMs ?? 8000;
    const fields = 'id,bibcode,title,author,year,abstract,doi,citation_count';
    const url =
        `https://api.adsabs.harvard.edu/v1/search/query` +
        `?q=${encodeURIComponent(query.trim())}&fl=${fields}&rows=${rows}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: 'application/json',
            },
            signal: controller.signal,
        });

        if (!response.ok) {
            console.warn(`[NASA ADS] HTTP ${response.status} for query "${query}"`);
            return [];
        }

        const data = (await response.json()) as NasaAdsResponse;
        return parseNasaAdsDocs(data?.response?.docs || []).slice(0, limit);
    } catch (error: any) {
        if (error?.name === 'AbortError') {
            console.warn(`[NASA ADS] Request timed out after ${timeoutMs}ms`);
        } else {
            console.warn('[NASA ADS] Search failed:', error);
        }
        return [];
    } finally {
        clearTimeout(timer);
    }
}
