/**
 * DBLP Computer Science Bibliography Search Integration
 * Issue #30: Queries dblp.org/search/publ/api (no API key required)
 * and classifies publication types (conferences vs journals).
 */

import { Paper } from '../../_utils.js';
import { sanitizeTitle } from './pubmed.js';

export interface DblpOptions {
    timeoutMs?: number;
}

export interface DblpAuthorEntry {
    text?: string;
    '@pid'?: string;
}

export interface DblpHitInfo {
    title?: string;
    venue?: string | string[];
    year?: string | number;
    type?: string;
    doi?: string;
    ee?: string | string[];
    url?: string;
    key?: string;
    authors?: {
        author?: DblpAuthorEntry | DblpAuthorEntry[] | string;
    };
}

export interface DblpResponse {
    result?: {
        hits?: {
            hit?: Array<{ '@id'?: string; info?: DblpHitInfo }>;
        };
    };
}

/**
 * Normalizes DBLP author field (single object, array, or string) into string[].
 */
export function parseDblpAuthors(info: DblpHitInfo): string[] {
    const raw = info.authors?.author;
    if (!raw) return [];
    if (typeof raw === 'string') return [sanitizeTitle(raw)].filter(Boolean);

    const list = Array.isArray(raw) ? raw : [raw];
    return list
        .map((a) => (typeof a === 'string' ? sanitizeTitle(a) : sanitizeTitle(a?.text || '')))
        .filter(Boolean);
}

/**
 * Classifies DBLP publication type into normalized category label.
 */
export function classifyDblpPublicationType(
    rawType?: string,
): 'Conference' | 'Journal' | 'Preprint' | 'Other' {
    const t = (rawType || '').toLowerCase();
    if (t.includes('conference') || t.includes('workshop') || t.includes('proceedings')) {
        return 'Conference';
    }
    if (t.includes('journal') || t.includes('article')) {
        return 'Journal';
    }
    if (t.includes('informal') || t.includes('preprint') || t.includes('corr')) {
        return 'Preprint';
    }
    return 'Other';
}

/**
 * Parses DBLP JSON response into Paper[].
 */
export function parseDblpResponse(data: DblpResponse): Paper[] {
    const hits = data?.result?.hits?.hit;
    if (!Array.isArray(hits)) return [];

    const papers: Paper[] = [];
    for (const hit of hits) {
        const info = hit?.info;
        if (!info) continue;

        const title = sanitizeTitle((info.title || '').replace(/\.$/, ''));
        if (!title) continue;

        const venueRaw = Array.isArray(info.venue) ? info.venue[0] : info.venue;
        const venue = venueRaw ? sanitizeTitle(venueRaw) : undefined;
        const yearNum = info.year ? parseInt(String(info.year), 10) : NaN;
        const year = !isNaN(yearNum) ? yearNum : new Date().getFullYear();
        const pubKind = classifyDblpPublicationType(info.type);
        const eeRaw = Array.isArray(info.ee) ? info.ee[0] : info.ee;
        const doi = info.doi?.trim() || undefined;

        const abstract = `${title}. Published in ${venue || 'DBLP'} (${year}) [${pubKind}].`;

        papers.push({
            id: info.key ? `dblp:${info.key}` : hit['@id'] || `dblp-${papers.length}`,
            title,
            authors: parseDblpAuthors(info),
            year,
            abstract,
            doi,
            citations: 0,
            venue,
            journal: pubKind === 'Journal' ? venue : undefined,
            primaryCategory: `Computer Science (${pubKind})`,
            downloadUrl: eeRaw && eeRaw.toLowerCase().endsWith('.pdf') ? eeRaw : undefined,
        });
    }

    return papers;
}

/**
 * Searches DBLP Computer Science Bibliography API.
 */
export async function searchDblp(
    query: string,
    limit = 15,
    options: DblpOptions = {},
): Promise<Paper[]> {
    if (!query || !query.trim()) return [];

    const h = Math.min(Math.max(1, limit), 50);
    const timeoutMs = options.timeoutMs ?? 8000;
    const url = `https://dblp.org/search/publ/api?q=${encodeURIComponent(query.trim())}&format=json&h=${h}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            headers: { Accept: 'application/json' },
            signal: controller.signal,
        });

        if (!response.ok) {
            console.warn(`[DBLP] HTTP ${response.status} for query "${query}"`);
            return [];
        }

        const data = (await response.json()) as DblpResponse;
        return parseDblpResponse(data).slice(0, limit);
    } catch (error: any) {
        if (error?.name === 'AbortError') {
            console.warn(`[DBLP] Request timed out after ${timeoutMs}ms`);
        } else {
            console.warn('[DBLP] Search failed:', error);
        }
        return [];
    } finally {
        clearTimeout(timer);
    }
}
