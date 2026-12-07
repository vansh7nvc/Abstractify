import { Context } from '@netlify/functions';
import { checkPasscode } from './_utils.js';
import { saveSession, getSession, deleteSession, ResearchSession } from './shared/redis.js';

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
        'Content-Type, Authorization, x-gemini-key, x-groq-key, x-app-passcode',
};

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            'Content-Type': 'application/json',
            ...CORS_HEADERS,
        },
    });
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

export default async (req: Request, _context: Context) => {
    // Enable CORS for frontend requests
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: CORS_HEADERS });
    }

    const unauthorized = checkPasscode(req.headers);
    if (unauthorized) return withCors(unauthorized);

    const url = new URL(req.url);

    try {
        // GET /api/sessions?id={sessionId}
        if (req.method === 'GET') {
            const id = url.searchParams.get('id')?.trim();
            if (!id) {
                return jsonResponse({ error: 'Missing session id query parameter' }, 400);
            }

            const session = await getSession(id);
            if (!session) {
                return jsonResponse({ error: 'Session not found' }, 404);
            }

            return jsonResponse({
                session: {
                    ...session,
                    schemaVersion:
                        typeof session.schemaVersion === 'number' &&
                        Number.isFinite(session.schemaVersion) &&
                        session.schemaVersion > 0
                            ? session.schemaVersion
                            : 1,
                },
            });
        }

        // POST /api/sessions
        if (req.method === 'POST') {
            let parsedBody: unknown;
            try {
                parsedBody = await req.json();
            } catch {
                return jsonResponse({ error: 'Request body must be valid JSON' }, 400);
            }

            if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
                return jsonResponse({ error: 'Request body must be a JSON object' }, 400);
            }

            const body = parsedBody as Partial<ResearchSession>;
            const id = typeof body.id === 'string' ? body.id.trim() : '';
            const query = typeof body.query === 'string' ? body.query.trim() : '';
            if (!id || !query) {
                return jsonResponse({ error: 'Session id and query are required' }, 400);
            }

            const title =
                typeof body.title === 'string' && body.title.trim().length > 0
                    ? body.title.trim()
                    : undefined;
            const tags = Array.isArray(body.tags)
                ? body.tags
                      .filter((t): t is string => typeof t === 'string')
                      .map((t) => t.trim())
                      .filter(Boolean)
                : undefined;
            const extensions =
                body.extensions &&
                typeof body.extensions === 'object' &&
                !Array.isArray(body.extensions)
                    ? (body.extensions as Record<string, unknown>)
                    : undefined;

            const sessionData: ResearchSession = {
                schemaVersion: 1,
                id,
                ...(title !== undefined ? { title } : {}),
                query,
                ...(tags !== undefined ? { tags } : {}),
                papers: Array.isArray(body.papers) ? body.papers : [],
                consensus: body.consensus ?? null,
                matrix: Array.isArray(body.matrix) ? body.matrix : [],
                notes: typeof body.notes === 'string' ? body.notes : '',
                ...(extensions !== undefined ? { extensions } : {}),
                createdAt:
                    typeof body.createdAt === 'string' && body.createdAt.trim()
                        ? body.createdAt
                        : new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };

            const saved = await saveSession(sessionData);
            if (!saved) {
                return jsonResponse(
                    {
                        warning:
                            'Redis not configured or write failed, session not persisted server-side',
                        session: sessionData,
                    },
                    200,
                );
            }

            return jsonResponse({ success: true, session: sessionData }, 201);
        }

        // DELETE /api/sessions?id={sessionId}
        if (req.method === 'DELETE') {
            const id = url.searchParams.get('id')?.trim();
            if (!id) {
                return jsonResponse({ error: 'Missing session id query parameter' }, 400);
            }

            await deleteSession(id);
            return jsonResponse({ success: true, deletedId: id }, 200);
        }

        return jsonResponse({ error: `Method ${req.method} not allowed` }, 405);
    } catch (error: unknown) {
        console.error('[Sessions API] Error:', error);
        const message = error instanceof Error ? error.message : 'Internal server error';
        return jsonResponse({ error: message }, 500);
    }
};

export const config = {
    path: '/api/sessions',
};
