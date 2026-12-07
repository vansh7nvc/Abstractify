/**
 * Opt-In Multi-Agent Orchestration SSE Streaming Client (Phase 3)
 * Pure dependency-injected ES module that consumes `POST /api/agent/multi-query`
 * using `fetchFn` + `ReadableStream` + `TextDecoder` + `requestAnimationFrame` batching.
 */

/**
 * Incrementally parses Server-Sent Events (SSE) blocks from a text buffer.
 * - Normalizes `\r\n` and `\n` line endings (preserving trailing `\r` in remainder).
 * - Skips `:` comment/heartbeat lines.
 * - Supports multi-line `data:` fields joined with `\n`.
 * - Parses JSON payloads safely without throwing on malformed payloads.
 *
 * @param {string} buffer
 * @returns {{ events: Array<{ event: string, data: any, rawData: string, parseError?: boolean }>, remainder: string }}
 */
export function parseSseLines(buffer) {
    if (typeof buffer !== 'string' || buffer.length === 0) {
        return { events: [], remainder: '' };
    }

    let working = buffer;
    let trailingCr = '';
    if (working.endsWith('\r')) {
        trailingCr = '\r';
        working = working.slice(0, -1);
    }

    const normalized = working.replace(/\r\n/g, '\n');
    const blocks = normalized.split('\n\n');
    const remainder = (blocks.pop() || '') + trailingCr;

    const events = [];
    for (const block of blocks) {
        if (!block) continue;
        const lines = block.split('\n');
        let eventName = 'message';
        const dataLines = [];

        for (const line of lines) {
            if (!line || line.startsWith(':')) continue;
            if (line.startsWith('event:')) {
                eventName = line.slice(6).trim() || 'message';
            } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).replace(/^ /, ''));
            }
        }

        if (dataLines.length === 0) continue;

        const rawData = dataLines.join('\n');
        try {
            const parsed = JSON.parse(rawData);
            events.push({ event: eventName, data: parsed, rawData });
        } catch {
            events.push({ event: eventName, data: rawData, rawData, parseError: true });
        }
    }

    return { events, remainder };
}

/**
 * Creates a cancellable, race-safe SSE client for `/api/agent/multi-query`.
 *
 * @param {Object} [deps]
 * @param {Function} [deps.fetchFn=fetch]
 * @param {Function} [deps.raf=requestAnimationFrame]
 * @param {string} [deps.endpoint='/api/agent/multi-query']
 */
