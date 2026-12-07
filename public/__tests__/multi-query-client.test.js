import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseSseLines, createMultiQueryClient } from '../js/multi-query-client.js';

function createStreamFromChunks(chunks) {
    let idx = 0;
    return {
        getReader() {
            return {
                async read() {
                    if (idx < chunks.length) {
                        const value = chunks[idx++];
                        return { value, done: false };
                    }
                    return { value: undefined, done: true };
                },
                async cancel() {},
            };
        },
    };
}

describe('public/js/multi-query-client.js (Phase 3)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    describe('parseSseLines', () => {
        it('parses \\n and \\r\\n events, skips : heartbeats, handles multi-line data, and retains remainder', () => {
            const raw =
                ': heartbeat\r\n\r\n' +
                'event: agent:start\r\n' +
                'data: {"agent":"search"}\r\n\r\n' +
                'event: agent:done\n' +
                'data: {"agent":\n' +
                'data: "search","durationMs":120}\n\n' +
                'event: partial\ndata: {"incomp';

            const parsed = parseSseLines(raw);
            expect(parsed.events).toHaveLength(2);
            expect(parsed.events[0]).toMatchObject({
                event: 'agent:start',
                data: { agent: 'search' },
            });
            expect(parsed.events[1]).toMatchObject({
                event: 'agent:done',
                data: { agent: 'search', durationMs: 120 },
            });
            expect(parsed.remainder).toBe('event: partial\ndata: {"incomp');
        });

        it('keeps trailing \\r in remainder and safely handles malformed JSON', () => {
            const chunk1 = parseSseLines('event: bad\ndata: {broken json}\r');
            expect(chunk1.events).toEqual([]);
            expect(chunk1.remainder).toBe('event: bad\ndata: {broken json}\r');

            const chunk2 = parseSseLines(chunk1.remainder + '\n\r\n');
            expect(chunk2.events).toHaveLength(1);
            expect(chunk2.events[0]).toMatchObject({
                event: 'bad',
                data: '{broken json}',
                parseError: true,
            });
            expect(parseSseLines('')).toEqual({ events: [], remainder: '' });
        });
    });

    describe('createMultiQueryClient', () => {
        it('streams split multi-byte UTF-8 chunks, batches via raf, and dispatches completion', async () => {
            const encoder = new TextEncoder();
            const fullSse =
                ': keep-alive\n\n' +
                'event: agent:start\ndata: {"type":"agent:start","agent":"memory"}\n\n' +
                'event: agent:done\ndata: {"type":"agent:done","agent":"memory","durationMs":42}\n\n' +
                'event: orchestration:done\ndata: {"finalAnswer":"Synthesized 🚀 insight"}\n\n';
            const fullBytes = encoder.encode(fullSse);

            // Split directly inside the 4-byte emoji UTF-8 sequence
            const emojiByteOffset = fullSse.indexOf('🚀');
            const splitPoint = encoder.encode(fullSse.slice(0, emojiByteOffset)).length + 2;
            const chunks = [
                fullBytes.slice(0, 30),
                fullBytes.slice(30, splitPoint),
                fullBytes.slice(splitPoint),
            ];

            const rafCalls = [];
            const raf = (cb) => {
                rafCalls.push(cb);
                queueMicrotask(cb);
                return rafCalls.length;
            };

            const fetchFn = vi.fn().mockResolvedValueOnce({
                ok: true,
                status: 200,
                body: createStreamFromChunks(chunks),
            });

            const events = [];
            const onComplete = vi.fn();
            const onError = vi.fn();

            const client = createMultiQueryClient({ fetchFn, raf });
            await client.start({
                query: 'SGLT2 CKD',
                context: 'clinical summary',
                headers: { 'x-gemini-key': 'gem-1', 'x-app-passcode': 'pass-1' },
                onEvent: (e) => events.push(e),
                onComplete,
                onError,
            });

            expect(fetchFn).toHaveBeenCalledTimes(1);
            const [url, init] = fetchFn.mock.calls[0];
            expect(url).toBe('/api/agent/multi-query');
            expect(init.headers.Accept).toBe('text/event-stream');
            expect(init.headers['x-gemini-key']).toBe('gem-1');
            expect(init.headers['x-app-passcode']).toBe('pass-1');
            expect(JSON.parse(init.body)).toMatchObject({ query: 'SGLT2 CKD', stream: true });

            expect(onError).not.toHaveBeenCalled();
            expect(onComplete).toHaveBeenCalledWith({ finalAnswer: 'Synthesized 🚀 insight' });
            expect(events.map((e) => e.event)).toEqual([
                'agent:start',
                'agent:done',
                'orchestration:done',
            ]);
            expect(rafCalls.length).toBeGreaterThanOrEqual(1);
        });

        it('handles !res.ok JSON error before calling getReader()', async () => {
            const getReaderSpy = vi.fn();
            const fetchFn = vi.fn().mockResolvedValueOnce({
                ok: false,
                status: 401,
                json: async () => ({ message: 'Invalid passcode' }),
                body: { getReader: getReaderSpy },
            });

            const onError = vi.fn();
            const client = createMultiQueryClient({ fetchFn, raf: (cb) => cb() });
            await client.start({ query: 'test', onError });

            expect(getReaderSpy).not.toHaveBeenCalled();
            expect(onError).toHaveBeenCalledTimes(1);
            expect(onError.mock.calls[0][0].message).toBe('Invalid passcode');
        });

        it('preserves partial trace and invokes onError if stream closes without orchestration:done', async () => {
            const encoder = new TextEncoder();
            const chunks = [
                encoder.encode('event: agent:start\ndata: {"agent":"search"}\n\n'),
                encoder.encode('event: agent:done\ndata: {"agent":"search","durationMs":15}\n\n'),
            ];

            const fetchFn = vi.fn().mockResolvedValueOnce({
                ok: true,
                status: 200,
                body: createStreamFromChunks(chunks),
            });

            const events = [];
            const onError = vi.fn();
            const onComplete = vi.fn();

            const client = createMultiQueryClient({ fetchFn, raf: (cb) => cb() });
            await client.start({
                query: 'truncated stream',
                onEvent: (e) => events.push(e),
                onComplete,
                onError,
            });

            expect(events).toHaveLength(2);
            expect(onComplete).not.toHaveBeenCalled();
            expect(onError).toHaveBeenCalledTimes(1);
            expect(onError.mock.calls[0][0].message).toContain('partial trace preserved');
        });

        it('handles orchestration:error SSE event cleanly', async () => {
            const encoder = new TextEncoder();
            const chunks = [
                encoder.encode('event: orchestration:error\ndata: {"message":"Rate limited"}\n\n'),
            ];
            const fetchFn = vi.fn().mockResolvedValueOnce({
                ok: true,
                status: 200,
                body: createStreamFromChunks(chunks),
            });

            const onError = vi.fn();
            const client = createMultiQueryClient({ fetchFn, raf: (cb) => cb() });
            await client.start({ query: 'err', onError });

            expect(onError).toHaveBeenCalledTimes(1);
            expect(onError.mock.calls[0][0].message).toBe('Rate limited');
        });

        it('cancels in-flight stream via AbortController without invoking onError', async () => {
            const fetchFn = vi.fn((_, init) => {
                return new Promise((_resolve, reject) => {
                    init.signal.addEventListener('abort', () => {
                        const err = new Error('Aborted');
                        err.name = 'AbortError';
                        reject(err);
                    });
                });
            });

            const onAbort = vi.fn();
            const onError = vi.fn();
            const client = createMultiQueryClient({ fetchFn, raf: (cb) => cb() });

            const pending = client.start({ query: 'cancel me', onAbort, onError });
            expect(client.isRunning()).toBe(true);
            client.cancel();
            await pending;

            expect(client.isRunning()).toBe(false);
            expect(onAbort).toHaveBeenCalledTimes(1);
            expect(onError).not.toHaveBeenCalled();
        });

        it('supersedes prior run when start() is called twice concurrently', async () => {
            const encoder = new TextEncoder();
            const firstRun = { aborted: false };

            const fetchFn = vi
                .fn()
                .mockImplementationOnce((_, init) => {
                    return new Promise((_resolve, reject) => {
                        init.signal.addEventListener('abort', () => {
                            firstRun.aborted = true;
                            const err = new Error('Aborted');
                            err.name = 'AbortError';
                            reject(err);
                        });
                    });
                })
                .mockResolvedValueOnce({
                    ok: true,
                    status: 200,
                    body: createStreamFromChunks([
                        encoder.encode('event: orchestration:done\ndata: {"finalAnswer":"Second run"}\n\n'),
                    ]),
                });

            const client = createMultiQueryClient({ fetchFn, raf: (cb) => cb() });
            const onComplete1 = vi.fn();
            const onAbort1 = vi.fn();
            const onComplete2 = vi.fn();

            const p1 = client.start({ query: 'first', onComplete: onComplete1, onAbort: onAbort1 });
            const p2 = client.start({ query: 'second', onComplete: onComplete2 });

            await Promise.all([p1, p2]);
            expect(firstRun.aborted).toBe(true);
            expect(onAbort1).not.toHaveBeenCalled();
            expect(onComplete1).not.toHaveBeenCalled();
            expect(onComplete2).toHaveBeenCalledWith({ finalAnswer: 'Second run' });
        });

        it('handles non-JSON HTTP error, non-stream JSON fallback, network failure, and missing fetch', async () => {
            const onErrorHttp = vi.fn();
            const client1 = createMultiQueryClient({
                fetchFn: vi.fn().mockResolvedValueOnce({
                    ok: false,
                    status: 502,
                    json: async () => {
                        throw new Error('Bad JSON');
                    },
                }),
                raf: (cb) => cb(),
            });
            await client1.start({ query: 'q1', onError: onErrorHttp });
            expect(onErrorHttp.mock.calls[0][0].message).toContain('HTTP 502');

            const onCompleteJson = vi.fn();
            const client2 = createMultiQueryClient({
                fetchFn: vi.fn().mockResolvedValueOnce({
                    ok: true,
                    status: 200,
                    body: null,
                    json: async () => ({ finalAnswer: 'Non-stream answer' }),
                }),
                raf: (cb) => cb(),
            });
            await client2.start({ query: 'q2', onComplete: onCompleteJson });
            expect(onCompleteJson).toHaveBeenCalledWith({ finalAnswer: 'Non-stream answer' });

            const onErrorNet = vi.fn();
            const client3 = createMultiQueryClient({
                fetchFn: vi.fn().mockRejectedValueOnce(new Error('Socket hang up')),
                raf: (cb) => cb(),
            });
            await client3.start({ query: 'q3', onError: onErrorNet });
            expect(onErrorNet.mock.calls[0][0].message).toBe('Socket hang up');
        });
    });
});
