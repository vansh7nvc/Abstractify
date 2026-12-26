import { describe, it, expect } from 'vitest';
import {
    DEFAULT_ALPHA_REP,
    DEFAULT_BETA_REF,
    DEFAULT_EPSILON_0,
    DEFAULT_HALF_LIFE,
    getMethodologyBaseWeight,
    getDomainHalfLife,
    calculateSampleSizeScaling,
    calculateStatisticalRigor,
    calculateTemporalDecay,
    calculateEvidenceWeight,
    calculateReplicationFactor,
    calculateConfidence,
    calculateEffectiveSampleSize,
    calculateDependenceDiscountFactor,
    calculateClusteredEvidenceWeight,
    calculateClusteredConfidence,
    derSimonianLairdPool,
    dfQuadAggregate,
    dfQuadCombine,
    calculateDFQuadConfidence,
} from '../calculus/confidence-calculus.js';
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

function makeClaim(overrides: Partial<ScientificClaim> = {}): ScientificClaim {
    return {
        id: overrides.id ?? 'c_default',
        statement: overrides.statement ?? 'Intervention reduces primary endpoint',
        scope: overrides.scope ?? { population: 'Adults' },
        methodology: overrides.methodology ?? 'RCT',
        metrics: overrides.metrics ?? { sampleSize: 2000, pValue: 0.0005 },
        sourceMetadata: overrides.sourceMetadata ?? {
            paperId: 'p_default',
            title: 'Test Study',
            authors: ['Doe et al.'],
            year: 2026,
        },
        ...overrides,
    };
}

