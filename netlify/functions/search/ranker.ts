/**
 * Hybrid Cross-Ranker (BM25 + Citation Velocity + Vector Similarity via RRF)
 * Issue #35: Combines lexical BM25 relevance, citation velocity, and optional
 * Gemini embedding cosine similarity using Reciprocal Rank Fusion (RRF).
 */

import { Paper } from '../_utils.js';

export interface HybridRankOptions {
    vectorScores?: Map<string, number>;
    rrfK?: number;
    weights?: {
        bm25?: number;
        citationVelocity?: number;
        vector?: number;
    };
    currentYear?: number;
}

const STOPWORDS = new Set([
    'a',
    'an',
    'and',
    'are',
    'as',
    'at',
    'be',
    'by',
    'for',
    'from',
    'has',
    'he',
    'in',
    'is',
    'it',
    'its',
    'of',
    'on',
    'or',
    'that',
    'the',
    'to',
    'was',
    'were',
    'will',
    'with',
    'we',
    'our',
    'this',
    'these',
    'using',
    'based',
]);

/**
 * Tokenizes text into normalized lowercase terms, filtering stopwords.
 */
export function tokenize(text: string): string[] {
    if (!text) return [];
    return text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

/**
 * Computes BM25 relevance scores for a query against a corpus of papers.
 * Title tokens are weighted 2x relative to abstract tokens.
 */
export function computeBm25Scores(query: string, papers: Paper[]): number[] {
    if (papers.length === 0) return [];
    const queryTerms = tokenize(query);
    if (queryTerms.length === 0) return papers.map(() => 0);

    const k1 = 1.5;
    const b = 0.75;

    const docTermFreqs: Array<Map<string, number>> = [];
    const docLengths: number[] = [];
    const docFreq = new Map<string, number>();

    let totalLength = 0;

    for (const paper of papers) {
        const titleTokens = tokenize(paper.title || '');
        const abstractTokens = tokenize(paper.abstract || '');
        const tf = new Map<string, number>();

        for (const t of titleTokens) {
            tf.set(t, (tf.get(t) || 0) + 2);
        }
        for (const t of abstractTokens) {
            tf.set(t, (tf.get(t) || 0) + 1);
        }

        const len = titleTokens.length * 2 + abstractTokens.length;
        docTermFreqs.push(tf);
        docLengths.push(len);
        totalLength += len;

        for (const term of tf.keys()) {
            docFreq.set(term, (docFreq.get(term) || 0) + 1);
        }
    }

    const avgDocLen = totalLength / Math.max(1, papers.length);
    const N = papers.length;

    return docTermFreqs.map((tf, idx) => {
        const dl = docLengths[idx];
        let score = 0;

        for (const term of queryTerms) {
            const freq = tf.get(term) || 0;
            if (freq === 0) continue;

            const df = docFreq.get(term) || 0;
            const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
            const denom = freq + k1 * (1 - b + b * (dl / Math.max(1, avgDocLen)));
            score += idf * ((freq * (k1 + 1)) / denom);
        }

        return score;
    });
}

/**
 * Computes smoothed citation velocity (citations per year since publication).
 */
export function computeCitationVelocity(
    paper: Paper,
    currentYear = new Date().getFullYear(),
): number {
    const citations = Math.max(0, paper.citations || 0);
    const year = typeof paper.year === 'number' && paper.year > 1900 ? paper.year : currentYear;
    const age = Math.max(1, currentYear - year + 1);
    return Math.log1p(citations / age);
}

/**
 * Ranks papers using Reciprocal Rank Fusion (RRF) across BM25, citation velocity,
 * and optional semantic vector similarity scores.
 */
export function rankPapersHybrid(
    query: string,
    papers: Paper[],
    options: HybridRankOptions = {},
): Paper[] {
    if (!Array.isArray(papers) || papers.length <= 1) return papers;

    const k = options.rrfK ?? 60;
    const wBm25 = options.weights?.bm25 ?? 1.0;
    const wCitation = options.weights?.citationVelocity ?? 0.6;
    const wVector = options.weights?.vector ?? 1.4;
    const currentYear = options.currentYear ?? new Date().getFullYear();

    const bm25Scores = computeBm25Scores(query, papers);
    const citationScores = papers.map((p) => computeCitationVelocity(p, currentYear));

    // Helper to convert raw score array into 1-based rank array (tied scores share the same rank)
    const toRanks = (scores: number[]): number[] => {
        const indices = scores.map((s, i) => ({ s, i }));
        indices.sort((a, b) => b.s - a.s);
        const ranks = new Array<number>(scores.length);
        for (let pos = 0; pos < indices.length; pos++) {
            if (pos > 0 && indices[pos].s === indices[pos - 1].s) {
                ranks[indices[pos].i] = ranks[indices[pos - 1].i];
            } else {
                ranks[indices[pos].i] = pos + 1;
            }
        }
        return ranks;
    };

    const bm25Ranks = toRanks(bm25Scores);
    const citationRanks = toRanks(citationScores);

    let vectorRanks: number[] | null = null;
    if (options.vectorScores && options.vectorScores.size > 0) {
        const rawVec = papers.map((p) => options.vectorScores!.get(p.id) ?? 0);
        vectorRanks = toRanks(rawVec);
    }

    const scored = papers.map((paper, idx) => {
        let rrf = wBm25 / (k + bm25Ranks[idx]) + wCitation / (k + citationRanks[idx]);

        if (vectorRanks) {
            rrf += wVector / (k + vectorRanks[idx]);
        }

        // Demote retracted papers
        if (paper.isRetracted) {
            rrf *= 0.25;
        }

        return { paper, rrf };
    });

    scored.sort((a, b) => b.rrf - a.rrf);
    return scored.map((s) => s.paper);
}
