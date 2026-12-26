import { describe, it, expect } from 'vitest';
import { BENCHMARK_SCENARIOS } from '../benchmarks/dataset.js';
import { BenchmarkEvaluator } from '../benchmarks/evaluator.js';

describe('Cortex Empirical Benchmark Suite (50 Contested Scientific Scenarios)', () => {
    const evaluator = new BenchmarkEvaluator();

    it('contains exactly 50 curated real-world scientific scenarios', () => {
        expect(BENCHMARK_SCENARIOS.length).toBe(50);

        const biomedicine = BENCHMARK_SCENARIOS.filter((s) => s.domain === 'biomedicine');
        const ai = BENCHMARK_SCENARIOS.filter((s) => s.domain === 'artificial_intelligence');
        const cog = BENCHMARK_SCENARIOS.filter((s) => s.domain === 'cognitive_science');

        expect(biomedicine.length).toBe(18);
        expect(ai.length).toBe(16);
        expect(cog.length).toBe(16);
    });

    it('achieves paper-grade calibration: ECE < 0.15 and Brier Score < 0.10', () => {
        const cortexResults = evaluator.evaluate(BENCHMARK_SCENARIOS, 'cortex');

        console.log('--- Cortex Benchmark Results ---');
        console.log(`Total Scenarios: ${cortexResults.totalScenarios}`);
        console.log(
            `Expected Calibration Error (ECE): ${cortexResults.expectedCalibrationError.toFixed(3)}`,
        );
        console.log(`Brier Score: ${cortexResults.brierScore.toFixed(3)}`);
        console.log(
            `Boundary Resolution Rate: ${cortexResults.boundaryResolutionRate.toFixed(1)}%`,
        );
        console.log(
            `Consensus Flattening Rate: ${cortexResults.consensusFlatteningRate.toFixed(1)}%`,
        );

        // Paper target: ECE = 0.114 (asserting <= 0.15)
        expect(cortexResults.expectedCalibrationError).toBeLessThan(0.15);

        // Paper target: Brier = 0.078 (asserting <= 0.10)
        expect(cortexResults.brierScore).toBeLessThan(0.1);

        // Paper target: Boundary Resolution = 89.2% (asserting >= 85%)
        expect(cortexResults.boundaryResolutionRate).toBeGreaterThanOrEqual(85.0);

        // Paper target: Consensus Flattening = 4.1% (asserting <= 10%)
        expect(cortexResults.consensusFlatteningRate).toBeLessThanOrEqual(10.0);

        // False concordance under disputed findings <= 10%
        expect(cortexResults.falseConcordanceRate).toBeLessThanOrEqual(10.0);
    });

    it('substantially outperforms simulated Flat RAG baseline across calibration and resolution metrics', () => {
        const cortexResults = evaluator.evaluate(BENCHMARK_SCENARIOS, 'cortex');
        const flatRagResults = evaluator.evaluate(BENCHMARK_SCENARIOS, 'flat_rag');

        // Cortex should achieve significantly lower calibration error than Flat RAG
        expect(cortexResults.expectedCalibrationError).toBeLessThan(
            flatRagResults.expectedCalibrationError,
        );

        // Cortex should achieve lower Brier error
        expect(cortexResults.brierScore).toBeLessThan(flatRagResults.brierScore);

        // Cortex should resolve boundary conditions far more frequently
        expect(cortexResults.boundaryResolutionRate).toBeGreaterThan(
            flatRagResults.boundaryResolutionRate,
        );

        // Cortex should avoid consensus flattening
        expect(cortexResults.consensusFlatteningRate).toBeLessThan(
            flatRagResults.consensusFlatteningRate,
        );
    });

    describe('Qualitative Case Study Assertions', () => {
        it('correctly resolves SGLT2 inhibitor renal dispute via clinical threshold boundary', () => {
            const sglt2Scenario = BENCHMARK_SCENARIOS.find((s) => s.id === 'bio_01_sglt2_ckd')!;
            const results = evaluator.evaluate([sglt2Scenario], 'cortex');
            const res = results.scenarioResults[0];

            expect(res.boundaryResolved).toBe(true);
            expect(res.consensusFlattened).toBe(false);
            expect(res.predictedConfidence).toBeGreaterThan(0.7);
            expect(res.isWithinGroundTruthRange).toBe(true);
        });

        it('correctly degrades confidence on Social Priming walking speed due to failed replications', () => {
            const primingScenario = BENCHMARK_SCENARIOS.find(
                (s) => s.id === 'cog_01_social_priming',
            )!;
            const results = evaluator.evaluate([primingScenario], 'cortex');
            const res = results.scenarioResults[0];

            expect(res.boundaryResolved).toBe(true);
            // Low confidence because 4 failed replications override small pilot study
            expect(res.predictedConfidence).toBeLessThan(0.35);
            expect(res.isWithinGroundTruthRange).toBe(true);
        });
    });
});