describe('Confidence Calculus Engine - Mathematical & Axiomatic Verification', () => {
    describe('GRADE Methodological Hierarchy Base Weights', () => {
        it('strictly maintains GRADE methodological hierarchy ordering', () => {
            const metaWeight = getMethodologyBaseWeight('META');
            const rctWeight = getMethodologyBaseWeight('RCT');
            const cohortWeight = getMethodologyBaseWeight('COHORT');
            const caseControlWeight = getMethodologyBaseWeight('CASE_CONTROL');
            const crossSectionalWeight = getMethodologyBaseWeight('CROSS_SECTIONAL');
            const inVitroWeight = getMethodologyBaseWeight('IN_VITRO');
            const theoreticalWeight = getMethodologyBaseWeight('THEORETICAL');

            expect(metaWeight).toBe(1.0);
            expect(rctWeight).toBe(0.85);
            expect(metaWeight).toBeGreaterThan(rctWeight);
            expect(rctWeight).toBeGreaterThan(cohortWeight);
            expect(cohortWeight).toBeGreaterThan(caseControlWeight);
            expect(caseControlWeight).toBeGreaterThan(crossSectionalWeight);
            expect(crossSectionalWeight).toBeGreaterThan(inVitroWeight);
            expect(inVitroWeight).toBeGreaterThan(theoreticalWeight);
        });
    });

    describe('Sample Size Scaling S(n)', () => {
        it('bounds sample size scaling within [0.20, 1.00]', () => {
            expect(calculateSampleSizeScaling(0)).toBe(0.2);
            expect(calculateSampleSizeScaling(undefined)).toBe(0.2);
            expect(calculateSampleSizeScaling(-50)).toBe(0.2);
            expect(calculateSampleSizeScaling(2000)).toBeCloseTo(1.0, 2);
            expect(calculateSampleSizeScaling(1000000)).toBe(1.0);
        });

        it('demonstrates diminishing returns consistent with standard error decay', () => {
            const s10 = calculateSampleSizeScaling(10);
            const s100 = calculateSampleSizeScaling(100);
            const s1000 = calculateSampleSizeScaling(1000);
            const s10000 = calculateSampleSizeScaling(10000);

            expect(s100).toBeGreaterThan(s10);
            expect(s1000).toBeGreaterThan(s100);
            // Marginal gain from 1,000 to 10,000 should be smaller than gain from 10 to 1,000
            const gainLow = s1000 - s10;
            const gainHigh = s10000 - s1000;
            expect(gainLow).toBeGreaterThan(gainHigh);
        });
    });

    describe('Statistical Rigor Factor R_stat', () => {
        it('assigns high rigor to p < 0.001 or large Bayes Factor', () => {
            expect(calculateStatisticalRigor({ pValue: 0.0001 })).toBe(1.0);
            expect(calculateStatisticalRigor({ bayesFactor: 150 })).toBe(1.0);
        });

        it('penalizes marginally non-significant results (p >= 0.05)', () => {
            expect(calculateStatisticalRigor({ pValue: 0.05 })).toBe(0.35);
            expect(calculateStatisticalRigor({ pValue: 0.12 })).toBe(0.35);
        });

        it('defaults to neutral 0.50 when statistical parameters are unstated', () => {
            expect(calculateStatisticalRigor({})).toBe(0.5);
            expect(calculateStatisticalRigor(undefined)).toBe(0.5);
        });
    });

    describe('Temporal Obsolescence Decay V_temporal', () => {
        it('retains 1.0 for current year publications and decays exponentially with age', () => {
            const currentYear = 2026;
            expect(calculateTemporalDecay(2026, currentYear, 8.0)).toBe(1.0);
            // At half-life (8 years earlier, 2018), decay should be exactly 0.50
            expect(calculateTemporalDecay(2018, currentYear, 8.0)).toBeCloseTo(0.5, 2);
            // At 16 years earlier, decay should be 0.25
            expect(calculateTemporalDecay(2010, currentYear, 8.0)).toBeCloseTo(0.25, 2);
        });
    });

    describe('Individual Composite Evidence Weight W_i', () => {
        it('computes composite weight strictly clamped in [0.01, 1.00]', () => {
            const sampleClaim: ScientificClaim = {
                id: 'claim_1',
                statement: 'Treatment reduces endpoint',
                scope: { population: 'Adults' },
                methodology: 'RCT',
                metrics: { sampleSize: 2000, pValue: 0.0005 },
                sourceMetadata: {
                    paperId: 'p1',
                    title: 'Test RCT',
                    authors: ['Smith et al.'],
                    year: 2026,
                },
            };

            const weight = calculateEvidenceWeight(sampleClaim);
            // RCT (0.85) * S(2000)=1.0 * R_stat(p<0.001)=1.0 * Decay=1.0 = 0.85
            expect(weight).toBeCloseTo(0.85, 2);
            expect(weight).toBeLessThanOrEqual(1.0);
            expect(weight).toBeGreaterThanOrEqual(0.01);
        });
    });

    describe('Theorem 1: Strict Monotonicity of Supportive Evidence', () => {
        it('strictly increases confidence when new supportive evidence W > 0 is added', () => {
            const initialSupporting = [0.4, 0.5];
            const contradicting = [0.3];

            const initialConf = calculateConfidence(initialSupporting, contradicting, 1, 0);

            // Add new supportive evidence of weight 0.25
            const updatedConf = calculateConfidence(
                [...initialSupporting, 0.25],
                contradicting,
                1,
                0,
            );

            expect(updatedConf).toBeGreaterThan(initialConf);
        });
    });

    describe('Theorem 2: Symmetric Equilibrium & Prior Regularization', () => {
        it('converges toward 0.50 when support and contradiction masses are equal and high', () => {
            // High symmetric mass
            const heavySupport = [1.0, 1.0, 1.0, 1.0, 1.0]; // 5.0
            const heavyContradict = [1.0, 1.0, 1.0, 1.0, 1.0]; // 5.0

            const conf = calculateConfidence(heavySupport, heavyContradict, 0, 0, 0.5);
            // 5 / (5 + 5 + 0.5) = 5 / 10.5 = 0.4762
            expect(conf).toBeCloseTo(0.476, 2);
            expect(conf).toBeLessThan(0.5); // Regularized below 0.50 by prior damping
        });
    });

    describe('Theorem 3: Asymmetric Popperian Falsification Collapse', () => {
        it('collapses confidence toward 0 when failed replications accumulate', () => {
            const strongInitialSupport = [0.85, 0.85, 0.85]; // strong initial trials
            const initialConf = calculateConfidence(strongInitialSupport, [], 0, 0);
            expect(initialConf).toBeGreaterThan(0.7);

            // Accumulate 5 failed independent replications
            const collapsedConf = calculateConfidence(strongInitialSupport, [], 0, 5);
            expect(collapsedConf).toBeLessThan(0.35);

            // Accumulate 10 failed independent replications
            const completelyRefutedConf = calculateConfidence(strongInitialSupport, [], 0, 10);
            expect(completelyRefutedConf).toBeLessThan(0.3);
        });
    });

    describe('DF-QuAD Quantitative Bipolar Argumentation Semantics (Rago et al., KR 2016)', () => {
        it('satisfies Conservation Invariance: isolated arguments retain exact base score', () => {
            expect(dfQuadCombine(0.65, 0, 0)).toBeCloseTo(0.65, 4);
            expect(dfQuadCombine(0.2, 0, 0)).toBeCloseTo(0.2, 4);
            expect(dfQuadCombine(0.95, 0, 0)).toBeCloseTo(0.95, 4);
        });

        it('satisfies Symmetric Equilibrium: equal attack and support leave base score unchanged', () => {
            const v0 = 0.5;
            expect(dfQuadCombine(v0, 0.35, 0.35)).toBeCloseTo(v0, 4);
            expect(dfQuadCombine(v0, 0.8, 0.8)).toBeCloseTo(v0, 4);
        });

        it('satisfies Pure Attack penalty: reduces score proportionally to vAtt', () => {
            const v0 = 0.8;
            const vAtt = 0.4;
            // c = 0.80 - 0.80 * 0.40 = 0.48
            expect(dfQuadCombine(v0, vAtt, 0)).toBeCloseTo(0.48, 4);
        });

        it('satisfies Pure Support boost: increases score proportionally to vSupp', () => {
            const v0 = 0.4;
            const vSupp = 0.5;
            // c = 0.40 + (1 - 0.40) * 0.50 = 0.40 + 0.30 = 0.70
            expect(dfQuadCombine(v0, 0, vSupp)).toBeCloseTo(0.7, 4);
        });

        it('satisfies Strict Monotonicity under support and attack additions', () => {
            const v0 = 0.5;
            const baseResult = dfQuadCombine(v0, 0.3, 0.5); // support dominates
            const higherSupportResult = dfQuadCombine(v0, 0.3, 0.7);
            const higherAttackResult = dfQuadCombine(v0, 0.5, 0.5);

            expect(higherSupportResult).toBeGreaterThan(baseResult);
            expect(higherAttackResult).toBeLessThan(baseResult);
        });

        it('correctly aggregates multiple argument weights using bounded combination operator', () => {
            expect(dfQuadAggregate([])).toBe(0.0);
            expect(dfQuadAggregate([0.5])).toBeCloseTo(0.5, 4);
            // C([0.50, 0.50]) = 1 - (1 - 0.5)(1 - 0.5) = 1 - 0.25 = 0.75
            expect(dfQuadAggregate([0.5, 0.5])).toBeCloseTo(0.75, 4);
            // C([0.50, 0.50, 0.50]) = 1 - 0.125 = 0.875
            expect(dfQuadAggregate([0.5, 0.5, 0.5])).toBeCloseTo(0.875, 4);
        });

        it('computes end-to-end DF-QuAD confidence from weight arrays', () => {
            const conf = calculateDFQuadConfidence(0.5, [0.1], [0.85, 0.85]);
            expect(conf).toBeGreaterThan(0.75);
            expect(conf).toBeLessThanOrEqual(1.0);
        });
    });

    describe('Edge Cases', () => {
        it('returns 0.0 confidence when no evidence exists', () => {
            expect(calculateConfidence([], [])).toBe(0.0);
        });

        it('never produces NaN or out-of-bounds confidence values', () => {
            const conf = calculateConfidence([0.0001], [0.0001], 0, 0);
            expect(conf).toBeGreaterThanOrEqual(0.0);
            expect(conf).toBeLessThanOrEqual(1.0);
            expect(Number.isNaN(conf)).toBe(false);
        });

        it('handles non-finite inputs safely across calculus and DF-QuAD operators', () => {
            expect(calculateTemporalDecay(Number.NaN, 2026, Number.POSITIVE_INFINITY)).toBe(1.0);
            expect(
                calculateConfidence([Number.NaN, 0.5], [Number.NEGATIVE_INFINITY]),
            ).toBeGreaterThan(0);
            expect(dfQuadAggregate([Number.NaN, 0.5])).toBeCloseTo(0.5, 4);
            expect(dfQuadCombine(Number.NaN, Number.NaN, Number.NaN)).toBe(0.5);
        });
    });

    describe('Domain-Specific Half-Lives & Canonical Constants', () => {
        it('exports canonical defaults preserving Theorem 1-3 and benchmark calibration', () => {
            expect(DEFAULT_EPSILON_0).toBe(0.2);
            expect(DEFAULT_HALF_LIFE).toBe(12.0);
            expect(DEFAULT_ALPHA_REP).toBe(0.3);
            expect(DEFAULT_BETA_REF).toBe(0.85);
        });

        it('maps domains to expected half-lives with case-insensitive fallback', () => {
            expect(getDomainHalfLife('artificial_intelligence')).toBe(3.5);
            expect(getDomainHalfLife('Computer Science')).toBe(3.5);
            expect(getDomainHalfLife('ML')).toBe(3.5);
            expect(getDomainHalfLife('cs')).toBe(3.5);
            expect(getDomainHalfLife('ai')).toBe(3.5);
            expect(getDomainHalfLife('CS/AI')).toBe(3.5);
            expect(getDomainHalfLife('ai/cs')).toBe(3.5);
            expect(getDomainHalfLife('biomedicine')).toBe(8.0);
            expect(getDomainHalfLife('Clinical Pharmacology')).toBe(8.0);
            expect(getDomainHalfLife('cognitive_science')).toBe(12.0);
            expect(getDomainHalfLife('Physics')).toBe(25.0);
            expect(getDomainHalfLife('Mathematics & Statistics')).toBe(25.0);
            expect(getDomainHalfLife(undefined)).toBe(12.0);
            expect(getDomainHalfLife('  ')).toBe(12.0);
            expect(getDomainHalfLife('unknown_field')).toBe(12.0);
        });

        it('automatically uses domain half-life in calculateEvidenceWeight unless overridden', () => {
            const aiClaim = makeClaim({
                scope: { domain: 'artificial_intelligence' },
                sourceMetadata: {
                    paperId: 'ai_1',
                    title: 'AI Study',
                    authors: ['A'],
                    year: 2019,
                },
            });
            const physClaim = makeClaim({
                scope: { domain: 'physics' },
                sourceMetadata: {
                    paperId: 'phys_1',
                    title: 'Physics Study',
                    authors: ['B'],
                    year: 2019,
                },
            });

            const wAi = calculateEvidenceWeight(aiClaim, 2026);
            const wPhys = calculateEvidenceWeight(physClaim, 2026);
            expect(wAi).toBeLessThan(wPhys);
            expect(wAi).toBeCloseTo(0.85 * 0.25, 3); // 7 years = 2 half-lives at 3.5y -> 0.25

            // Explicit halfLife override must still be respected
            const wAiExplicit = calculateEvidenceWeight(aiClaim, 2026, 12.0);
            expect(wAiExplicit).toBeGreaterThan(wAi);
        });
    });

    describe('Replication Double-Counting Prevention & Exact Falsification Floor', () => {
        it('zeros alphaRep when replicationsInWeights is true while preserving betaRef penalty', () => {
            const withBoost = calculateConfidence([0.5, 0.5], [], 3, 0);
            const withoutDoubleCount = calculateConfidence(
                [0.5, 0.5],
                [],
                3,
                0,
                DEFAULT_EPSILON_0,
                DEFAULT_ALPHA_REP,
                DEFAULT_BETA_REF,
                { replicationsInWeights: true },
            );
            const baselineNoRep = calculateConfidence([0.5, 0.5], [], 0, 0);

            expect(withBoost).toBeGreaterThan(withoutDoubleCount);
            expect(withoutDoubleCount).toBeCloseTo(baselineNoRep, 8);

            // Refutation penalty still applies when replicationsInWeights is true
            const refuted = calculateConfidence(
                [0.5, 0.5],
                [],
                3,
                4,
                DEFAULT_EPSILON_0,
                DEFAULT_ALPHA_REP,
                DEFAULT_BETA_REF,
                { replicationsInWeights: true },
            );
            expect(refuted).toBeLessThan(withoutDoubleCount * 0.5);
        });

        it('allows calculateReplicationFactor to approach 0.0 without an artificial 0.02 floor', () => {
            const r = calculateReplicationFactor(0, 100, 0.3, 1.0);
            expect(r).toBeLessThan(0.001);
            expect(r).toBeGreaterThanOrEqual(0.0);
        });

        it('prevents double counting automatically in calculateClusteredConfidence', () => {
            const c1 = makeClaim({ id: 'c1', independentReplications: 4 });
            const c2 = makeClaim({ id: 'c2' });

            const autoSingle = calculateClusteredConfidence([c1], []);
            const sentinelSingle = calculateClusteredConfidence([c1], [], {
                replicationMode: 'sentinel',
            });
            expect(autoSingle).toBeCloseTo(sentinelSingle, 8);

            const autoEnum = calculateClusteredConfidence([c1, c2], []);
            const explicitEnum = calculateClusteredConfidence([c1, c2], [], {
                replicationMode: 'enumerated',
            });
            expect(autoEnum).toBeCloseTo(explicitEnum, 8);

            // Single claim with sentinel boost > single claim without sentinel boost
            const c1NoRep = makeClaim({ id: 'c1_norep', independentReplications: 0 });
            expect(autoSingle).toBeGreaterThan(calculateClusteredConfidence([c1NoRep], []));

            // Empty claims returns 0
            expect(calculateClusteredConfidence([], [])).toBe(0.0);

            // Two claims sharing the same clusterId retain sentinel kRep in 'auto' mode
            const dup1 = makeClaim({
                id: 'dup1',
                clusterId: 'same_trial',
                intrinsicEvidenceWeight: 0.6,
                independentReplications: 3,
            });
            const dup2 = makeClaim({
                id: 'dup2',
                clusterId: 'same_trial',
                intrinsicEvidenceWeight: 0.6,
            });
            const sameClusterAuto = calculateClusteredConfidence([dup1, dup2], []);
            const sameClusterSentinel = calculateClusteredConfidence([dup1, dup2], [], {
                replicationMode: 'sentinel',
            });
            const sameClusterEnum = calculateClusteredConfidence([dup1, dup2], [], {
                replicationMode: 'enumerated',
            });
            expect(sameClusterAuto).toBeCloseTo(sameClusterSentinel, 8);
            expect(sameClusterAuto).toBeGreaterThan(sameClusterEnum);

            // Four claims across 4 distinct clusters yield kRep = 0 in 'auto' mode
            const fourClusters = [1, 2, 3, 4].map((idx) =>
                makeClaim({
                    id: `dist_${idx}`,
                    clusterId: `cluster_${idx}`,
                    intrinsicEvidenceWeight: 0.5,
                    independentReplications: idx === 1 ? 3 : 0,
                }),
            );
            expect(calculateClusteredConfidence(fourClusters, [])).toBeCloseTo(
                calculateClusteredConfidence(fourClusters, [], { replicationMode: 'enumerated' }),
                8,
            );
        });
    });

    describe('Dependence Discounting (n_eff & Cluster Weights)', () => {
        it('satisfies exact analytical bounds for n_eff and discount factor', () => {
            expect(calculateEffectiveSampleSize(0, 0.5)).toBe(0);
            expect(calculateEffectiveSampleSize(-3, 0.5)).toBe(0);
            expect(calculateEffectiveSampleSize(1, 0.5)).toBe(1);
            expect(calculateEffectiveSampleSize(5, 0.0)).toBeCloseTo(5.0, 8);
            expect(calculateEffectiveSampleSize(5, 1.0)).toBeCloseTo(1.0, 8);
            // m=4, rho=0.5 => 4 / (1 + 3*0.5) = 4 / 2.5 = 1.6
            expect(calculateEffectiveSampleSize(4, 0.5)).toBeCloseTo(1.6, 8);

            expect(calculateDependenceDiscountFactor(1, 0.5)).toBe(1.0);
            expect(calculateDependenceDiscountFactor(4, 0.5)).toBeCloseTo(0.4, 8);
            expect(calculateDependenceDiscountFactor(4, 1.0)).toBeCloseTo(0.25, 8);
        });

        it('discounts correlated clusters sharing clusterId or registryId', () => {
            expect(calculateClusteredEvidenceWeight([])).toBe(0.0);

            const independentClaims = [
                makeClaim({ id: 'i1', intrinsicEvidenceWeight: 0.8 }),
                makeClaim({ id: 'i2', intrinsicEvidenceWeight: 0.8 }),
                makeClaim({ id: 'i3', intrinsicEvidenceWeight: 0.8 }),
            ];
            const correlatedClaims = [
                makeClaim({ id: 'd1', clusterId: 'lab_a', intrinsicEvidenceWeight: 0.8 }),
                makeClaim({ id: 'd2', clusterId: 'lab_a', intrinsicEvidenceWeight: 0.8 }),
                makeClaim({ id: 'd3', registryId: 'lab_a', intrinsicEvidenceWeight: 0.8 }),
            ];

            const wIndep = calculateClusteredEvidenceWeight(independentClaims, { rho: 0.5 });
            const wCorr = calculateClusteredEvidenceWeight(correlatedClaims, { rho: 0.5 });
            const wFullCorr = calculateClusteredEvidenceWeight(correlatedClaims, { rho: 1.0 });

            expect(wIndep).toBeCloseTo(2.4, 6);
            // 3 * 0.8 / (1 + 2 * 0.5) = 2.4 / 2 = 1.2
            expect(wCorr).toBeCloseTo(1.2, 6);
            expect(wFullCorr).toBeCloseTo(0.8, 6);

            // clusterByPaperId fallback
            const samePaper = [
                makeClaim({
                    id: 'p_1',
                    intrinsicEvidenceWeight: 0.6,
                    sourceMetadata: {
                        paperId: 'shared_paper',
                        title: 'Shared',
                        authors: ['A'],
                        year: 2026,
                    },
                }),
                makeClaim({
                    id: 'p_2',
                    intrinsicEvidenceWeight: 0.6,
                    sourceMetadata: {
                        paperId: 'shared_paper',
                        title: 'Shared',
                        authors: ['A'],
                        year: 2026,
                    },
                }),
            ];
            expect(
                calculateClusteredEvidenceWeight(samePaper, { rho: 1.0, clusterByPaperId: true }),
            ).toBeCloseTo(0.6, 6);

            // Heterogeneous cluster monotonicity, idempotence, rho clamping, and empty string safety
            const strong = makeClaim({
                id: 'h1',
                clusterId: 'c_het',
                intrinsicEvidenceWeight: 0.85,
            });
            const weak = makeClaim({
                id: 'h2',
                clusterId: 'c_het',
                intrinsicEvidenceWeight: 0.2,
            });
            expect(calculateClusteredEvidenceWeight([strong, weak], { rho: 1.0 })).toBeCloseTo(
                0.85,
                8,
            );
            expect(calculateClusteredEvidenceWeight([strong, weak], { rho: 0.5 })).toBeGreaterThan(
                0.85,
            );
            expect(calculateClusteredEvidenceWeight([strong, weak], { rho: -0.5 })).toBeCloseTo(
                1.05,
                8,
            );
            expect(calculateClusteredEvidenceWeight([strong, weak], { rho: 1.5 })).toBeCloseTo(
                0.85,
                8,
            );

            // Empty or whitespace clusterId/registryId must not collide
            const emptyTags = [
                makeClaim({
                    id: 'e1',
                    clusterId: '',
                    registryId: '  ',
                    intrinsicEvidenceWeight: 0.5,
                }),
                makeClaim({
                    id: 'e2',
                    clusterId: ' ',
                    registryId: '',
                    intrinsicEvidenceWeight: 0.5,
                }),
            ];
            expect(calculateClusteredEvidenceWeight(emptyTags, { rho: 1.0 })).toBeCloseTo(1.0, 8);
        });
    });

    describe('DerSimonian-Laird Random-Effects Meta-Analytic Pooling', () => {
        it('handles empty, single-study, and homogeneous study edge cases cleanly', () => {
            const empty = derSimonianLairdPool([]);
            expect(empty).toEqual({
                pooledEffect: 0,
                pooledVariance: 0,
                se: 0,
                tau2: 0,
                qStat: 0,
                i2: 0,
                ci95: [0, 0],
            });

            const single = derSimonianLairdPool([{ effect: 0.5, variance: 0.04 }]);
            expect(single.pooledEffect).toBeCloseTo(0.5, 6);
            expect(single.se).toBeCloseTo(0.2, 6);
            expect(single.tau2).toBe(0);
            expect(single.i2).toBe(0);
            expect(single.ci95[0]).toBeCloseTo(0.5 - 1.96 * 0.2, 6);
            expect(single.ci95[1]).toBeCloseTo(0.5 + 1.96 * 0.2, 6);

            // Identical effects => Q = 0 <= k - 1 => tau2 = 0, i2 = 0
            const homogeneous = derSimonianLairdPool([
                { effect: 0.4, variance: 0.05 },
                { effect: 0.4, variance: 0.1 },
                { effect: 0.4, variance: 0.02 },
            ]);
            expect(homogeneous.qStat).toBeCloseTo(0, 10);
            expect(homogeneous.tau2).toBe(0);
            expect(homogeneous.i2).toBe(0);
            expect(homogeneous.pooledEffect).toBeCloseTo(0.4, 8);
        });

        it('matches analytical DerSimonian-Laird formulas on heterogeneous studies', () => {
            const studies = [
                { effect: 0.2, variance: 0.04 }, // w = 25
                { effect: 0.5, variance: 0.05 }, // w = 20
                { effect: 0.8, variance: 0.02 }, // w = 50
            ];
            // Hand computation:
            // S1 = 95, S2 = 625 + 400 + 2500 = 3525
            // mu_FE = (5 + 10 + 40) / 95 = 55 / 95
            // Q = 25*(0.2 - 55/95)^2 + 20*(0.5 - 55/95)^2 + 50*(0.8 - 55/95)^2
            const s1 = 95;
            const s2 = 3525;
            const muFe = 55 / 95;
            const expectedQ =
                25 * (0.2 - muFe) ** 2 + 20 * (0.5 - muFe) ** 2 + 50 * (0.8 - muFe) ** 2;
            const expectedC = s1 - s2 / s1;
            const expectedTau2 = (expectedQ - 2) / expectedC;
            const expectedI2 = (expectedQ - 2) / expectedQ;

            const result = derSimonianLairdPool(studies);
            expect(result.qStat).toBeCloseTo(expectedQ, 8);
            expect(result.tau2).toBeCloseTo(expectedTau2, 8);
            expect(result.i2).toBeCloseTo(expectedI2, 8);
            expect(result.i2).toBeGreaterThan(0);
            expect(result.i2).toBeLessThanOrEqual(1);
            expect(result.pooledVariance).toBeGreaterThan(1 / s1); // RE variance >= FE variance
            expect(result.ci95[0]).toBeLessThan(result.pooledEffect);
            expect(result.ci95[1]).toBeGreaterThan(result.pooledEffect);
        });

        it('filters invalid studies and clamps near-zero variance safely', () => {
            const res = derSimonianLairdPool([
                { effect: Number.NaN, variance: 0.1 },
                { effect: 0.5, variance: -0.1 },
                { effect: 0.6, variance: 0 },
                { effect: 0.6, variance: 0 },
            ]);
            expect(Number.isFinite(res.pooledEffect)).toBe(true);
            expect(res.pooledEffect).toBeCloseTo(0.6, 6);
            expect(res.tau2).toBe(0);
        });
    });

    describe('Seeded Randomized Property Sweeps (250 trials per invariant)', () => {
        it('verifies Theorems 1-3 across 250 random configurations', () => {
            const rng = createMulberry32(20261001);
            for (let i = 0; i < 250; i++) {
                const wSup = [0.05 + rng() * 0.9, 0.05 + rng() * 0.9];
                const wCon = [rng() * 0.8];
                const delta = 0.01 + rng() * 0.5;
                const kRep = Math.floor(rng() * 5);

                // Theorem 1: Strict monotonicity when uncapped (< 1.0)
                const base = calculateConfidence(wSup, wCon, kRep, 0);
                const added = calculateConfidence([...wSup, delta], wCon, kRep, 0);
                if (base < 1.0) {
                    expect(added).toBeGreaterThan(base);
                }

                // Theorem 2: Symmetric equilibrium < 0.5 and monotonic convergence toward 0.5
                const wSmall = 0.1 + rng() * 2.0;
                const wLarge = wSmall + 1.0 + rng() * 10.0;
                const symSmall = calculateConfidence([wSmall], [wSmall], 0, 0);
                const symLarge = calculateConfidence([wLarge], [wLarge], 0, 0);
                expect(symSmall).toBeLessThan(0.5);
                expect(symLarge).toBeLessThan(0.5);
                expect(symLarge).toBeGreaterThan(symSmall);

                // Theorem 3: Falsification collapse under increasing kRef
                const k1 = 1 + Math.floor(rng() * 3);
                const k2 = k1 + 1 + Math.floor(rng() * 4);
                const c0 = calculateConfidence(wSup, [], kRep, 0);
                const ck1 = calculateConfidence(wSup, [], kRep, k1);
                const ck2 = calculateConfidence(wSup, [], kRep, k2);
                expect(ck1).toBeLessThan(c0);
                expect(ck2).toBeLessThanOrEqual(ck1);
                const upperBound =
                    (1 + DEFAULT_ALPHA_REP) * (1 - DEFAULT_BETA_REF * Math.tanh(k2 / 1.5));
                expect(ck2).toBeLessThanOrEqual(upperBound + 1e-12);
            }
        });

        it('verifies DF-QuAD axioms, permutation invariance, and dependence bounds across 250 trials', () => {
            const rng = createMulberry32(20261002);
            for (let i = 0; i < 250; i++) {
                const v0 = rng();
                const att = [rng(), rng(), rng()];
                const supp = [rng(), rng(), rng()];

                // Boundedness & Conservation & Symmetric equilibrium
                const out = calculateDFQuadConfidence(v0, att, supp);
                expect(out).toBeGreaterThanOrEqual(0.0);
                expect(out).toBeLessThanOrEqual(1.0);
                expect(dfQuadCombine(v0, 0, 0)).toBeCloseTo(v0, 12);
                expect(calculateDFQuadConfidence(v0, att, att)).toBeCloseTo(v0, 12);

                // Permutation invariance
                const attPerm = [att[2], att[0], att[1]];
                const suppPerm = [supp[1], supp[2], supp[0]];
                expect(calculateDFQuadConfidence(v0, attPerm, suppPerm)).toBeCloseTo(out, 12);

                // Monotonicity
                const moreSupp = calculateDFQuadConfidence(v0, att, [...supp, 0.1 + rng() * 0.8]);
                const moreAtt = calculateDFQuadConfidence(v0, [...att, 0.1 + rng() * 0.8], supp);
                expect(moreSupp).toBeGreaterThanOrEqual(out - 1e-12);
                expect(moreAtt).toBeLessThanOrEqual(out + 1e-12);

                // Dependence bounds: 1 <= n_eff <= m, discount === n_eff / m
                const m = 1 + Math.floor(rng() * 12);
                const rho = rng();
                const nEff = calculateEffectiveSampleSize(m, rho);
                const discount = calculateDependenceDiscountFactor(m, rho);
                expect(nEff).toBeGreaterThanOrEqual(1.0 - 1e-12);
                expect(nEff).toBeLessThanOrEqual(m + 1e-12);
                expect(discount).toBeCloseTo(nEff / m, 12);

                // DerSimonian-Laird invariants across random 4-study panels
                const studies = Array.from({ length: 4 }, () => ({
                    effect: -1.0 + rng() * 2.0,
                    variance: 0.01 + rng() * 0.5,
                }));
                const pool = derSimonianLairdPool(studies);
                const minE = Math.min(...studies.map((s) => s.effect));
                const maxE = Math.max(...studies.map((s) => s.effect));
                expect(pool.tau2).toBeGreaterThanOrEqual(0);
                expect(pool.qStat).toBeGreaterThanOrEqual(0);
                expect(pool.i2).toBeGreaterThanOrEqual(0);
                expect(pool.i2).toBeLessThanOrEqual(1);
                expect(pool.se).toBeGreaterThan(0);
                expect(pool.pooledEffect).toBeGreaterThanOrEqual(minE - 1e-12);
                expect(pool.pooledEffect).toBeLessThanOrEqual(maxE + 1e-12);
                expect(pool.ci95[0]).toBeLessThan(pool.pooledEffect);
                expect(pool.ci95[1]).toBeGreaterThan(pool.pooledEffect);
            }
        });
    });
});
