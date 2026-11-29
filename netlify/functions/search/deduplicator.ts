/**
 * Multi-Source Paper Deduplication Engine
 * Issue #35: Merges duplicate publications across 12+ academic APIs using
 * normalized exact DOI matching and fast Levenshtein title similarity (>= 92%)
 * within a +/- 1 year publication window.
 */

import { Paper } from '../_utils.js';
import { normalizeDoi } from './sources/crossref.js';

/**
 * Normalizes a paper title for fast comparison (lowercase, alphanumeric + spaces).
 */
export function normalizeTitle(title: string): string {
    if (!title) return '';
    return title
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Bounded Levenshtein edit distance with early exit when distance exceeds maxDist.
 * Returns maxDist + 1 if the true distance is guaranteed to exceed maxDist.
 */
export function boundedLevenshtein(a: string, b: string, maxDist: number): number {
    if (a === b) return 0;
    const lenA = a.length;
    const lenB = b.length;
    if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
    if (lenA === 0) return lenB <= maxDist ? lenB : maxDist + 1;
    if (lenB === 0) return lenA <= maxDist ? lenA : maxDist + 1;

    // Ensure b is the shorter string to minimize row memory
    if (lenA < lenB) {
        return boundedLevenshtein(b, a, maxDist);
    }

    let prev = new Int32Array(lenB + 1);
    let curr = new Int32Array(lenB + 1);

    for (let j = 0; j <= lenB; j++) {
        prev[j] = j;
    }

    for (let i = 1; i <= lenA; i++) {
        curr[0] = i;
        let rowMin = i;
        const charA = a.charCodeAt(i - 1);

        for (let j = 1; j <= lenB; j++) {
            const cost = charA === b.charCodeAt(j - 1) ? 0 : 1;
            const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
            curr[j] = val;
            if (val < rowMin) rowMin = val;
        }

        if (rowMin > maxDist) {
            return maxDist + 1;
        }

        const tmp = prev;
        prev = curr;
        curr = tmp;
    }

    return prev[lenB];
}

/**
 * Computes normalized title similarity in [0, 1] with length-ratio and bounded DP early exits.
 */
export function titleSimilarity(normA: string, normB: string, threshold = 0.92): number {
    if (!normA || !normB) return 0;
    if (normA === normB) return 1;

    const maxLen = Math.max(normA.length, normB.length);
    const minLen = Math.min(normA.length, normB.length);
    if (minLen / maxLen < threshold) return 0;

    const maxDist = Math.floor(maxLen * (1 - threshold));
    const dist = boundedLevenshtein(normA, normB, maxDist);
    if (dist > maxDist) return 0;

    return 1 - dist / maxLen;
}

/**
 * Infers a human-readable source label from a Paper's id prefix if sources[] is absent.
 */
export function inferSourceLabel(paper: Paper): string[] {
    if (Array.isArray(paper.sources) && paper.sources.length > 0) {
        return paper.sources;
    }
    const id = (paper.id || '').toLowerCase();
    if (id.startsWith('pmid:') || id.startsWith('pubmed:')) return ['PubMed'];
    if (id.startsWith('pmc')) return ['Europe PMC'];
    if (id.startsWith('arxiv:')) return ['arXiv'];
    if (id.startsWith('biorxiv:')) return ['bioRxiv'];
    if (id.startsWith('medrxiv:')) return ['medRxiv'];
    if (id.startsWith('core:')) return ['CORE'];
    if (id.startsWith('crossref:') || id.startsWith('cr:')) return ['Crossref'];
    if (id.startsWith('ads:')) return ['NASA ADS'];
    if (id.startsWith('dblp:')) return ['DBLP'];
    if (id.startsWith('doaj:')) return ['DOAJ'];
    if (id.startsWith('http://') || id.startsWith('https://')) {
        try {
            const host = new URL(paper.id).hostname.toLowerCase();
            if (host === 'openalex.org' || host.endsWith('.openalex.org')) {
                return ['OpenAlex'];
            }
        } catch {
            // Fall through to default source label
        }
    }
    return ['Semantic Scholar'];
}

function isDirectPdfUrl(url?: string): boolean {
    if (!url) return false;
    const lower = url.toLowerCase();
    return (
        lower.endsWith('.pdf') ||
        lower.includes('/pdf/') ||
        lower.includes('pdf=render') ||
        lower.includes('core.ac.uk/download')
    );
}

/**
 * Merges metadata from an incoming duplicate paper into the canonical existing paper.
 */
export function mergePaperMetadata(existing: Paper, incoming: Paper): Paper {
    existing.citations = Math.max(existing.citations || 0, incoming.citations || 0);

    if (!existing.doi && incoming.doi) {
        existing.doi = normalizeDoi(incoming.doi);
    }

    // Prefer direct PDF links over generic URLs or missing downloadUrl
    if (incoming.downloadUrl) {
        if (!existing.downloadUrl) {
            existing.downloadUrl = incoming.downloadUrl;
        } else if (!isDirectPdfUrl(existing.downloadUrl) && isDirectPdfUrl(incoming.downloadUrl)) {
            existing.downloadUrl = incoming.downloadUrl;
        }
    }

    if ((incoming.abstract || '').length > (existing.abstract || '').length) {
        existing.abstract = incoming.abstract;
    }

    if ((incoming.authors?.length || 0) > (existing.authors?.length || 0)) {
        existing.authors = incoming.authors;
    }

    if (!existing.journal && incoming.journal) existing.journal = incoming.journal;
    if (!existing.venue && incoming.venue) existing.venue = incoming.venue;
    if (!existing.publisher && incoming.publisher) existing.publisher = incoming.publisher;
    if (!existing.primaryCategory && incoming.primaryCategory) {
        existing.primaryCategory = incoming.primaryCategory;
    }

    if (incoming.isRetracted) existing.isRetracted = true;
    if (incoming.hasCorrections) existing.hasCorrections = true;

    const mergedSources = new Set<string>([
        ...inferSourceLabel(existing),
        ...inferSourceLabel(incoming),
    ]);
    existing.sources = Array.from(mergedSources);

    return existing;
}

interface IndexedEntry {
    paper: Paper;
    normTitle: string;
}

/**
 * Deduplicates an array of papers across multiple academic search sources.
 * Preserves first-seen order and merges duplicate metadata in-place on clones.
 */
export function deduplicatePapers(papers: Paper[], similarityThreshold = 0.92): Paper[] {
    if (!Array.isArray(papers) || papers.length === 0) return [];

    const result: Paper[] = [];
    const doiMap = new Map<string, IndexedEntry>();
    const exactTitleMap = new Map<string, IndexedEntry>();
    const yearBuckets = new Map<number, IndexedEntry[]>();

    for (const rawPaper of papers) {
        const cleanDoi = rawPaper.doi ? normalizeDoi(rawPaper.doi).toLowerCase() : '';
        const normTitle = normalizeTitle(rawPaper.title || '');
        const year = typeof rawPaper.year === 'number' && !isNaN(rawPaper.year) ? rawPaper.year : 0;

        // 1. Primary match: exact normalized DOI
        if (cleanDoi && doiMap.has(cleanDoi)) {
            mergePaperMetadata(doiMap.get(cleanDoi)!.paper, rawPaper);
            continue;
        }

        // 2. Fast exact normalized title match
        if (normTitle && exactTitleMap.has(normTitle)) {
            const matched = exactTitleMap.get(normTitle)!;
            if (
                year === 0 ||
                matched.paper.year === 0 ||
                Math.abs(year - matched.paper.year) <= 1
            ) {
                mergePaperMetadata(matched.paper, rawPaper);
                if (cleanDoi && !doiMap.has(cleanDoi)) {
                    doiMap.set(cleanDoi, matched);
                }
                continue;
            }
        }

        // 3. Secondary match: Levenshtein >= 92% within +/- 1 year
        let fuzzyMatch: IndexedEntry | null = null;
        if (normTitle) {
            const candidateYears = year > 0 ? [year - 1, year, year + 1, 0] : [0];
            outer: for (const bucketYear of candidateYears) {
                const bucket = yearBuckets.get(bucketYear);
                if (!bucket) continue;
                for (const candidate of bucket) {
                    if (
                        titleSimilarity(normTitle, candidate.normTitle, similarityThreshold) >=
                        similarityThreshold
                    ) {
                        fuzzyMatch = candidate;
                        break outer;
                    }
                }
            }
        }

        if (fuzzyMatch) {
            mergePaperMetadata(fuzzyMatch.paper, rawPaper);
            if (cleanDoi && !doiMap.has(cleanDoi)) {
                doiMap.set(cleanDoi, fuzzyMatch);
            }
            continue;
        }

        // New unique paper
        const cloned: Paper = {
            ...rawPaper,
            doi: cleanDoi || rawPaper.doi,
            sources: inferSourceLabel(rawPaper),
        };
        const entry: IndexedEntry = { paper: cloned, normTitle };

        result.push(cloned);
        if (cleanDoi) doiMap.set(cleanDoi, entry);
        if (normTitle) exactTitleMap.set(normTitle, entry);

        const bucket = yearBuckets.get(year) || [];
        bucket.push(entry);
        yearBuckets.set(year, bucket);
    }

    return result;
}
