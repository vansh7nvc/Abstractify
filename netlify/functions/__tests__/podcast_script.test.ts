import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../shared/redis.js', () => ({
    cacheGet: vi.fn(),
    cacheSet: vi.fn(),
}));

import podcastHandler, {
    capWords,
    validateDialogueTurns,
    buildFallbackDialogue,
} from '../podcast-script.js';
import * as redis from '../shared/redis.js';

describe('Abstract-to-Podcast Script Endpoint (Issue #12)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        delete process.env.GEMINI_API_KEY;
    });

    it('capWords caps text at word limit and validateDialogueTurns rejects incomplete turns', () => {
        expect(capWords('one two three four', 2)).toBe('one two...');
        expect(
            validateDialogueTurns([
                { speaker: 'A', text: 'Complete sentence.' },
                { speaker: 'B', text: 'Incomplete tail' },
            ]),
        ).toBeNull();
        expect(
            validateDialogueTurns([
                { speaker: 'A', text: 'First turn.' },
                { speaker: 'B', text: 'Second turn!' },
            ]),
        ).toHaveLength(2);
    });

    it('handles OPTIONS, non-POST (405), and missing payload (400)', async () => {
        expect(
            (
                await podcastHandler(
                    new Request('http://localhost/api/podcast-script', { method: 'OPTIONS' }),
                    {} as any,
                )
            ).status,
        ).toBe(200);
        expect(
            (
                await podcastHandler(
                    new Request('http://localhost/api/podcast-script', { method: 'GET' }),
                    {} as any,
                )
            ).status,
        ).toBe(405);
        expect(
            (
                await podcastHandler(
                    new Request('http://localhost/api/podcast-script', {
                        method: 'POST',
                        body: '{}',
                    }),
                    {} as any,
                )
            ).status,
        ).toBe(400);
    });

    it('returns Redis cached turns when available', async () => {
        const cachedTurns = [
            { speaker: 'A' as const, text: 'Cached A.' },
            { speaker: 'B' as const, text: 'Cached B.' },
        ];
        vi.mocked(redis.cacheGet).mockResolvedValueOnce(cachedTurns);

        const res = await podcastHandler(
            new Request('http://localhost/api/podcast-script', {
                method: 'POST',
                body: JSON.stringify({ type: 'paper', paper: { id: 'p1', title: 'Test' } }),
            }),
            {} as any,
        );
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.cached).toBe(true);
        expect(body.turns).toEqual(cachedTurns);
    });

    it('retries on MAX_TOKENS, never caches truncated output, and falls back deterministically', async () => {
        vi.mocked(redis.cacheGet).mockResolvedValueOnce(null);
        const fetchSpy = vi
            .spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    candidates: [
                        {
                            finishReason: 'MAX_TOKENS',
                            content: {
                                parts: [{ text: '{"turns":[{"speaker":"A","text":"Cut off' }],
                            },
                        },
                    ],
                    usageMetadata: { candidatesTokenCount: 1536 },
                }),
            } as any)
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    candidates: [
                        {
                            finishReason: 'MAX_TOKENS',
                            content: { parts: [{ text: '{"turns":[]}' }] },
                        },
                    ],
                    usageMetadata: { candidatesTokenCount: 1536 },
                }),
            } as any);

        const res = await podcastHandler(
            new Request('http://localhost/api/podcast-script', {
                method: 'POST',
                headers: { 'x-gemini-key': 'test-key' },
                body: JSON.stringify({
                    type: 'paper',
                    paper: {
                        id: 'p2',
                        title: 'Quantum Circuits',
                        authors: ['Alice'],
                        year: 2025,
                        abstract: 'Word '.repeat(400),
                    },
                }),
            }),
            {} as any,
        );

        expect(res.status).toBe(200);
        expect(fetchSpy).toHaveBeenCalledTimes(2);
        expect(redis.cacheSet).not.toHaveBeenCalled();
        const body = await res.json();
        expect(body.fallback).toBe(true);
        expect(body.turns.length).toBeGreaterThanOrEqual(2);
    });

    it('generates and caches Gemini dialogue on valid STOP response', async () => {
        vi.mocked(redis.cacheGet).mockResolvedValueOnce(null);
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                candidates: [
                    {
                        finishReason: 'STOP',
                        content: {
                            parts: [
                                {
                                    text: JSON.stringify({
                                        turns: [
                                            { speaker: 'A', text: 'Welcome to the briefing.' },
                                            { speaker: 'B', text: 'Glad to be here!' },
                                        ],
                                    }),
                                },
                            ],
                        },
                    },
                ],
                usageMetadata: { candidatesTokenCount: 42 },
            }),
        } as any);

        const res = await podcastHandler(
            new Request('http://localhost/api/podcast-script', {
                method: 'POST',
                headers: { 'x-gemini-key': 'test-key' },
                body: JSON.stringify({
                    type: 'consensus',
                    query: 'mRNA vaccines',
                    consensus: { consensusScore: 90, summaryText: 'Strong consensus.' },
                }),
            }),
            {} as any,
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.cached).toBe(false);
        expect(body.turns).toHaveLength(2);
        expect(redis.cacheSet).toHaveBeenCalledTimes(1);
        expect(
            buildFallbackDialogue({ type: 'consensus', consensus: { consensusScore: 80 } }).length,
        ).toBe(4);
    });
});
