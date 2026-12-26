import { describe, it, expect } from 'vitest';
import { EpistemicGraph } from '../modules/epistemic-graph.js';
import { ScientificClaim } from '../types.js';

function createMulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function makeClaim(id: string, overrides: Partial<ScientificClaim> = {}): ScientificClaim {
    return {
        id,
        statement: overrides.statement ?? `Scientific claim ${id}`,
        scope: overrides.scope ?? { domain: 'biomedicine', population: 'Adults' },
        methodology: overrides.methodology ?? 'RCT',
        metrics: overrides.metrics ?? { sampleSize: 1000, pValue: 0.001 },
        sourceMetadata: overrides.sourceMetadata ?? {
            paperId: `paper_${id}`,
            title: `Paper ${id}`,
            authors: ['Smith et al.'],
            year: 2025,
        },
        ...overrides,
    };
}

describe('Module 3a: Bipolar EpistemicGraph (DF-QuAD & Dependence-Aware Propagation)', () => {
    describe('Graph CRUD, Validation & Deterministic Edge IDs', () => {
        it('stores claims, derives base scores, assigns deterministic edge IDs, and clears cleanly', () => {
            const graph = new EpistemicGraph();
            expect(graph.size()).toBe(0);
            expect(graph.edgeCount()).toBe(0);

            const emptyRes = graph.propagate();
            expect(emptyRes.size).toBe(0);
            expect(graph.getLastPropagationTelemetry()).toEqual({
                mode: 'dag',
                hasCycle: false,
                converged: true,
                iterations: 0,
                maxDelta: 0,
            });

            const c1 = makeClaim('c1', { confidence: 0.7 });
            const c2 = makeClaim('c2', { intrinsicEvidenceWeight: 0.6 });
            graph.addClaim(c1);
            graph.addClaim(c2);

            expect(graph.size()).toBe(2);
            expect(graph.getClaim('c1')?.id).toBe('c1');
            expect(graph.getClaim('missing')).toBeUndefined();
            expect(graph.getBaseScore('c1')).toBeCloseTo(0.7, 6);
            expect(graph.getBaseScore('c2')).toBeGreaterThan(0.5);
            expect(graph.getBaseScore('missing')).toBeUndefined();

            const edge = graph.addEdge({
                sourceId: 'c2',
                targetId: 'c1',
                relation: 'supports',
                weight: 0.8,
            });
            expect(edge.id).toBe('c2::supports::c1::0');
            expect(graph.edgeCount()).toBe(1);
            expect(graph.getEdges()).toHaveLength(1);
            expect(graph.getEdges('c1')).toHaveLength(1);
            expect(graph.getEdges('c2')).toHaveLength(0);

            graph.clear();
            expect(graph.size()).toBe(0);
            expect(graph.edgeCount()).toBe(0);
            expect(graph.getLastPropagationTelemetry()).toBeUndefined();
        });

        it('throws explicit errors on unknown sourceId, targetId, or summarizeTarget id', () => {
            const graph = new EpistemicGraph();
            graph.addClaim(makeClaim('c1'), 0.5);

            expect(() =>
                graph.addEdge({
                    sourceId: 'unknown',
                    targetId: 'c1',
                    relation: 'supports',
                    weight: 0.5,
                }),
            ).toThrow(/unknown sourceId/);

            expect(() =>
                graph.addEdge({
                    sourceId: 'c1',
                    targetId: 'unknown',
                    relation: 'supports',
                    weight: 0.5,
                }),
            ).toThrow(/unknown targetId/);

            expect(() => graph.summarizeTarget('missing')).toThrow(/Unknown target claim id/);
        });
    });

    describe('DF-QuAD Axioms & Distinct 5-Relation Semantics', () => {
        it('satisfies Conservation, Symmetric Equilibrium, Pure Support, Pure Attack, and Strict Monotonicity', () => {
            const g = new EpistemicGraph();
            g.addClaim(makeClaim('t'), 0.5);
            g.addClaim(makeClaim('s1'), 0.8);
            g.addClaim(makeClaim('a1'), 0.8);

            // Conservation
            expect(g.summarizeTarget('t').finalConfidence).toBeCloseTo(0.5, 8);

            // Pure support
            g.addEdge({ sourceId: 's1', targetId: 't', relation: 'supports', weight: 0.5 });
            const pureSupp = g.summarizeTarget('t');
            // s_eff = 0.8 * 0.5 = 0.4 => c(0.5, 0, 0.4) = 0.5 + 0.5 * 0.4 = 0.7
            expect(pureSupp.supportScore).toBeCloseTo(0.4, 6);
            expect(pureSupp.attackScore).toBe(0);
            expect(pureSupp.finalConfidence).toBeCloseTo(0.7, 6);

            // Symmetric equilibrium
            g.addEdge({ sourceId: 'a1', targetId: 't', relation: 'contradicts', weight: 0.5 });
            const balanced = g.summarizeTarget('t');
            expect(balanced.supportScore).toBeCloseTo(0.4, 6);
            expect(balanced.attackScore).toBeCloseTo(0.4, 6);
            expect(balanced.finalConfidence).toBeCloseTo(0.5, 6);

            // Additional attack reduces confidence strictly
            g.addClaim(makeClaim('a2'), 0.6);
            g.addEdge({ sourceId: 'a2', targetId: 't', relation: 'contradicts', weight: 0.5 });
            const attacked = g.summarizeTarget('t');
            expect(attacked.finalConfidence).toBeLessThan(balanced.finalConfidence);
        });

        it('orders positive relations (extends < supports < replicates) and negative relations (contradicts < refutes)', () => {
            const evaluateRelation = (
                relation: 'extends' | 'supports' | 'replicates' | 'contradicts' | 'refutes',
            ): number => {
                const g = new EpistemicGraph();
                g.addClaim(makeClaim('target'), 0.5);
                g.addClaim(makeClaim('source'), 0.8);
                g.addEdge({ sourceId: 'source', targetId: 'target', relation, weight: 0.7 });
                return g.summarizeTarget('target').finalConfidence;
            };

            const cExtends = evaluateRelation('extends');
            const cSupports = evaluateRelation('supports');
            const cReplicates = evaluateRelation('replicates');
            const cContradicts = evaluateRelation('contradicts');
            const cRefutes = evaluateRelation('refutes');

            expect(cExtends).toBeGreaterThan(0.5);
            expect(cSupports).toBeGreaterThan(cExtends);
            expect(cReplicates).toBeGreaterThan(cSupports);

            expect(cContradicts).toBeLessThan(0.5);
            expect(cRefutes).toBeLessThan(cContradicts);
        });
    });

    describe('Cluster & Registry Dependence Discounting', () => {
        it('enforces idempotence at rho = 1.0 and partial discounting at rho = 0.5', () => {
            const buildClusterGraph = (dependenceAware: boolean, rho: number): number => {
                const g = new EpistemicGraph({ dependenceAware, dependenceRho: rho });
                g.addClaim(makeClaim('target'), 0.4);
                g.addClaim(makeClaim('s1', { clusterId: 'cohort_x' }), 0.9);
                g.addClaim(makeClaim('s2', { clusterId: 'cohort_x' }), 0.9);
                g.addClaim(makeClaim('s3', { registryId: 'cohort_x' }), 0.9);
                g.addEdge({
                    sourceId: 's1',
                    targetId: 'target',
                    relation: 'supports',
                    weight: 1.0,
                });
                g.addEdge({
                    sourceId: 's2',
                    targetId: 'target',
                    relation: 'supports',
                    weight: 1.0,
                });
                g.addEdge({
                    sourceId: 's3',
                    targetId: 'target',
                    relation: 'supports',
                    weight: 1.0,
                });
                return g.summarizeTarget('target').supportScore;
            };

            const sNaive = buildClusterGraph(false, 0.5);
            const sPartial = buildClusterGraph(true, 0.5);
            const sFull = buildClusterGraph(true, 1.0);
            const sZeroRho = buildClusterGraph(true, 0.0);

            expect(sZeroRho).toBeCloseTo(sNaive, 8);
            // At rho = 1.0, 3 identical claims in one cluster collapse to single-claim strength 0.9
            expect(sFull).toBeCloseTo(0.9, 8);
            expect(sPartial).toBeGreaterThan(sFull);
            expect(sPartial).toBeLessThan(sNaive);
        });

        it('discounts replicates edges sharing target clusterId vs independent replications', () => {
            const gSame = new EpistemicGraph({ dependenceAware: true, dependenceRho: 0.8 });
            gSame.addClaim(makeClaim('t', { clusterId: 'reg_1' }), 0.5);
            gSame.addClaim(makeClaim('r', { clusterId: 'reg_1' }), 0.8);
            gSame.addEdge({ sourceId: 'r', targetId: 't', relation: 'replicates', weight: 1.0 });

            const gIndep = new EpistemicGraph({ dependenceAware: true, dependenceRho: 0.8 });
            gIndep.addClaim(makeClaim('t', { clusterId: 'reg_1' }), 0.5);
            gIndep.addClaim(makeClaim('r', { clusterId: 'reg_2' }), 0.8);
            gIndep.addEdge({ sourceId: 'r', targetId: 't', relation: 'replicates', weight: 1.0 });

            expect(gSame.summarizeTarget('t').finalConfidence).toBeLessThan(
                gIndep.summarizeTarget('t').finalConfidence,
            );
        });

        it('preserves monotonicity and idempotence for heterogeneous cluster edge strengths', () => {
            const g = new EpistemicGraph({ dependenceAware: true, dependenceRho: 1.0 });
            g.addClaim(makeClaim('target'), 0.4);
            g.addClaim(makeClaim('strong', { clusterId: 'het_cluster' }), 0.85);
            g.addClaim(makeClaim('weak', { clusterId: 'het_cluster' }), 0.2);

            g.addEdge({
                sourceId: 'strong',
                targetId: 'target',
                relation: 'supports',
                weight: 1.0,
            });
            const singleSummary = g.summarizeTarget('target');
            expect(singleSummary.supportScore).toBeCloseTo(0.85, 8);

            g.addEdge({
                sourceId: 'weak',
                targetId: 'target',
                relation: 'supports',
                weight: 1.0,
            });
            const twoSummary = g.summarizeTarget('target');
            // At rho = 1.0, adding a weaker duplicate in the same cluster must NOT shrink supportScore
            expect(twoSummary.supportScore).toBeCloseTo(0.85, 8);
            expect(twoSummary.supportScore).toBeGreaterThanOrEqual(singleSummary.supportScore);

            // At rho = 0.5, supportScore increases monotonically above 0.85
            const partialSummary = g.summarizeTarget('target', { dependenceRho: 0.5 });
            expect(partialSummary.supportScore).toBeGreaterThan(0.85);

            // Empty/whitespace clusterId does not collide across unrelated claims
            const gEmpty = new EpistemicGraph({ dependenceAware: true, dependenceRho: 1.0 });
            gEmpty.addClaim(makeClaim('t'), 0.5);
            gEmpty.addClaim(makeClaim('u1', { clusterId: '' }), 0.5);
            gEmpty.addClaim(makeClaim('u2', { clusterId: '   ' }), 0.5);
            gEmpty.addEdge({ sourceId: 'u1', targetId: 't', relation: 'supports', weight: 1.0 });
            gEmpty.addEdge({ sourceId: 'u2', targetId: 't', relation: 'supports', weight: 1.0 });
            expect(gEmpty.summarizeTarget('t').supportScore).toBeCloseTo(0.75, 8);
        });
    });

    describe('DAG Topological Propagation vs. Cyclic Damped Fixed-Point Relaxation', () => {
        it('evaluates multi-hop DAGs in a single topological pass', () => {
            const g = new EpistemicGraph();
            g.addClaim(makeClaim('root'), 0.5);
            g.addClaim(makeClaim('mid'), 0.5);
            g.addClaim(makeClaim('leaf_supp'), 0.9);
            g.addClaim(makeClaim('leaf_att'), 0.8);

            g.addEdge({
                sourceId: 'leaf_supp',
                targetId: 'mid',
                relation: 'supports',
                weight: 1.0,
            });
            g.addEdge({
                sourceId: 'leaf_att',
                targetId: 'mid',
                relation: 'contradicts',
                weight: 0.5,
            });
            // Parallel edges handled cleanly in topological sort
            g.addEdge({ sourceId: 'mid', targetId: 'root', relation: 'supports', weight: 0.8 });
            g.addEdge({ sourceId: 'mid', targetId: 'root', relation: 'extends', weight: 0.4 });

            expect(g.hasCycle()).toBe(false);
            const order = g.getTopologicalOrder();
            expect(order).not.toBeNull();
            expect(order!.indexOf('mid')).toBeLessThan(order!.indexOf('root'));

            const scores = g.propagate();
            const telemetry = g.getLastPropagationTelemetry();
            expect(telemetry).toEqual({
                mode: 'dag',
                hasCycle: false,
                converged: true,
                iterations: 1,
                maxDelta: 0,
            });
            expect(scores.get('mid')).toBeGreaterThan(0.5);
            expect(scores.get('root')).toBeGreaterThan(0.5);
        });

        it('detects cycles (2-cycle, 3-cycle, self-loop) and converges deterministically via damped iteration', () => {
            // 2-cycle mutual attack
            const g2 = new EpistemicGraph();
            g2.addClaim(makeClaim('a'), 0.7);
            g2.addClaim(makeClaim('b'), 0.7);
            g2.addEdge({ sourceId: 'a', targetId: 'b', relation: 'contradicts', weight: 0.8 });
            g2.addEdge({ sourceId: 'b', targetId: 'a', relation: 'contradicts', weight: 0.8 });

            expect(g2.hasCycle()).toBe(true);
            expect(g2.getTopologicalOrder()).toBeNull();

            const scores2 = g2.propagate({ maxIterations: 80, damping: 0.85, tolerance: 1e-7 });
            const tel2 = g2.getLastPropagationTelemetry()!;
            expect(tel2.mode).toBe('cyclic');
            expect(tel2.hasCycle).toBe(true);
            expect(tel2.converged).toBe(true);
            expect(scores2.get('a')).toBeCloseTo(scores2.get('b')!, 5);

            // 3-cycle odd attack loop
            const g3 = new EpistemicGraph();
            g3.addClaim(makeClaim('x'), 0.6);
            g3.addClaim(makeClaim('y'), 0.6);
            g3.addClaim(makeClaim('z'), 0.6);
            g3.addEdge({ sourceId: 'x', targetId: 'y', relation: 'contradicts', weight: 0.7 });
            g3.addEdge({ sourceId: 'y', targetId: 'z', relation: 'contradicts', weight: 0.7 });
            g3.addEdge({ sourceId: 'z', targetId: 'x', relation: 'contradicts', weight: 0.7 });

            const scores3 = g3.propagate({ maxIterations: 100, damping: 0.85, tolerance: 1e-6 });
            expect(g3.getLastPropagationTelemetry()!.converged).toBe(true);
            expect(scores3.get('x')).toBeCloseTo(scores3.get('y')!, 4);
            expect(scores3.get('y')).toBeCloseTo(scores3.get('z')!, 4);

            // Self-loop and non-converged maxIterations=1 branch
            const gSelf = new EpistemicGraph();
            gSelf.addClaim(makeClaim('s'), 0.8);
            gSelf.addEdge({ sourceId: 's', targetId: 's', relation: 'contradicts', weight: 0.5 });
            expect(gSelf.hasCycle()).toBe(true);
            gSelf.propagate({ maxIterations: 1, damping: 0.5, tolerance: 1e-10 });
            expect(gSelf.getLastPropagationTelemetry()!.converged).toBe(false);
        });
    });

    describe('Seeded Randomized Graph Property Sweeps', () => {
        it('maintains [0, 1] bounds, finiteness, and determinism across 50 random DAGs and 30 random cyclic graphs', () => {
            const rng = createMulberry32(20262001);
            const relations = [
                'supports',
                'contradicts',
                'extends',
                'replicates',
                'refutes',
            ] as const;

            // 50 random DAGs
            for (let t = 0; t < 50; t++) {
                const g = new EpistemicGraph();
                const n = 4 + Math.floor(rng() * 5);
                for (let i = 0; i < n; i++) {
                    g.addClaim(
                        makeClaim(`n${i}`, {
                            clusterId: rng() > 0.6 ? `cl_${Math.floor(rng() * 2)}` : undefined,
                        }),
                        rng(),
                    );
                }
                for (let i = 0; i < n; i++) {
                    for (let j = i + 1; j < n; j++) {
                        if (rng() > 0.45) {
                            g.addEdge({
                                sourceId: `n${j}`,
                                targetId: `n${i}`,
                                relation: relations[Math.floor(rng() * relations.length)],
                                weight: rng(),
                            });
                        }
                    }
                }
                expect(g.hasCycle()).toBe(false);
                const run1 = g.propagate();
                const run2 = g.propagate();
                for (const [id, val] of run1.entries()) {
                    expect(Number.isFinite(val)).toBe(true);
                    expect(val).toBeGreaterThanOrEqual(0.0);
                    expect(val).toBeLessThanOrEqual(1.0);
                    expect(val).toBe(run2.get(id));
                }
            }

            // 30 random cyclic graphs
            for (let t = 0; t < 30; t++) {
                const g = new EpistemicGraph();
                const n = 3 + Math.floor(rng() * 4);
                for (let i = 0; i < n; i++) {
                    g.addClaim(makeClaim(`c${i}`), 0.2 + 0.6 * rng());
                }
                // Force a cycle c0 -> c1 -> ... -> c0
                for (let i = 0; i < n; i++) {
                    g.addEdge({
                        sourceId: `c${i}`,
                        targetId: `c${(i + 1) % n}`,
                        relation: relations[Math.floor(rng() * relations.length)],
                        weight: 0.3 + 0.6 * rng(),
                    });
                }
                expect(g.hasCycle()).toBe(true);
                const res = g.propagate({ maxIterations: 100, damping: 0.85, tolerance: 1e-6 });
                for (const val of res.values()) {
                    expect(Number.isFinite(val)).toBe(true);
                    expect(val).toBeGreaterThanOrEqual(0.0);
                    expect(val).toBeLessThanOrEqual(1.0);
                }
            }
        });
    });
});
