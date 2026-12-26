/**
 * Dialectical Reasoner for Cortex (@abstractify/cortex)
 *
 * Implements Hegelian-Toulmin dialectical synthesis:
 * Thesis (dominant affirmative claim) -> Antithesis (rigorous counter-claim) -> Synthesis (boundary resolution).
 * Prevents consensus flattening by isolating parameter divergence (Delta kappa).
 */

import {
    DialecticalReport,
    ScientificClaim,
    BoundaryDivergence,
    EpistemicState,
} from '../types.js';
import {
    calculateEvidenceWeight,
    calculateConfidence,
    getMethodologyBaseWeight,
} from '../calculus/confidence-calculus.js';

export class DialecticalReasoner {
    /**
     * Resolves a scientific dispute across a collection of claims into a structured dialectical report.
     */
    public synthesize(query: string, claims: ScientificClaim[]): DialecticalReport {
        if (!claims || claims.length === 0) {
            return {
                query,
                thesis: {
                    claim: {
                        id: 'empty_claim',
                        statement: 'No empirical claims available for inquiry',
                        scope: {},
                        methodology: 'THEORETICAL',
                        metrics: {},
                        sourceMetadata: { paperId: 'none', title: 'None', authors: [], year: 2026 },
                    },
                    supportWeight: 0,
                },
                synthesis: 'Insufficient empirical literature to formulate a thesis or antithesis.',
                resolutionType: 'genuine_crisis',
                epistemicState: 'ignorant',
                calibratedConfidence: 0.0,
            };
        }

        // Partition claims into supportive vs contradictory
        const supportive: { claim: ScientificClaim; weight: number }[] = [];
        const contradictory: { claim: ScientificClaim; weight: number }[] = [];

        for (const claim of claims) {
            const weight = calculateEvidenceWeight(claim);
            const text = (claim.statement + ' ' + (claim.scope.threshold || '')).toLowerCase();

            // Semantic check for opposing stance or negative effect
            const isContradiction =
                text.includes('not') ||
                text.includes('fails') ||
                text.includes('no significant') ||
                text.includes('non-significant') ||
                text.includes('ineffective') ||
                text.includes('degrades') ||
                text.includes('contradicts') ||
                text.includes('refutes') ||
                (claim.metrics?.effectSize !== undefined &&
                    claim.metrics.effectSize <= 0 &&
                    claim.metrics.pValue !== undefined &&
                    claim.metrics.pValue < 0.05);

            if (isContradiction) {
                contradictory.push({ claim, weight });
            } else {
                supportive.push({ claim, weight });
            }
        }

        // Sort descending by weight
        supportive.sort((a, b) => b.weight - a.weight);
        contradictory.sort((a, b) => b.weight - a.weight);

        // Case 1: Unanimous supportive consensus
        if (contradictory.length === 0 && supportive.length > 0) {
            const topClaim = supportive[0].claim;
            const supWeights = supportive.map((s) => s.weight);
            const confidence = calculateConfidence(
                supWeights,
                [],
                topClaim.independentReplications ?? 1,
                0,
            );

            return {
                query,
                thesis: { claim: topClaim, supportWeight: supportive[0].weight },
                synthesis: `Unanimous empirical literature supports proposition: "${topClaim.statement}".`,
                resolutionType: 'unanimous_support',
                epistemicState: confidence >= 0.75 ? 'confident' : 'speculative',
                calibratedConfidence: confidence,
            };
        }

        // Case 2: Unanimous contradictory consensus (Thesis is negative)
        if (supportive.length === 0 && contradictory.length > 0) {
            const topClaim = contradictory[0].claim;
            const conWeights = contradictory.map((c) => c.weight);
            const confidence = calculateConfidence(
                [],
                conWeights,
                0,
                topClaim.failedReplications ?? 1,
            );

            return {
                query,
                thesis: { claim: topClaim, supportWeight: 0 },
                antithesis: { claim: topClaim, contradictWeight: contradictory[0].weight },
                synthesis: `Literature unanimously refutes proposition: "${topClaim.statement}".`,
                resolutionType: 'unanimous_support',
                epistemicState: 'confident',
                calibratedConfidence: confidence,
            };
        }

        // Case 3: Genuine dialectical dispute (both supportive and contradictory present)
        const thesisEntry = supportive[0];
        const antithesisEntry = contradictory[0];

        const boundaryDivergence = this.detectParameterDivergence(
            thesisEntry.claim,
            antithesisEntry.claim,
        );

        const thesisMethodWeight = getMethodologyBaseWeight(thesisEntry.claim.methodology);
        const antithesisMethodWeight = getMethodologyBaseWeight(antithesisEntry.claim.methodology);

        let resolutionType: DialecticalReport['resolutionType'];
        let synthesis: string;
        let epistemicState: EpistemicState;
        let confidence: number;

        if (boundaryDivergence) {
            resolutionType = 'boundary_divergence';
            synthesis =
                `The apparent conflict is resolved by boundary condition divergence on ${boundaryDivergence.parameter}: ` +
                `Thesis holds under (${boundaryDivergence.thesisCondition}) with weight ${thesisEntry.weight.toFixed(2)}, ` +
                `whereas Antithesis applies under (${boundaryDivergence.antithesisCondition}) with weight ${antithesisEntry.weight.toFixed(2)}.`;

            // Within the validated thesis scope, confidence is grounded in the thesis's supportive evidence and independent replications
            confidence = calculateConfidence(
                [thesisEntry.weight],
                [antithesisEntry.weight * 0.1], // downweight counter-finding outside the thesis's boundary
                thesisEntry.claim.independentReplications ?? 0,
                thesisEntry.claim.failedReplications ?? 0,
            );
            epistemicState = confidence >= 0.65 ? 'confident' : 'uncertain';
        } else if (
            antithesisMethodWeight >= thesisMethodWeight + 0.25 ||
            ((antithesisEntry.claim.independentReplications ?? 0) >= 3 &&
                (thesisEntry.claim.failedReplications ?? 0) >= 2)
        ) {
            // Antithesis methodologically refutes or overturns Thesis (e.g. multi-lab RCT refutes pilot study)
            resolutionType = 'methodological_superiority';
            synthesis =
                `Methodological hierarchy resolves divergence: Antithesis employs superior design ` +
                `(${antithesisEntry.claim.methodology}, weight ${antithesisEntry.weight.toFixed(2)}) refuting Thesis ` +
                `(${thesisEntry.claim.methodology}, weight ${thesisEntry.weight.toFixed(2)}).`;

            confidence = calculateConfidence(
                [thesisEntry.weight],
                [antithesisEntry.weight],
                0,
                Math.max(1, antithesisEntry.claim.independentReplications ?? 3),
            );
            epistemicState = 'confident';
        } else if (thesisMethodWeight >= antithesisMethodWeight + 0.25) {
            // Thesis methodologically dominates Antithesis
            resolutionType = 'methodological_superiority';
            synthesis =
                `Methodological hierarchy resolves divergence: Thesis employs superior design ` +
                `(${thesisEntry.claim.methodology}, weight ${thesisEntry.weight.toFixed(2)}) compared to Antithesis ` +
                `(${antithesisEntry.claim.methodology}, weight ${antithesisEntry.weight.toFixed(2)}).`;

            confidence = calculateConfidence(
                [thesisEntry.weight],
                [antithesisEntry.weight],
                thesisEntry.claim.independentReplications ?? 2,
                0,
            );
            epistemicState = 'confident';
        } else {
            resolutionType = 'genuine_crisis';
            synthesis =
                `Active scientific crisis: Both Thesis (weight ${thesisEntry.weight.toFixed(2)}) and Antithesis ` +
                `(weight ${antithesisEntry.weight.toFixed(2)}) present rigorous, conflicting findings with no clear boundary resolution. ` +
                `Further independent preregistered replications required.`;

            confidence = calculateConfidence(
                [thesisEntry.weight],
                [antithesisEntry.weight],
                thesisEntry.claim.independentReplications ?? 0,
                antithesisEntry.claim.failedReplications ?? 0,
            );
            epistemicState = 'uncertain';
        }

        return {
            query,
            thesis: { claim: thesisEntry.claim, supportWeight: thesisEntry.weight },
            antithesis: { claim: antithesisEntry.claim, contradictWeight: antithesisEntry.weight },
            synthesis,
            boundaryDivergence,
            resolutionType,
            epistemicState,
            calibratedConfidence: confidence,
        };
    }

