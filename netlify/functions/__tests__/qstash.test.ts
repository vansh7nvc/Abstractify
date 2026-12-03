import { createHash, createHmac } from 'node:crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../shared/redis.js', () => ({
    cacheGet: vi.fn(),
    cacheSet: vi.fn(),
}));

import { publishTask, verifySignature } from '../shared/queue.js';
import workerHandler from '../tasks-worker.js';
import * as redis from '../shared/redis.js';

function signTestJwt(body: string, secret: string, expOffsetSec = 300): string {
    const b64url = (buf: Buffer | string) =>
        Buffer.from(buf)
            .toString('base64')
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '');

    const bodyHash = b64url(createHash('sha256').update(body).digest());
    const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = b64url(
        JSON.stringify({
            iss: 'Upstash',
            exp: Math.floor(Date.now() / 1000) + expOffsetSec,
            body: bodyHash,
        }),
    );
    const sig = b64url(createHmac('sha256', secret).update(`${header}.${payload}`).digest());
    return `${header}.${payload}.${sig}`;
}

describe('Upstash QStash Async Task Queue (Issue #24)', () => {
    const originalEnv = process.env;

    beforeEach(() => {
        vi.clearAllMocks();
        process.env = { ...originalEnv };
    });

    afterEach(() => {
        process.env = originalEnv;
        vi.restoreAllMocks();
    });

    it('publishTask dispatches payload with Bearer token and optional delay', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
            ok: true,
            json: async () => ({ messageId: 'msg_123' }),
        } as any);

        const id = await publishTask(
            'https://app.example.com/api/tasks/worker',
            { taskId: 't1', type: 'BATCH_CONSENSUS', data: {} },
            15,
            { token: 'qstash_tok' },
        );

        expect(id).toBe('msg_123');
        expect(fetchSpy).toHaveBeenCalledWith(
            'https://qstash.upstash.io/v2/publish/https://app.example.com/api/tasks/worker',
            expect.objectContaining({
                method: 'POST',
                headers: expect.objectContaining({
                    Authorization: 'Bearer qstash_tok',
                    'Upstash-Delay': '15s',
                }),
            }),
        );
    });

    it('publishTask throws when QSTASH_TOKEN is missing or HTTP fails', async () => {
        delete process.env.QSTASH_TOKEN;
        await expect(publishTask('https://x.com', {})).rejects.toThrow('QSTASH_TOKEN');

        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
            ok: false,
            status: 502,
            text: async () => 'Bad Gateway',
        } as any);
        await expect(publishTask('https://x.com', {}, undefined, { token: 'tok' })).rejects.toThrow(
            'HTTP 502',
        );
    });

    it('verifySignature validates current/next signing keys, expiration, and body hash', async () => {
        const body = JSON.stringify({ taskId: 't1', type: 'BATCH_CONSENSUS' });
        const sigCurrent = signTestJwt(body, 'current-secret');
        const sigNext = signTestJwt(body, 'next-secret');
        const sigExpired = signTestJwt(body, 'current-secret', -60);

        expect(
            await verifySignature(sigCurrent, body, {
                currentSigningKey: 'current-secret',
                nextSigningKey: 'next-secret',
            }),
        ).toBe(true);

        expect(
            await verifySignature(sigNext, body, {
                currentSigningKey: 'current-secret',
                nextSigningKey: 'next-secret',
            }),
        ).toBe(true);

        expect(
            await verifySignature(sigExpired, body, { currentSigningKey: 'current-secret' }),
        ).toBe(false);

        expect(
            await verifySignature(sigCurrent, '{"tampered":true}', {
                currentSigningKey: 'current-secret',
            }),
        ).toBe(false);
    });

    it('tasks-worker verifies signature, executes tasks, and supports GET polling', async () => {
        process.env.QSTASH_CURRENT_SIGNING_KEY = 'worker-secret';

        const unauthRes = await workerHandler(
            new Request('http://localhost/api/tasks/worker', {
                method: 'POST',
                headers: { 'upstash-signature': 'bad.jwt.sig' },
                body: '{}',
            }),
            {} as any,
        );
        expect(unauthRes.status).toBe(401);

        const body = JSON.stringify({
            taskId: 'job-1',
            type: 'DEEP_LIT_REVIEW',
            data: { query: 'CRISPR' },
        });
        const validSig = signTestJwt(body, 'worker-secret');
        const okRes = await workerHandler(
            new Request('http://localhost/api/tasks/worker', {
                method: 'POST',
                headers: { 'upstash-signature': validSig },
                body,
            }),
            {} as any,
        );
        expect(okRes.status).toBe(200);
        const resJson = await okRes.json();
        expect(resJson.status).toBe('completed');
        expect(resJson.result.reviewReady).toBe(true);

        vi.mocked(redis.cacheGet).mockResolvedValueOnce(resJson);
        const pollRes = await workerHandler(
            new Request('http://localhost/api/tasks/worker?taskId=job-1', { method: 'GET' }),
            {} as any,
        );
        expect(pollRes.status).toBe(200);
        expect((await pollRes.json()).status).toBe('completed');
    });
});
