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

export interface RetractionCheckEntry {
    isRetracted: boolean;
    hasCorrections: boolean;
    type: string;
    noticeDoi: string | null;
    updatedDate: string | null;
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

    try {
        const body = (await req.json().catch(() => ({}))) as { dois?: string[] };
        const rawDois = Array.isArray(body?.dois) ? body.dois : [];
        const uniqueDois = Array.from(
            new Set(rawDois.map((d) => normalizeDoi(String(d || ''))).filter(Boolean)),
        ).slice(0, 25);

        if (uniqueDois.length === 0) {
            return new Response(JSON.stringify({ error: 'dois array is required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            });
        }

        const results: Record<string, RetractionCheckEntry> = {};

        await Promise.all(
            uniqueDois.map(async (doi) => {
                const cacheKey = `crossref:doi:${doi.toLowerCase()}`;
                let resolved: CrossrefDoiResult | null = null;
                try {
                    resolved = await cacheGet<CrossrefDoiResult>(cacheKey);
                } catch {
                    resolved = null;
                }

                if (!resolved) {
                    resolved = await resolveCrossrefDoi(doi);
                    if (resolved) {
                        Promise.resolve(cacheSet(cacheKey, resolved, 86400)).catch(() => {});
                    }
                }

                results[doi] = resolved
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
            }),
        );

        return new Response(JSON.stringify(results), {
            headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
    } catch (error: any) {
        console.error('[retraction-check] Error:', error);
        return new Response(JSON.stringify({ error: error?.message || 'Internal server error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
    }
};

export const config = {
    path: '/api/retraction-check',
};
