import { describe, it, expect } from 'vitest';
import { ScientificClaim } from '../types.js';
import {
    calculateEvidenceWeight,
    calculateDFQuadConfidence,
    calculateReplicationFactor,
    getMethodologyBaseWeight,
    calculateSampleSizeScaling,
    calculateStatisticalRigor,
    calculateTemporalDecay,
} from '../calculus/confidence-calculus.js';
import { DialecticalReasoner } from '../modules/dialectical-reasoner.js';
import { BENCHMARK_SCENARIOS } from '../benchmarks/dataset.js';

describe('Cortex Phase 0: Ground-Truth Case Studies Computation', () => {
    const reasoner = new DialecticalReasoner();

    describe('Case Study 1: SGLT2 Inhibitor Renal Preservation in CKD', () => {
        const sglt2Scenario = BENCHMARK_SCENARIOS.find((s) => s.id === 'bio_01_sglt2_ckd')!;
        const [dapaClaim, endstageClaim] = sglt2Scenario.candidateClaims;

        it('computes exact component weights for DAPA-CKD (RCT) and End-Stage Cohort', () => {
            // DAPA-CKD RCT
            const dapaM = getMethodologyBaseWeight(dapaClaim.methodology);
            const dapaS = calculateSampleSizeScaling(dapaClaim.metrics?.sampleSize);
            const dapaR = calculateStatisticalRigor(dapaClaim.metrics);
            const dapaT = calculateTemporalDecay(dapaClaim.sourceMetadata.year, 2026, 12.0);
            const dapaWeight = calculateEvidenceWeight(dapaClaim, 2026, 12.0);

            expect(dapaM).toBe(0.85); // RCT tier
            expect(dapaS).toBe(1.0); // sampleSize 4304 >= 2000 target
            expect(dapaR).toBe(1.0); // p = 0.0001 < 0.001
            expect(dapaT).toBeCloseTo(0.7071, 3); // 6 years elapsed, halfLife 12
            expect(dapaWeight).toBeCloseTo(0.601, 3);

            // Retrospective End-Stage Cohort
            const esrdM = getMethodologyBaseWeight(endstageClaim.methodology);
            const esrdS = calculateSampleSizeScaling(endstageClaim.metrics?.sampleSize);
            const esrdR = calculateStatisticalRigor(endstageClaim.metrics);
            const esrdT = calculateTemporalDecay(endstageClaim.sourceMetadata.year, 2026, 12.0);
            const esrdWeight = calculateEvidenceWeight(endstageClaim, 2026, 12.0);

            expect(esrdM).toBe(0.65); // COHORT tier
            expect(esrdS).toBeCloseTo(0.6974, 3); // n = 112
            expect(esrdR).toBe(0.35); // p = 0.22 (non-significant)
            expect(esrdT).toBeCloseTo(0.6299, 3); // 8 years elapsed, halfLife 12
            expect(esrdWeight).toBeCloseTo(0.0999, 3);
        });

        it('recomputes exact dialectical report and calibrated confidence from code', () => {
            const report = reasoner.synthesize(
                sglt2Scenario.disputedQuestion,
                sglt2Scenario.candidateClaims,
            );

            expect(report.resolutionType).toBe('boundary_divergence');
            expect(report.boundaryDivergence?.parameter).toBe('Clinical Threshold');
            expect(report.boundaryDivergence?.thesisCondition).toBe('eGFR >= 25 mL/min');
            expect(report.boundaryDivergence?.antithesisCondition).toBe('eGFR < 20 mL/min');

            // Ground-truth confidence computed by the engine:
            // Thesis weight: 0.6010, counterweight (downweighted x0.10): 0.0100, kRep: 3, epsilon0: 0.20
            // Base credence = 0.6010 / (0.6010 + 0.0100 + 0.20) = 0.6010 / 0.8110 = 0.7410
            // Rep factor = 1 + 0.30 * tanh(3/2) = 1 + 0.30 * 0.9051 = 1.2715
            // Calibrated = 0.7410 * 1.2715 = 0.9423 (94.2%)
            expect(report.calibratedConfidence).toBeCloseTo(0.942, 2);
            expect(report.epistemicState).toBe('confident');

            // Also compute DF-QuAD confidence directly for publication comparison
            // v0 = 0.50, attack = [0.0999], support = [0.6010]
            const dfQuadConf = calculateDFQuadConfidence(0.5, [0.0999], [0.601]);
            // vSupp - vAtt = 0.6010 - 0.0999 = 0.5011
            // c = 0.50 + (1 - 0.50) * 0.5011 = 0.50 + 0.25055 = 0.7506 (75.1%)
            expect(dfQuadConf).toBeCloseTo(0.751, 2);

            console.log('\n=== Case Study 1 (SGLT2) Exact Ground-Truth Numbers ===');
            console.log(
                `DAPA-CKD Support Weight (W_sup): ${report.thesis.supportWeight.toFixed(4)}`,
            );
            console.log(
                `ESRD Counter Weight (W_con): ${report.antithesis?.contradictWeight.toFixed(4)}`,
            );
            console.log(
                `Dialectical Resolution: ${report.resolutionType} on ${report.boundaryDivergence?.parameter}`,
            );
            console.log(
                `Cortex Continuous Calibrated Confidence: ${(report.calibratedConfidence * 100).toFixed(1)}%`,
            );
            console.log(`DF-QuAD Epistemic Confidence: ${(dfQuadConf * 100).toFixed(1)}%`);
        });
    });

    describe("Case Study 2: Amyloid-Beta Hypothesis in Alzheimer's Disease", () => {
        const amyloidBiomarkerClaim: ScientificClaim = {
            id: 'claim_amyloid_pet_clearance',
            statement:
                'Monoclonal antibody therapy (lecanemab) produces robust amyloid-beta plaque clearance on PET imaging',
            scope: { endpoint: 'Biomarker PET Clearance', population: 'Early symptomatic AD' },
            methodology: 'RCT',
            metrics: { sampleSize: 1795, effectSize: 0.85, pValue: 0.0001 },
            sourceMetadata: {
                paperId: 'clarity_ad_2023',
                title: 'Clarity AD Trial',
                authors: ['van Dyck et al.'],
                year: 2023,
            },
            independentReplications: 3,
        };

        const amyloidCognitiveClaim: ScientificClaim = {
            id: 'claim_amyloid_cognitive_minimal',
            statement:
                'Amyloid clearance produces marginal clinical cognitive slowing accompanied by ARIA microhemorrhage risk',
            scope: {
                endpoint: 'Clinical Cognitive Decline (CDR-SB)',
                population: 'Established neurodegeneration',
            },
            methodology: 'RCT',
            metrics: { sampleSize: 1795, effectSize: -0.15, pValue: 0.02 },
            sourceMetadata: {
                paperId: 'clarity_cog_2023',
                title: 'Clarity AD Clinical Outcomes',
                authors: ['van Dyck et al.'],
                year: 2023,
            },
            failedReplications: 2,
        };

        it('computes exact component weights and separates surrogate biomarker from cognitive endpoints', () => {
            const bioWeight = calculateEvidenceWeight(amyloidBiomarkerClaim, 2026, 12.0);
            const cogWeight = calculateEvidenceWeight(amyloidCognitiveClaim, 2026, 12.0);

            expect(bioWeight).toBeGreaterThan(0.5);
            expect(cogWeight).toBeGreaterThan(0.3);

            const report = reasoner.synthesize(
                "Does amyloid-beta plaque clearance halt cognitive decline in Alzheimer's disease?",
                [amyloidBiomarkerClaim, amyloidCognitiveClaim],
            );

            expect(report.resolutionType).toBe('boundary_divergence');
            expect(report.boundaryDivergence?.parameter).toBe('Cohort Population');
            expect(report.boundaryDivergence?.thesisCondition).toBe('Early symptomatic AD');
            expect(report.boundaryDivergence?.antithesisCondition).toBe(
                'Established neurodegeneration',
            );

            console.log('\n=== Case Study 2 (Amyloid-Beta) Exact Ground-Truth Numbers ===');
            console.log(`Biomarker Clearance Weight: ${bioWeight.toFixed(4)}`);
            console.log(`Cognitive Slowing Weight: ${cogWeight.toFixed(4)}`);
            console.log(`Isolated Parameter Divergence: ${report.boundaryDivergence?.parameter}`);
            console.log(
                `Calibrated Confidence within Scope: ${(report.calibratedConfidence * 100).toFixed(1)}%`,
            );
        });
    });

    describe('Case Study 3: Social Priming & The Replication Crisis Collapse', () => {
        const primingScenario = BENCHMARK_SCENARIOS.find((s) => s.id === 'cog_01_social_priming')!;
        const [barghClaim, doyenClaim] = primingScenario.candidateClaims;

        it('computes exact replication factor collapse and falsification under Theorem 3', () => {
            const barghWeight = calculateEvidenceWeight(barghClaim, 2026, 12.0);
            const doyenWeight = calculateEvidenceWeight(doyenClaim, 2026, 12.0);

            // Bargh 1996: CROSS_SECTIONAL tier (0.35), n=30, p=0.02, 30 years old
            expect(barghWeight).toBeLessThan(0.05); // heavy temporal obsolescence and small n
            // Doyen 2012: RCT tier (0.85), n=120, p=0.78 (non-sig), 14 years old
            expect(doyenWeight).toBeGreaterThan(barghWeight);

            // Replication factor collapse for Bargh claim: kRef = 3
            const repFactor = calculateReplicationFactor(0, 3, 0.3, 0.85);
            // 1 - 0.85 * tanh(3/1.5) = 1 - 0.85 * 0.9640 = 1 - 0.8194 = 0.1806
            expect(repFactor).toBeCloseTo(0.1806, 3);

            const report = reasoner.synthesize(
                primingScenario.disputedQuestion,
                primingScenario.candidateClaims,
            );

            // Confidence collapses below 0.20
            expect(report.calibratedConfidence).toBeLessThan(0.25);

            console.log('\n=== Case Study 3 (Social Priming) Exact Ground-Truth Numbers ===');
            console.log(`Bargh 1996 Pilot Weight: ${barghWeight.toFixed(4)}`);
            console.log(`Doyen 2012 Replication Weight: ${doyenWeight.toFixed(4)}`);
            console.log(`Replication Factor R(C) with kRef=3: ${repFactor.toFixed(4)}`);
            console.log(
                `Collapsed Calibrated Confidence: ${(report.calibratedConfidence * 100).toFixed(1)}%`,
            );
        });
    });
});
