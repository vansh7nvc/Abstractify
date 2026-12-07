import { Context } from '@netlify/functions';
import { checkPasscode } from './_utils.js';
import { cacheGet, cacheSet } from './shared/redis.js';
import { normalizeDoi, resolveCrossrefDoi, CrossrefDoiResult } from './search/sources/crossref.js';

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers':
        'Content-Type, Authorization, x-gemini-key, x-groq-key, x-app-passcode',
};

export const MAX_CROSSREF_CONCURRENCY = 4;
const DEFAULT_DELAY_MS = process.env.VITEST ? 0 : 60;

export interface RetractionCheckEntry {
    isRetracted: boolean;
    hasCorrections: boolean;
    type: string;
    noticeDoi: string | null;
    updatedDate: string | null;
}

function withCors(res: Response): Response {
    const headers = new Headers(res.headers);
    for (const [key, value] of Object.entries(CORS_HEADERS)) {
        headers.set(key, value);
    }
    return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers,
    });
}

function toRetractionEntry(resolved: CrossrefDoiResult | null): RetractionCheckEntry {
    return resolved
        ? {
              isRetracted: resolved.isRetracted,
              hasCorrections: resolved.hasCorrections,
              type: resolved.updateType || resolved.status,
              noticeDoi: resolved.noticeDoi || null,
              updatedDate: resolved.updatedDate || null,
          }
        : {
              isRetracted: false,
              hasCorrections: false,
              type: 'unknown',
              noticeDoi: null,
              updatedDate: null,
          };
}

export async function runWithConcurrencyLimit<T>(
    items: T[],
    worker: (item: T) => Promise<void>,
    concurrency = MAX_CROSSREF_CONCURRENCY,
    delayMs = DEFAULT_DELAY_MS,
): Promise<void> {
    if (items.length === 0) return;
    let nextIndex = 0;
    const workerCount = Math.min(Math.max(1, concurrency), items.length);

    const runWorker = async () => {
        while (nextIndex < items.length) {
            const currentIndex = nextIndex++;
            const item = items[currentIndex];
            await worker(item);
            if (delayMs > 0 && nextIndex < items.length) {
                await new Promise((resolve) => setTimeout(resolve, delayMs));
            }
        }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
}

export default async (req: Request, _context: Context) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: CORS_HEADERS });
    }

    const unauthorized = checkPasscode(req.headers);
    if (unauthorized) return withCors(unauthorized);

    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
    }

    try {
        const body = (await req.json().catch(() => ({}))) as { dois?: unknown[] };
        const rawDois = Array.isArray(body?.dois) ? body.dois : [];

        const seen = new Set<string>();
        const uniqueDois: string[] = [];
        for (const raw of rawDois) {
            if (typeof raw !== 'string') continue;
            const normalized = normalizeDoi(raw);
            if (!normalized) continue;
            const lower = normalized.toLowerCase();
            if (seen.has(lower)) continue;
            seen.add(lower);
            uniqueDois.push(normalized);
            if (uniqueDois.length >= 25) break;
        }

        if (uniqueDois.length === 0) {
            return new Response(JSON.stringify({ error: 'dois array is required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            });
        }

        const results: Record<string, RetractionCheckEntry> = {};
        const misses: string[] = [];

        // Phase 1: check Redis cache for all DOIs first
        await Promise.all(
            uniqueDois.map(async (doi) => {
                const cacheKey = `crossref:doi:${doi.toLowerCase()}`;
                let resolved: CrossrefDoiResult | null = null;
                try {
                    resolved = await cacheGet<CrossrefDoiResult>(cacheKey);
                } catch {
                    resolved = null;
                }

                if (resolved) {
                    results[doi] = toRetractionEntry(resolved);
                } else {
                    misses.push(doi);
                }
            }),
        );

        // Phase 2: resolve cache misses via throttled, fault-isolated Crossref requests
        await runWithConcurrencyLimit(misses, async (doi) => {
            const cacheKey = `crossref:doi:${doi.toLowerCase()}`;
            let resolved: CrossrefDoiResult | null = null;
            try {
                resolved = await resolveCrossrefDoi(doi);
            } catch {
                resolved = null;
            }

            if (resolved) {
                Promise.resolve(cacheSet(cacheKey, resolved, 86400)).catch(() => {});
            }

            results[doi] = toRetractionEntry(resolved);
        });

        return new Response(JSON.stringify(results), {
            headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
    } catch (error: unknown) {
        console.error('[retraction-check] Error:', error);
        const message = error instanceof Error ? error.message : 'Internal server error';
        return new Response(JSON.stringify({ error: message }), {
            status: 500,
            headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
    }
};

export const config = {
    path: '/api/retraction-check',
};
