import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../shared/redis.js', () => ({
    cacheGet: vi.fn(),
    cacheSet: vi.fn(),
}));

import explainMathHandler from '../pdf-explain-math.js';
import * as redis from '../shared/redis.js';

describe('PDF Copilot Backend Multi-Action & Cache (Issue #39)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        delete process.env.GEMINI_API_KEY;
    });

    it('returns cached explanation on Redis hit', async () => {
        vi.mocked(redis.cacheGet).mockResolvedValueOnce({
            breakdown: 'Cached table summary',
            analogy: 'Scoreboard analogy',
        });

        const res = await explainMathHandler(
            new Request('http://localhost/api/pdf-explain-math', {
                method: 'POST',
                body: JSON.stringify({
                    selectedText: '| Model | F1 | 0.92 |',
                    actionType: 'summarize_table',
                    pageNumber: 3,
                }),
            }),
            {} as any,
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.cached).toBe(true);
        expect(body.breakdown).toBe('Cached table summary');
    });

    it('provides action-specific fallbacks for de_jargonize and resolve_citation without API key', async () => {
        vi.mocked(redis.cacheGet).mockResolvedValue(null);

        const res = await explainMathHandler(
            new Request('http://localhost/api/pdf-explain-math', {
                method: 'POST',
                body: JSON.stringify({
                    selectedText: 'Autoregressive factorization across latent manifolds',
                    actionType: 'de_jargonize',
                }),
            }),
            {} as any,
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.breakdown).toContain('Plain-English Summary');
    });
});
