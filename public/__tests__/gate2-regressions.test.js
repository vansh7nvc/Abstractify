import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createMultiQueryClient } from '../js/multi-query-client.js';
import { createSanitizedSnapshot } from '../js/workspace-bus.js';

describe('Gate 2 Regression Tests — Frontend', () => {
    const origFetch = window.fetch;

    beforeEach(() => {
        vi.restoreAllMocks();
        sessionStorage.clear();
        localStorage.clear();
        document.documentElement.innerHTML = '<html><head></head><body></body></html>';
        delete window.AbstractifyBridge;
    });

    afterEach(() => {
        window.fetch = origFetch;
        delete window.AbstractifyBridge;
        vi.restoreAllMocks();
    });

    it('multi-query-client: does not invoke onError when cancel() is called while !res.ok res.json() is pending', async () => {
        let resolveJson;
        const client = createMultiQueryClient({
            fetchFn: vi.fn().mockResolvedValueOnce({
                ok: false,
                status: 500,
                json: () =>
                    new Promise((resolve) => {
                        resolveJson = resolve;
                    }),
            }),
            raf: (cb) => cb(),
        });

        const onError = vi.fn();
        const runPromise = client.start({ query: 'test', onError });
        await vi.waitFor(() => expect(resolveJson).toBeTypeOf('function'));

        client.cancel();
        resolveJson({ message: 'Late server error' });
        await runPromise;

        expect(onError).not.toHaveBeenCalled();
    });

    it('workspace-bus: strips __proto__ / prototype-pollution keys from sanitized snapshots', () => {
        const payload = JSON.parse(
            '{"query":"test","extensions":{"__proto__":{"pollutedAdmin":true},"safe":"ok"}}',
        );
        const snap = createSanitizedSnapshot(() => payload);

        expect(snap.extensions).toEqual({ safe: 'ok' });
        expect(snap.extensions.pollutedAdmin).toBeUndefined();
        expect(Object.getPrototypeOf(snap.extensions)).toBe(Object.prototype);
    });

    it('app.js: escapes paper.id/DOI attributes in renderPaperCards() to prevent DOM XSS via ?doi= or import-doi', async () => {
        const html = fs.readFileSync(path.resolve(process.cwd(), 'public', 'index.html'), 'utf8');
        document.documentElement.innerHTML = html;

        window.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 404,
            json: async () => ({}),
        });
        window.requestAnimationFrame = (cb) => {
            cb();
            return 1;
        };

        await import('../app.js');
        document.dispatchEvent(new Event('DOMContentLoaded'));

        window.AbstractifyBridge.dispatchImportDoi(
            '10.1000/x"><img id="xss-probe" src="x" onerror="window.__xss=1">',
        );
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(document.getElementById('xss-probe')).toBeNull();
    });
});