    /**
     * Inspects scope attributes to identify parameter divergence between thesis and antithesis.
     */
    private detectParameterDivergence(
        thesis: ScientificClaim,
        antithesis: ScientificClaim,
    ): BoundaryDivergence | undefined {
        // 1. Clinical Threshold Divergence (e.g. eGFR threshold)
        if (
            thesis.scope.threshold &&
            antithesis.scope.threshold &&
            thesis.scope.threshold !== antithesis.scope.threshold
        ) {
            return {
                parameter: 'Clinical Threshold',
                thesisCondition: thesis.scope.threshold,
                antithesisCondition: antithesis.scope.threshold,
            };
        }

        // 2. Population Divergence (e.g. adults vs pediatric or elderly)
        if (
            thesis.scope.population &&
            antithesis.scope.population &&
            thesis.scope.population !== antithesis.scope.population
        ) {
            return {
                parameter: 'Cohort Population',
                thesisCondition: thesis.scope.population,
                antithesisCondition: antithesis.scope.population,
            };
        }

        // 3. Experimental Conditions / In Vitro vs In Vivo / Model Architecture Scale
        if (
            thesis.scope.experimentalConditions &&
            antithesis.scope.experimentalConditions &&
            thesis.scope.experimentalConditions !== antithesis.scope.experimentalConditions
        ) {
            return {
                parameter: 'Experimental Setting',
                thesisCondition: thesis.scope.experimentalConditions,
                antithesisCondition: antithesis.scope.experimentalConditions,
            };
        }

        // 4. Dosage divergence
        if (
            thesis.scope.dosage &&
            antithesis.scope.dosage &&
            thesis.scope.dosage !== antithesis.scope.dosage
        ) {
            return {
                parameter: 'Dosage / Exposure Level',
                thesisCondition: thesis.scope.dosage,
                antithesisCondition: antithesis.scope.dosage,
            };
        }

        return undefined;
    }
}
