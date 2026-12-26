import { describe, it, expect } from 'vitest';
import { WorkingMemory } from '../modules/working-memory.js';
import { ScientificClaim } from '../types.js';

describe('Working Memory Module - Cognitive Constraints & Capacity Limits (7 ± 2)', () => {
    const createMockClaim = (
        id: string,
        statement: string,
        population = 'General',
        conf = 0.5,
    ): ScientificClaim => ({
        id,
        statement,
        scope: { population },
        methodology: 'RCT',
        metrics: { sampleSize: 1000 },
        sourceMetadata: {
            paperId: `paper_${id}`,
            title: `Title ${id}`,
            authors: ['Researcher'],
            year: 2024,
        },
        confidence: conf,
    });

    it('Theorem 4: maintains strict capacity limit <= 9 items regardless of input stream size', () => {
        const wm = new WorkingMemory(7, 9);
        const query = 'SGLT2 inhibitors and kidney disease';

        // Stream 35 distinct claims
        for (let i = 1; i <= 35; i++) {
            const claim = createMockClaim(
                `claim_${i}`,
                `Scientific finding on kidney pathology iteration ${i}`,
                `Cohort_${i % 5}`,
            );
            wm.addClaim(claim, query);
            expect(wm.size()).toBeLessThanOrEqual(9);
        }

        expect(wm.size()).toBeLessThanOrEqual(9);
        expect(wm.size()).toBeGreaterThan(0);
    });

    it('ranks claims with query term matches and high controversy higher in attention', () => {
        const wm = new WorkingMemory(7, 9);
        const query = 'metformin longevity';

        const relevantControversialClaim = createMockClaim(
            'c_rel',
            'Metformin extends lifespan in model organisms',
            'Cohort_A',
            0.5, // maximal controversy
        );

        const irrelevantSettledClaim = createMockClaim(
            'c_irrel',
            'Acoustic resonance in quartz crystals',
            'Physics',
            0.98, // low controversy
        );

        const scoreRel = wm.computeAttention(relevantControversialClaim, query);
        const scoreIrrel = wm.computeAttention(irrelevantSettledClaim, query);

        expect(scoreRel).toBeGreaterThan(scoreIrrel);
    });

    it('compresses dense clusters into hierarchical chunks', () => {
        const wm = new WorkingMemory(5, 7);
        const query = 'renal therapy';

        // Add 3 claims with identical population to trigger chunking
        wm.addClaim(
            createMockClaim('c1', 'Dapagliflozin reduces albuminuria', 'DiabeticNephropathy'),
            query,
        );
        wm.addClaim(
            createMockClaim('c2', 'Empagliflozin slows eGFR loss', 'DiabeticNephropathy'),
            query,
        );
        wm.addClaim(
            createMockClaim('c3', 'Canagliflozin protects glomeruli', 'DiabeticNephropathy'),
            query,
        );

        // Add more claims to exceed capacity
        for (let i = 4; i <= 10; i++) {
            wm.addClaim(
                createMockClaim(`c${i}`, `Distinct finding ${i}`, `DiabeticNephropathy`),
                query,
            );
        }

        const active = wm.getActiveClaims();
        expect(wm.size()).toBeLessThanOrEqual(7);
        const hasChunk = active.some(
            (c) => c.id.startsWith('chunk_') || c.statement.includes('Composite Synthesis'),
        );
        expect(hasChunk).toBe(true);
    });
});
