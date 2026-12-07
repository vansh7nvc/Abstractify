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

vi.mock('../shared/redis.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../shared/redis.js')>();
    return {
        ...actual,
        cacheGet: vi.fn(),
        cacheSet: vi.fn(),
        getSession: vi.fn(),
    };
});

vi.mock('../search/sources/crossref.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../search/sources/crossref.js')>();
    return {
        ...actual,
        resolveCrossrefDoi: vi.fn(),
    };
});

import sessionsHandler from '../sessions.js';
import retractionCheckHandler from '../retraction-check.js';
import * as redis from '../shared/redis.js';
import * as crossref from '../search/sources/crossref.js';

describe('Gate 2 Regression Tests — Backend', () => {
    const context = {} as Context;

    beforeEach(() => {
        vi.clearAllMocks();
        checkPasscodeMock.mockReturnValue(null);
    });

    it('sessions.ts: GET normalizes explicit schemaVersion: null to 1', async () => {
        vi.mocked(redis.getSession).mockResolvedValueOnce({
            id: 'legacy-null',
            schemaVersion: null as unknown as number,
            query: 'legacy query',
            papers: [],
            createdAt: '2025-01-01T00:00:00Z',
            updatedAt: '2025-01-01T00:00:00Z',
        });

        const res = await sessionsHandler(
            new Request('http://localhost/api/sessions?id=legacy-null', { method: 'GET' }),
            context,
        );
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.session.schemaVersion).toBe(1);
    });

    it('retraction-check.ts: ignores non-string entries in dois array instead of coercing objects/booleans to strings', async () => {
        const res = await retractionCheckHandler(
            new Request('http://localhost/api/retraction-check', {
                method: 'POST',
                body: JSON.stringify({ dois: [{}, true, 123, null] }),
            }),
            context,
        );
        expect(res.status).toBe(400);
        expect(crossref.resolveCrossrefDoi).not.toHaveBeenCalled();
    });
});
