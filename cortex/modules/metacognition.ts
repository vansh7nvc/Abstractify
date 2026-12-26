/**
 * Metacognition Module for Cortex (@abstractify/cortex)
 *
 * Implements Nelson & Narens metamemory monitoring, explicit epistemic state categorization,
 * Brier score calibration, and Expected Calibration Error (ECE) computation.
 */

import { EpistemicState } from '../types.js';

export class Metacognition {
    /**
     * Categorizes understanding into one of four explicit epistemic states.
     */
    public static classifyEpistemicState(
        confidence: number,
        totalEvidenceWeight: number,
    ): EpistemicState {
        if (totalEvidenceWeight < 0.5) {
            return 'ignorant';
        }

        if (totalEvidenceWeight >= 1.5) {
            if (confidence >= 0.75 || confidence <= 0.25) {
                return 'confident';
            }
            return 'uncertain';
        }

        // totalEvidenceWeight between 0.50 and 1.50
        if (confidence >= 0.65) {
            return 'speculative';
        }

        return 'uncertain';
    }

    /**
     * Calculates the Brier score: (1/N) * sum (p_i - y_i)^2.
     * Lower is better (0.0 = perfect probabilistic calibration).
     */
    public static calculateBrierScore(predictions: number[], outcomes: (0 | 1)[]): number {
        if (predictions.length === 0 || predictions.length !== outcomes.length) {
            return 0.0;
        }

        let sumSquaredError = 0;
        for (let i = 0; i < predictions.length; i++) {
            const diff = predictions[i] - outcomes[i];
            sumSquaredError += diff * diff;
        }

        return sumSquaredError / predictions.length;
    }

    /**
     * Computes the Expected Calibration Error (ECE) across M reliability bins.
     * ECE = sum_{m=1}^M (|B_m| / N) * | acc(B_m) - conf(B_m) |
     */
    public static calculateECE(predictions: number[], outcomes: (0 | 1)[], numBins = 10): number {
        if (predictions.length === 0 || predictions.length !== outcomes.length) {
            return 0.0;
        }

        const n = predictions.length;
        const binSize = 1.0 / numBins;

        interface BinData {
            count: number;
            sumPred: number;
            sumOutcome: number;
        }

        const bins: BinData[] = Array.from({ length: numBins }, () => ({
            count: 0,
            sumPred: 0,
            sumOutcome: 0,
        }));

        for (let i = 0; i < n; i++) {
            const p = Math.max(0.0, Math.min(1.0, predictions[i]));
            const binIdx = Math.min(numBins - 1, Math.floor(p / binSize));
            bins[binIdx].count++;
            bins[binIdx].sumPred += p;
            bins[binIdx].sumOutcome += outcomes[i];
        }

        let ece = 0;
        for (let b = 0; b < numBins; b++) {
            if (bins[b].count > 0) {
                const avgConf = bins[b].sumPred / bins[b].count;
                const avgAcc = bins[b].sumOutcome / bins[b].count;
                const weight = bins[b].count / n;
                ece += weight * Math.abs(avgAcc - avgConf);
            }
        }

        return ece;
    }
}
