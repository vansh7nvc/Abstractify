import { Context } from '@netlify/functions';
import { checkPasscode } from './_utils.js';
import { normalizeDoi } from './search/sources/crossref.js';
import { resolveUnpaywallDoi } from './search/sources/unpaywall.js';

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers':
        'Content-Type, Authorization, x-gemini-key, x-groq-key, x-app-passcode',
};

export default async (req: Request, _context: Context) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: CORS_HEADERS });
    }

    const unauthorized = checkPasscode(req.headers);
    if (unauthorized) return unauthorized;

    try {
        let rawDoi: string | null = null;

        if (req.method === 'GET') {
            const url = new URL(req.url);
            rawDoi = url.searchParams.get('doi');
        } else if (req.method === 'POST') {
            const body = (await req.json().catch(() => ({}))) as { doi?: string };
            rawDoi = body.doi || null;
        } else {
            return new Response(JSON.stringify({ error: 'Method not allowed' }), {
                status: 405,
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            });
        }

        if (!rawDoi || !rawDoi.trim()) {
            return new Response(JSON.stringify({ error: 'DOI parameter is required' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            });
        }

        const cleanDoi = normalizeDoi(rawDoi);
        if (!cleanDoi) {
            return new Response(JSON.stringify({ error: 'Invalid DOI format' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            });
        }

        const result = await resolveUnpaywallDoi(cleanDoi);
        if (!result) {
            return new Response(
                JSON.stringify({
                    doi: cleanDoi,
                    isOpenAccess: false,
                    oaStatus: 'unknown',
                    pdfUrl: null,
                    license: null,
                    version: null,
                }),
                {
                    status: 404,
                    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
                },
            );
        }

        return new Response(
            JSON.stringify({
                doi: result.doi,
                isOpenAccess: result.isOpenAccess,
                oaStatus: result.oaStatus,
                pdfUrl: result.pdfUrl || null,
                license: result.license || null,
                version: result.version || null,
            }),
            {
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            },
        );
    } catch (error: any) {
        console.error('[oa-resolver] Error:', error);
        return new Response(
            JSON.stringify({ error: error?.message || 'Internal server error' }),
            {
                status: 500,
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            },
        );
    }
};

export const config = {
    path: '/api/oa-resolver',
};
