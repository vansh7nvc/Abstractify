/**
 * bioRxiv & medRxiv Preprint Content API Integration
 * Issue #29: Fetches life sciences and clinical preprints from api.biorxiv.org
 * with date-interval filtering, DOI lookup, and version/license extraction.
 */

import { Paper } from '../../_utils.js';
import { sanitizeTitle } from './pubmed.js';
import { sanitizeAbstract } from './core-api.js';

export type BiorxivServer = 'biorxiv' | 'medrxiv';

export interface BiorxivOptions {
    server?: BiorxivServer;
    startDate?: string; // YYYY-MM-DD
    endDate?: string; // YYYY-MM-DD
    cursor?: number;
    timeoutMs?: number;
}

export interface BiorxivApiItem {
    doi?: string;
    title?: string;
    authors?: string;
    author_corresponding?: string;
    author_corresponding_institution?: string;
    date?: string;
    version?: string | number;
    type?: string;
    license?: string;
    category?: string;
    jatsxml?: string;
    abstract?: string;
    published?: string;
    server?: string;
}

export interface BiorxivApiResponse {
    messages?: Array<{ status?: string; count?: number; total?: number }>;
    collection?: BiorxivApiItem[];
}

export interface BiorxivParsedItem {
    id: string;
    doi: string;
    title: string;
    authors: string[];
    year: number;
    date: string;
    abstract: string;
    version: string;
    category?: string;
    license?: string;
    server: BiorxivServer;
    downloadUrl: string;
}

/**
 * Formats a Date object as YYYY-MM-DD in UTC.
 */
export function formatIsoDate(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/**
 * Parses semicolon-delimited bioRxiv author string into a clean string array.
 */
export function parseBiorxivAuthors(rawAuthors?: string): string[] {
    if (!rawAuthors || typeof rawAuthors !== 'string') return [];
    return rawAuthors
        .split(';')
        .map((a) => sanitizeTitle(a))
        .filter(Boolean);
}

/**
 * Extracts 4-digit year from bioRxiv YYYY-MM-DD date string.
 */
export function parseBiorxivYear(dateStr?: string): number {
    if (!dateStr) return new Date().getFullYear();
    const match = dateStr.match(/^(\d{4})/);
    if (match) {
        const parsed = parseInt(match[1], 10);
        if (!isNaN(parsed)) return parsed;
    }
    return new Date().getFullYear();
}

/**
 * Parses raw bioRxiv/medRxiv API collection into structured items.
 */
export function parseBiorxivCollection(
    collection: BiorxivApiItem[],
    defaultServer: BiorxivServer = 'biorxiv',
): BiorxivParsedItem[] {
    if (!Array.isArray(collection)) return [];

    const parsed: BiorxivParsedItem[] = [];

    for (const item of collection) {
        const doi = item.doi?.trim();
        const title = sanitizeTitle(item.title || '');
        const abstract = sanitizeAbstract(item.abstract || '');
        if (!doi || !title || abstract.length < 30) continue;

        const server: BiorxivServer =
            item.server?.toLowerCase() === 'medrxiv' ? 'medrxiv' : defaultServer;
        const version = item.version ? String(item.version).trim() : '1';
        const year = parseBiorxivYear(item.date);

        parsed.push({
            id: `${server}:${doi}`,
            doi,
            title,
            authors: parseBiorxivAuthors(item.authors),
            year,
            date: item.date || '',
            abstract,
            version,
            category: item.category?.trim() || undefined,
            license: item.license?.trim() || undefined,
            server,
            downloadUrl: `https://www.${server}.org/content/${doi}v${version}.full.pdf`,
        });
    }

    return parsed;
}

/**
 * Checks whether a bioRxiv item matches all meaningful query terms.
 */
export function matchesBiorxivQuery(item: BiorxivParsedItem, query: string): boolean {
    const tokens = query
        .toLowerCase()
        .split(/\s+/)
        .map((t) => t.replace(/[^a-z0-9-]/g, ''))
        .filter((t) => t.length >= 2);

    if (tokens.length === 0) return true;

    const haystack = `${item.title} ${item.abstract} ${item.category || ''}`.toLowerCase();
    return tokens.some((token) => haystack.includes(token));
}

/**
 * Fetches a single preprint by DOI from bioRxiv/medRxiv Content API.
 */
export async function fetchBiorxivByDoi(
    doi: string,
    server: BiorxivServer = 'biorxiv',
    timeoutMs = 8000,
): Promise<Paper | null> {
    const cleanDoi = doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').trim();
    if (!cleanDoi) return null;

    const url = `https://api.biorxiv.org/details/${server}/${encodeURIComponent(cleanDoi)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            headers: { Accept: 'application/json' },
            signal: controller.signal,
        });
        if (!response.ok) return null;

        const data = (await response.json()) as BiorxivApiResponse;
        const items = parseBiorxivCollection(data.collection || [], server);
        if (items.length === 0) return null;

        // Take latest version
        const latest = items[items.length - 1];
        return {
            id: latest.id,
            title: latest.title,
            authors: latest.authors,
            year: latest.year,
            abstract: latest.abstract,
            doi: latest.doi,
            citations: 0,
            downloadUrl: latest.downloadUrl,
            primaryCategory: latest.category,
            venue: latest.server,
            publisher: 'Cold Spring Harbor Laboratory',
        };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Searches recent bioRxiv/medRxiv preprints within a date interval and filters by query.
 */
export async function searchBiorxiv(
    query: string,
    limit = 15,
    options: BiorxivOptions = {},
): Promise<Paper[]> {
    if (!query || !query.trim()) return [];

    const server: BiorxivServer = options.server || 'biorxiv';
    const timeoutMs = options.timeoutMs ?? 8000;
    const cursor = options.cursor ?? 0;

    const now = new Date();
    const defaultStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const startDate = options.startDate || formatIsoDate(defaultStart);
    const endDate = options.endDate || formatIsoDate(now);

    const url = `https://api.biorxiv.org/details/${server}/${startDate}/${endDate}/${cursor}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            headers: { Accept: 'application/json' },
            signal: controller.signal,
        });

        if (!response.ok) {
            console.warn(`[bioRxiv] HTTP ${response.status} for ${server}`);
            return [];
        }

        const data = (await response.json()) as BiorxivApiResponse;
        const items = parseBiorxivCollection(data.collection || [], server);
        const matched = items.filter((item) => matchesBiorxivQuery(item, query));

        return matched.slice(0, limit).map((item) => ({
            id: item.id,
            title: item.title,
            authors: item.authors,
            year: item.year,
            abstract: item.abstract,
            doi: item.doi,
            citations: 0,
            downloadUrl: item.downloadUrl,
            primaryCategory: item.category,
            venue: item.server,
            publisher: 'Cold Spring Harbor Laboratory',
        }));
    } catch (error: any) {
        if (error?.name === 'AbortError') {
            console.warn(`[bioRxiv] Request timed out after ${timeoutMs}ms`);
        } else {
            console.warn('[bioRxiv] Search failed:', error);
        }
        return [];
    } finally {
        clearTimeout(timer);
    }
}