export function createMultiQueryClient(deps = {}) {
    const fetchFn = deps.fetchFn || (typeof fetch === 'function' ? fetch : null);
    const raf =
        deps.raf ||
        (typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame
            : (cb) => setTimeout(cb, 0));
    const endpoint = deps.endpoint || '/api/agent/multi-query';

    let activeRunId = 0;
    let activeRun = null;

    function cancelInternal(reason = 'aborted') {
        activeRunId += 1;
        if (activeRun) {
            activeRun.cancelReason = reason;
            activeRun.controller.abort();
            activeRun = null;
        }
    }

    function cancel() {
        cancelInternal('user');
    }

    async function start(options = {}) {
        const {
            query,
            context,
            sessionId,
            mode = 'parallel',
            agents,
            headers = {},
            onEvent,
            onComplete,
            onError,
            onAbort,
        } = options;

        cancelInternal('superseded');

        if (typeof fetchFn !== 'function') {
            const err = new Error('Fetch implementation is unavailable.');
            onError?.(err);
            return null;
        }

        const runId = ++activeRunId;
        const controller = new AbortController();
        const runState = {
            id: runId,
            controller,
            cancelReason: null,
        };
        activeRun = runState;

        let pendingEvents = [];
        let rafScheduled = false;

        const flushPending = () => {
            if (runId !== activeRunId) {
                pendingEvents = [];
                rafScheduled = false;
                return;
            }
            if (pendingEvents.length === 0) {
                rafScheduled = false;
                return;
            }
            const batch = pendingEvents;
            pendingEvents = [];
            rafScheduled = false;
            for (const evt of batch) {
                onEvent?.(evt);
            }
        };

        const enqueueEvent = (evt) => {
            if (runId !== activeRunId) return;
            pendingEvents.push(evt);
            if (!rafScheduled) {
                rafScheduled = true;
                raf(flushPending);
            }
        };

        let completed = false;
        let sawOrchestrationError = false;

        const dispatchParsedEvents = (events) => {
            for (const evt of events) {
                if (runId !== activeRunId) return;
                if (evt.event === 'orchestration:done') {
                    completed = true;
                    flushPending();
                    onEvent?.(evt);
                    onComplete?.(evt.data);
                } else if (evt.event === 'orchestration:error') {
                    sawOrchestrationError = true;
                    flushPending();
                    onEvent?.(evt);
                    const msg =
                        (evt.data && typeof evt.data === 'object' && evt.data.message) ||
                        'Orchestration failed.';
                    onError?.(new Error(msg));
                } else {
                    enqueueEvent(evt);
                }
            }
        };

        try {
            const requestBody = {
                query,
                ...(context !== undefined ? { context } : {}),
                ...(sessionId !== undefined ? { sessionId } : {}),
                mode,
                ...(agents !== undefined ? { agents } : {}),
                stream: true,
            };

            const res = await fetchFn(endpoint, {
                method: 'POST',
                headers: {
                    ...headers,
                    Accept: 'text/event-stream',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(requestBody),
                signal: controller.signal,
            });

            if (runId !== activeRunId) return null;

            if (!res.ok) {
                let errMsg = `Multi-agent request failed (HTTP ${res.status})`;
                try {
                    const errBody = await res.json();
                    if (runId !== activeRunId) return null;
                    if (errBody && typeof errBody === 'object') {
                        errMsg = errBody.message || errBody.error || errMsg;
                    }
                } catch {
                    if (runId !== activeRunId) return null;
                    // Keep status-based message if body is not JSON
                }
                if (runId !== activeRunId) return null;
                const err = new Error(errMsg);
                onError?.(err);
                return null;
            }

            if (!res.body || typeof res.body.getReader !== 'function') {
                const json = await res.json().catch(() => null);
                if (runId !== activeRunId) return null;
                if (json && typeof json === 'object' && json.finalAnswer !== undefined) {
                    completed = true;
                    onComplete?.(json);
                    return json;
                }
                const err = new Error('Response stream is unavailable.');
                onError?.(err);
                return null;
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let sseBuffer = '';

            while (true) {
                const { value, done } = await reader.read();
                if (runId !== activeRunId) {
                    try {
                        await reader.cancel();
                    } catch {
                        // Ignore cancellation cleanup errors
                    }
                    return null;
                }

                if (done) {
                    sseBuffer += decoder.decode();
                    if (sseBuffer.trim().length > 0) {
                        const tail = sseBuffer.endsWith('\n\n') ? sseBuffer : `${sseBuffer}\n\n`;
                        const finalParsed = parseSseLines(tail);
                        dispatchParsedEvents(finalParsed.events);
                    }
                    break;
                }

                sseBuffer += decoder.decode(value, { stream: true });
                const parsed = parseSseLines(sseBuffer);
                sseBuffer = parsed.remainder;
                dispatchParsedEvents(parsed.events);
            }

            if (runId === activeRunId && !completed && !sawOrchestrationError) {
                flushPending();
                onError?.(new Error('Stream ended before completion (partial trace preserved).'));
            }
        } catch (err) {
            if (err?.name === 'AbortError' || controller.signal.aborted) {
                if (runState.cancelReason === 'user') {
                    onAbort?.();
                }
                return null;
            }
            if (runId === activeRunId) {
                flushPending();
                onError?.(err instanceof Error ? err : new Error(String(err || 'Stream failed.')));
            }
        } finally {
            if (activeRun === runState) {
                activeRun = null;
            }
        }

        return null;
    }

    return {
        start,
        cancel,
        isRunning: () => activeRun !== null,
    };
}
