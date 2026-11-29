import { Context } from '@netlify/functions';
import { checkPasscode, Paper, retryWithBackoff } from './_utils.js';
import { cacheGet, cacheSet } from './shared/redis.js';

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers':
        'Content-Type, Authorization, x-gemini-key, x-groq-key, x-app-passcode',
};

export interface RecommendedPaper extends Paper {
    similarityScore: number;
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 5;
const rateLimitBuckets = new Map<string, number[]>();

export function resetRecommendRateLimiter() {
    rateLimitBuckets.clear();
}

export function isRateLimited(clientKey: string, now = Date.now()): boolean {
    const timestamps = rateLimitBuckets.get(clientKey) || [];
    const recent = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
    if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
        rateLimitBuckets.set(clientKey, recent);
        return true;
    }
    recent.push(now);
    rateLimitBuckets.set(clientKey, recent);
    return false;
}

export function normalizeSemanticScholarRecommendations(
    items: any[],
    limit = 10,
): RecommendedPaper[] {
    if (!Array.isArray(items)) return [];
    return items.slice(0, limit).map((item, idx) => ({
        id: item.paperId || `rec-${idx}`,
        title: item.title || 'Untitled Publication',
        authors: Array.isArray(item.authors)
            ? item.authors.map((a: any) => a?.name).filter(Boolean)
            : [],
        year: item.year || new Date().getFullYear(),
        abstract: item.abstract || 'No abstract available.',
        doi: item.externalIds?.DOI || undefined,
        citations: typeof item.citationCount === 'number' ? item.citationCount : 0,
        downloadUrl: item.openAccessPdf?.url || undefined,
        similarityScore: Math.max(0.5, Math.round((0.98 - idx * 0.04) * 100) / 100),
    }));
}

export default async (req: Request, _context: Context) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: CORS_HEADERS });
    }

    const unauthorized = checkPasscode(req.headers);
    if (unauthorized) return unauthorized;

    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
    }

    const clientIp =
        req.headers.get('x-nf-client-connection-ip') ||
        req.headers.get('x-forwarded-for') ||
        'default';
    if (isRateLimited(clientIp)) {
        return new Response(
            JSON.stringify({
                error: 'Rate limit exceeded (max 5 recommendation requests per minute).',
            }),
            {
                status: 429,
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            },
        );
    }

    try {
        const body = (await req.json().catch(() => ({}))) as {
            paperId?: string;
            doi?: string;
            limit?: number;
        };

        const rawPaperId = (body.paperId || '').trim();
        const rawDoi = (body.doi || '').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').trim();
        const lookupId = rawPaperId || (rawDoi ? `DOI:${rawDoi}` : '');

        if (!lookupId) {
            return new Response(JSON.stringify({ error: 'paperId or doi is required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            });
        }

        const limit = Math.min(Math.max(1, Number(body.limit) || 10), 20);
        const cacheKey = `recommend:${lookupId.toLowerCase()}:${limit}`;

        try {
            const cached = await cacheGet<RecommendedPaper[]>(cacheKey);
            if (cached && cached.length > 0) {
                return new Response(JSON.stringify({ papers: cached, fromCache: true }), {
                    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
                });
            }
        } catch {
            // Continue without cache
        }

        const url =
            `https://api.semanticscholar.org/recommendations/v1/papers/forpaper/${encodeURIComponent(lookupId)}` +
            `?fields=title,authors,year,abstract,citationCount,externalIds,openAccessPdf&limit=${limit}`;

        const data = await retryWithBackoff(async () => {
            const response = await fetch(url, {
                headers: {
                    Accept: 'application/json',
                    'User-Agent': 'AbstractiFy/2.0 (mailto:dev@abstractify.app)',
                },
            });
            if (!response.ok) {
                throw new Error(`Semantic Scholar Recommendations HTTP ${response.status}`);
            }
            return (await response.json()) as { recommendedPapers?: any[] };
        }, 1);

        const papers = normalizeSemanticScholarRecommendations(
            data?.recommendedPapers || [],
            limit,
        );

        Promise.resolve(cacheSet(cacheKey, papers, 3600)).catch(() => {});

        return new Response(JSON.stringify({ papers }), {
            headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
    } catch (error: any) {
        console.error('[recommend] Error:', error);
        return new Response(
            JSON.stringify({ error: error?.message || 'Recommendation lookup failed' }),
            {
                status: 500,
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            },
        );
    }
};

export const config = {
    path: '/api/recommend',
};
