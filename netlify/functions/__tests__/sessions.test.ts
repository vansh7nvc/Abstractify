import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Context } from '@netlify/functions';

const { checkPasscodeMock } = vi.hoisted(() => ({
    checkPasscodeMock: vi.fn<() => Response | null>(() => null),
}));

vi.mock('../_utils.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../_utils.js')>();
    return {
        ...actual,
        checkPasscode: checkPasscodeMock,
    };
});

import sessionsHandler from '../sessions.js';
import * as redisModule from '../shared/redis.js';

function expectCorsHeaders(res: Response) {
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST, DELETE, OPTIONS');
    const allowHeaders = res.headers.get('Access-Control-Allow-Headers') || '';
    expect(allowHeaders).toContain('Content-Type');
    expect(allowHeaders).toContain('Authorization');
    expect(allowHeaders).toContain('x-gemini-key');
    expect(allowHeaders).toContain('x-groq-key');
    expect(allowHeaders).toContain('x-app-passcode');
}

describe('sessions.ts endpoint handler', () => {
    const context = {} as Context;

    beforeEach(() => {
        vi.restoreAllMocks();
        checkPasscodeMock.mockReset().mockReturnValue(null);
    });

    it('handles OPTIONS preflight requests with standardized CORS headers', async () => {
        const req = new Request('http://localhost/api/sessions', { method: 'OPTIONS' });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(200);
        expectCorsHeaders(res);
    });

    it('rejects GET without id parameter or with whitespace-only id', async () => {
        const req = new Request('http://localhost/api/sessions', { method: 'GET' });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(400);
        expectCorsHeaders(res);
        const data = await res.json();
        expect(data.error).toMatch(/Missing session id/);

        const wsReq = new Request('http://localhost/api/sessions?id=%20%20%20', { method: 'GET' });
        const wsRes = await sessionsHandler(wsReq, context);
        expect(wsRes.status).toBe(400);
        expectCorsHeaders(wsRes);
    });

    it('returns 404 when GET finds no session', async () => {
        vi.spyOn(redisModule, 'getSession').mockResolvedValueOnce(null);
        const req = new Request('http://localhost/api/sessions?id=missing-123', { method: 'GET' });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(404);
        expectCorsHeaders(res);
        const data = await res.json();
        expect(data.error).toBe('Session not found');
    });

    it('returns session data on successful GET and normalizes legacy schemaVersion to 1', async () => {
        const mockSession = {
            id: 'sess-1',
            query: 'quantum computing',
            papers: [],
            consensus: null,
            matrix: [],
            notes: '',
            createdAt: '2026-09-01T00:00:00.000Z',
            updatedAt: '2026-09-01T00:00:00.000Z',
        };
        vi.spyOn(redisModule, 'getSession').mockResolvedValueOnce(mockSession);
        const req = new Request('http://localhost/api/sessions?id=sess-1', { method: 'GET' });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(200);
        expectCorsHeaders(res);
        const data = await res.json();
        expect(data.session.id).toBe('sess-1');
        expect(data.session.query).toBe('quantum computing');
        expect(data.session.schemaVersion).toBe(1);
    });

    it('rejects POST with missing id or query', async () => {
        const req = new Request('http://localhost/api/sessions', {
            method: 'POST',
            body: JSON.stringify({ notes: 'no query or id' }),
            headers: { 'Content-Type': 'application/json' },
        });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(400);
        expectCorsHeaders(res);
        const data = await res.json();
        expect(data.error).toMatch(/Session id and query are required/);
    });

    it('rejects POST with invalid JSON, non-object JSON, or whitespace id/query', async () => {
        const invalidJson = await sessionsHandler(
            new Request('http://localhost/api/sessions', {
                method: 'POST',
                body: '{invalid',
                headers: { 'Content-Type': 'application/json' },
            }),
            context,
        );
        expect(invalidJson.status).toBe(400);
        expectCorsHeaders(invalidJson);
        expect((await invalidJson.json()).error).toBe('Request body must be valid JSON');

        for (const payload of ['null', '[]', '"text"', '42']) {
            const nonObject = await sessionsHandler(
                new Request('http://localhost/api/sessions', {
                    method: 'POST',
                    body: payload,
                    headers: { 'Content-Type': 'application/json' },
                }),
                context,
            );
            expect(nonObject.status).toBe(400);
            expectCorsHeaders(nonObject);
            expect((await nonObject.json()).error).toBe('Request body must be a JSON object');
        }

        const whitespace = await sessionsHandler(
            new Request('http://localhost/api/sessions', {
                method: 'POST',
                body: JSON.stringify({ id: '   ', query: '  ' }),
                headers: { 'Content-Type': 'application/json' },
            }),
            context,
        );
        expect(whitespace.status).toBe(400);
        expectCorsHeaders(whitespace);
    });

    it('handles POST fallback when redis is not configured (saveSession returns false)', async () => {
        vi.spyOn(redisModule, 'saveSession').mockResolvedValueOnce(false);
        const req = new Request('http://localhost/api/sessions', {
            method: 'POST',
            body: JSON.stringify({ id: 'sess-fallback', query: 'ai safety' }),
            headers: { 'Content-Type': 'application/json' },
        });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(200);
        expectCorsHeaders(res);
        const data = await res.json();
        expect(data.warning).toBeDefined();
        expect(data.session.id).toBe('sess-fallback');
        expect(data.session.schemaVersion).toBe(1);
    });

    it('returns 201 on successful POST when saved and persists sanitized schemaVersion, title, tags, and extensions', async () => {
        const saveSpy = vi.spyOn(redisModule, 'saveSession').mockResolvedValueOnce(true);
        const req = new Request('http://localhost/api/sessions', {
            method: 'POST',
            body: JSON.stringify({
                id: '  sess-persisted  ',
                query: '  deep learning  ',
                title: '  DL Survey  ',
                tags: ['  ml ', '', 123, 'transformers'],
                extensions: { canvasId: 'c1', activeNodes: 4 },
            }),
            headers: { 'Content-Type': 'application/json' },
        });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(201);
        expectCorsHeaders(res);
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.session).toMatchObject({
            schemaVersion: 1,
            id: 'sess-persisted',
            title: 'DL Survey',
            query: 'deep learning',
            tags: ['ml', 'transformers'],
            extensions: { canvasId: 'c1', activeNodes: 4 },
        });
        expect(saveSpy).toHaveBeenCalledWith(expect.objectContaining({ schemaVersion: 1 }));
    });

    it('ignores invalid non-plain-object extensions on POST', async () => {
        vi.spyOn(redisModule, 'saveSession').mockResolvedValueOnce(true);
        const req = new Request('http://localhost/api/sessions', {
            method: 'POST',
            body: JSON.stringify({
                id: 'sess-ext',
                query: 'neuroscience',
                title: '   ',
                extensions: ['not', 'an', 'object'],
            }),
            headers: { 'Content-Type': 'application/json' },
        });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(201);
        const data = await res.json();
        expect(data.session.title).toBeUndefined();
        expect(data.session.extensions).toBeUndefined();
    });

    it('rejects DELETE without id parameter or with whitespace-only id', async () => {
        const req = new Request('http://localhost/api/sessions', { method: 'DELETE' });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(400);
        expectCorsHeaders(res);
        const data = await res.json();
        expect(data.error).toMatch(/Missing session id/);

        const wsReq = new Request('http://localhost/api/sessions?id=%20', { method: 'DELETE' });
        const wsRes = await sessionsHandler(wsReq, context);
        expect(wsRes.status).toBe(400);
        expectCorsHeaders(wsRes);
    });

    it('deletes session on DELETE with trimmed id parameter', async () => {
        const deleteSpy = vi.spyOn(redisModule, 'deleteSession').mockResolvedValueOnce(true);
        const req = new Request('http://localhost/api/sessions?id=%20sess-to-delete%20', {
            method: 'DELETE',
        });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(200);
        expectCorsHeaders(res);
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.deletedId).toBe('sess-to-delete');
        expect(deleteSpy).toHaveBeenCalledWith('sess-to-delete');
    });

    it('returns 405 for unsupported HTTP methods with CORS headers', async () => {
        const req = new Request('http://localhost/api/sessions', { method: 'PATCH' });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(405);
        expectCorsHeaders(res);
    });

    it('catches and returns 500 on unexpected errors with CORS headers', async () => {
        vi.spyOn(redisModule, 'getSession').mockRejectedValueOnce(new Error('Database explosion'));
        const req = new Request('http://localhost/api/sessions?id=err-1', { method: 'GET' });
        const res = await sessionsHandler(req, context);
        expect(res.status).toBe(500);
        expectCorsHeaders(res);
        const data = await res.json();
        expect(data.error).toBe('Database explosion');
    });

    it('enforces checkPasscode and merges CORS headers on rejection', async () => {
        checkPasscodeMock.mockReturnValueOnce(
            new Response(JSON.stringify({ error: 'Passcode required' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            }),
        );
        const res = await sessionsHandler(
            new Request('http://localhost/api/sessions?id=sess-1', { method: 'GET' }),
            context,
        );
        expect(res.status).toBe(401);
        expectCorsHeaders(res);
        expect(await res.json()).toEqual({ error: 'Passcode required' });
    });
});
