/**
 * Formal Epistemic Type Definitions for Cortex (@abstractify/cortex)
 * Grounded in GRADE hierarchy, Toulmin argumentation, and Bayesian calibration.
 */

export type MethodologyTier =
    | 'META' // Systematic Review & Preregistered Meta-Analysis (Weight = 1.00)
    | 'RCT' // Double-Blind Randomized Controlled Trial (Weight = 0.85)
    | 'COHORT' // Prospective Longitudinal Cohort (Weight = 0.65)
    | 'CASE_CONTROL' // Retrospective Case-Control / Observational (Weight = 0.50)
    | 'CROSS_SECTIONAL' // Cross-Sectional / Exploratory Association (Weight = 0.35)
    | 'IN_VITRO' // In Vitro / In Silico / Animal Model (Weight = 0.25)
    | 'THEORETICAL'; // Conceptual Model / Expert Opinion / Case Report (Weight = 0.15)

export type EffectSizeType =
    | 'cohens_d'
    | 'hedges_g'
    | 'odds_ratio'
    | 'relative_risk'
    | 'hazard_ratio'
    | 'correlation_r'
    | 'other';

export interface SourceSpan {
    start: number;
    end: number;
    text: string;
}

export type ClaimStance = 'supports' | 'contradicts' | 'neutral';

export interface QuantitativeMetrics {
    sampleSize?: number;
    effectSize?: number;
    effectSizeType?: EffectSizeType;
    confidenceInterval?: [number, number];
    standardError?: number;
    pValue?: number;
    bayesFactor?: number;
    statisticalPower?: number;
}

/**
 * 7-dimensional experimental scope vector (kappa) governing boundary divergence checks:
 * domain, organism, population, experimentalConditions, threshold, dosage, endpoint.
 */
export interface ClaimScope {
    population?: string;
    organism?: string;
    threshold?: string;
    dosage?: string;
    experimentalConditions?: string;
    endpoint?: string;
    domain?: string;
}

export interface PaperProvenance {
    paperId: string;
    title: string;
    authors: string[];
    year: number;
    venue?: string;
    doi?: string;
    verbatimQuote?: string;
}

export interface ScientificClaim {
    id: string;
    statement: string;
    scope: ClaimScope;
    methodology: MethodologyTier;
    metrics: QuantitativeMetrics;
    sourceMetadata: PaperProvenance;
    confidence?: number;
    epistemicState?: EpistemicState;
    independentReplications?: number;
    failedReplications?: number;
    intrinsicEvidenceWeight?: number;
    sourceSpan?: SourceSpan;
    entailmentScore?: number;
    clusterId?: string;
    registryId?: string;
    stance?: ClaimStance;
}

export type EpistemicRelationType =
    'supports' | 'contradicts' | 'extends' | 'replicates' | 'refutes';

export interface EpistemicEdge {
    id?: string;
    sourceId: string;
    targetId: string;
    relation: EpistemicRelationType;
    weight: number;
    notes?: string;
    sourceSpan?: SourceSpan;
}

export type EpistemicState =
    | 'confident' // High evidence volume, high agreement (Conf >= 0.75 or Conf <= 0.25)
    | 'uncertain' // High evidence volume, severe dialectical tension (0.35 <= Conf < 0.75)
    | 'speculative' // Low evidence volume, preliminary single study (W_total < 1.5, Conf >= 0.65)
    | 'ignorant' // Minimal or absent empirical evidence (W_total < 0.50)
    | 'refuted'; // Falsified / refuted by replicated counter-evidence or strong refutation edges

export interface BoundaryDivergence {
    parameter: string;
    thesisCondition: string;
    antithesisCondition: string;
}

export interface DialecticalReport {
    query: string;
    thesis: {
        claim: ScientificClaim;
        supportWeight: number;
    };
    antithesis?: {
        claim: ScientificClaim;
        contradictWeight: number;
    };
    synthesis: string;
    boundaryDivergence?: BoundaryDivergence;
    resolutionType:
        | 'boundary_divergence'
        | 'methodological_superiority'
        | 'genuine_crisis'
        | 'unanimous_support';
    epistemicState: EpistemicState;
    calibratedConfidence: number;
}

export interface BenchmarkScenario {
    id: string;
    domain: 'biomedicine' | 'artificial_intelligence' | 'cognitive_science';
    disputedQuestion: string;
    candidateClaims: ScientificClaim[];
    groundTruth: {
        trueConfidenceRange: [number, number];
        expectedEpistemicState: EpistemicState;
        hasGenuineContradiction: boolean;
        expectedBoundaryParameter?: string;
        expectedResolutionType:
            | 'boundary_divergence'
            | 'methodological_superiority'
            | 'genuine_crisis'
            | 'unanimous_support';
        binaryOutcomeGroundTruth: 0 | 1; // 1 if proposition held under primary conditions, 0 otherwise
    };
}

export interface ScenarioEvaluationResult {
    scenarioId: string;
    domain: string;
    predictedConfidence: number;
    predictedEpistemicState: EpistemicState;
    boundaryResolved: boolean;
    consensusFlattened: boolean;
    brierError: number;
    isWithinGroundTruthRange: boolean;
}

export interface BenchmarkEvaluationResult {
    totalScenarios: number;
    expectedCalibrationError: number; // ECE (lower is better, target < 0.15)
    brierScore: number; // Mean Brier error (lower is better, target < 0.10)
    boundaryResolutionRate: number; // Percentage of disputes where boundary condition was isolated (target > 85%)
    consensusFlatteningRate: number; // Percentage of disputes reduced to anodyne average (target < 10%)
    falseConcordanceRate: number; // False positive consensus on genuinely disputed claims (target < 10%)
    scenarioResults: ScenarioEvaluationResult[];
}

export type BaselineType = 'flat_rag' | 'react_agent' | 'autogen_debate' | 'cortex';
