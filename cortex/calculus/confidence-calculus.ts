/**
 * Confidence Calculus Engine for Cortex (@abstractify/cortex)
 *
 * Implements continuous GRADE evidence weighting, bounded log-sigmoid sample size scaling,
 * statistical rigor assessment, temporal obsolescence decay, non-linear replication discounting,
 * and Bayesian prior-damped confidence estimation.
 */

import { MethodologyTier, QuantitativeMetrics, ScientificClaim } from '../types.js';

/**
 * Canonical prior damping constant (epsilon_0 = 0.20).
 *
 * Rationale: All formal calibration theorems (Theorems 1-3) require epsilon_0 > 0.
 * Empirically across the 50-scenario benchmark and 3 case studies, epsilon_0 = 0.50
 * imposes an excessive ~45% shrinkage penalty on single Phase-3 RCTs (W ~ 0.60),
 * degrading ECE from 0.1203 to 0.3305, Brier from 0.0269 to 0.1300, and dropping
 * Case Study 1 (SGLT2/CKD) from 0.9423 to 0.6879. Using epsilon_0 = 0.20 satisfies
 * Theorems 1-3 while preserving calibration across all benchmark domains.
 */
export const DEFAULT_EPSILON_0 = 0.2;
export const DEFAULT_HALF_LIFE = 12.0;
export const DEFAULT_ALPHA_REP = 0.3;
export const DEFAULT_BETA_REF = 0.85;
export const DEFAULT_CLUSTER_RHO = 0.5;

export const DOMAIN_HALF_LIVES = {
    artificial_intelligence: 3.5,
    computer_science: 3.5,
    biomedicine: 8.0,
    cognitive_science: 12.0,
    physics_mathematics: 25.0,
    default: 12.0,
} as const;

export interface ConfidenceOptions {
    /**
     * When true, independent replications are already represented as distinct claims
     * in supportingWeights, so alphaRep is zeroed out to prevent double-counting.
     */
    replicationsInWeights?: boolean;
}

export interface ClusterWeightOptions {
    /** Intra-cluster correlation rho in [0, 1] (default: 0.5). */
    rho?: number;
    /** Reference year for temporal decay (default: 2026). */
    currentYear?: number;
    /** Explicit half-life override (defaults to domain-specific half-life). */
    halfLife?: number;
    /** Fallback grouping by sourceMetadata.paperId when clusterId/registryId are absent. */
    clusterByPaperId?: boolean;
}

export interface ClusteredConfidenceOptions extends ClusterWeightOptions {
    /** Prior damping constant (default: DEFAULT_EPSILON_0 = 0.2). */
    epsilon0?: number;
    /** Override for failed replication count k_ref. */
    kRefOverride?: number;
    /**
     * Replication accounting strategy:
     * - 'auto' (default): uses sentinel k_rep when <= 1 distinct supporting cluster is present;
     *   zeros alphaRep when multiple distinct supporting clusters are enumerated.
     * - 'sentinel': applies alphaRep * tanh(k_rep / 2) using independentReplications.
     * - 'enumerated': zeros alphaRep so enumerated replication claims are not double-counted.
     */
    replicationMode?: 'auto' | 'sentinel' | 'enumerated';
}

export interface MetaAnalysisStudy {
    effect: number;
    variance: number;
}

export interface DerSimonianLairdResult {
    pooledEffect: number;
    pooledVariance: number;
    se: number;
    tau2: number;
    qStat: number;
    /** Higgins I^2 heterogeneity proportion in [0, 1]. */
    i2: number;
    ci95: [number, number];
}

export const METHODOLOGY_WEIGHTS: Record<MethodologyTier, number> = {
    META: 1.0,
    RCT: 0.85,
    COHORT: 0.65,
    CASE_CONTROL: 0.5,
    CROSS_SECTIONAL: 0.35,
    IN_VITRO: 0.25,
    THEORETICAL: 0.15,
};

/**
 * Resolves the domain-specific obsolescence half-life in years:
 * - CS / AI / ML: 3.5 years
 * - Biomedicine / Pharmacology / Clinical: 8.0 years
 * - Cognitive Science / Default: 12.0 years
 * - Physics / Mathematics / Statistics: 25.0 years
 */
export function getDomainHalfLife(domain?: string): number {
    if (!domain) {
        return DOMAIN_HALF_LIVES.default;
    }
    const normalized = domain.trim().toLowerCase();
    if (!normalized) {
        return DOMAIN_HALF_LIVES.default;
    }
    const tokens = normalized.split(/[/,\s_-]+/).filter(Boolean);
    if (
        normalized === 'cs/ai' ||
        normalized === 'ai/cs' ||
        tokens.includes('ai') ||
        tokens.includes('cs') ||
        tokens.includes('ml') ||
        normalized.includes('artificial_intelligence') ||
        normalized.includes('artificial intelligence') ||
        normalized.includes('computer') ||
        normalized.includes('machine learning') ||
        normalized.includes('deep learning')
    ) {
        return DOMAIN_HALF_LIVES.artificial_intelligence;
    }
    if (
        normalized.includes('biomed') ||
        normalized.includes('pharma') ||
        normalized.includes('medic') ||
        normalized.includes('clinical') ||
        normalized.includes('biolog') ||
        normalized.includes('epidemiol')
    ) {
        return DOMAIN_HALF_LIVES.biomedicine;
    }
    if (
        normalized.includes('phys') ||
        normalized.includes('math') ||
        normalized.includes('statistic') ||
        normalized.includes('quantum')
    ) {
        return DOMAIN_HALF_LIVES.physics_mathematics;
    }
    return DOMAIN_HALF_LIVES.default;
}

/**
 * Returns the base continuous weight for a methodology tier per GRADE standards.
 */
export function getMethodologyBaseWeight(tier: MethodologyTier): number {
    return METHODOLOGY_WEIGHTS[tier] ?? 0.15;
}

/**
 * Computes sample size scaling S(n) with diminishing returns.
 * S(n) = sMin + (1 - sMin) * min(1.0, log10(1 + n) / log10(1 + nTarget))
 */
export function calculateSampleSizeScaling(
    sampleSize?: number,
    nTarget = 2000,
    sMin = 0.2,
): number {
    if (!sampleSize || sampleSize <= 0) {
        return sMin;
    }
    const ratio = Math.log10(1 + sampleSize) / Math.log10(1 + nTarget);
    const clampedRatio = Math.min(1.0, Math.max(0.0, ratio));
    return sMin + (1.0 - sMin) * clampedRatio;
}

/**
 * Evaluates statistical rigor based on p-value, Bayes Factor, confidence interval, and power.
 */
export function calculateStatisticalRigor(metrics?: QuantitativeMetrics): number {
    if (!metrics) {
        return 0.5; // Neutral default for unstated metrics
    }

    const { pValue, bayesFactor, confidenceInterval, statisticalPower } = metrics;

    // Direct Bayes Factor priority
    if (bayesFactor !== undefined) {
        if (bayesFactor >= 100) return 1.0;
        if (bayesFactor >= 30) return 0.85;
        if (bayesFactor >= 3) return 0.7;
        return 0.35;
    }

    // High rigor: CI strictly excluding zero with adequate power (>= 80%)
    if (
        confidenceInterval &&
        confidenceInterval[0] > 0 &&
        statisticalPower !== undefined &&
        statisticalPower >= 0.8
    ) {
        return 1.0;
    }

    // p-value evaluation
    if (pValue !== undefined) {
        if (pValue < 0.001) return 1.0;
        if (pValue < 0.01) return 0.85;
        if (pValue < 0.05) return 0.7;
        return 0.35; // Marginally or statistically non-significant
    }

    return 0.5;
}

/**
 * Computes domain-specific temporal obsolescence decay.
 * V(t) = exp(- (ln(2) / halfLife) * deltaYears)
 */
export function calculateTemporalDecay(
    pubYear: number,
    currentYear = 2026,
    halfLife = DEFAULT_HALF_LIFE,
): number {
    const safePubYear = Number.isFinite(pubYear) ? pubYear : currentYear;
    const safeCurrentYear = Number.isFinite(currentYear) ? currentYear : 2026;
    const safeHalfLife = Number.isFinite(halfLife) ? Math.max(0.5, halfLife) : DEFAULT_HALF_LIFE;
    const deltaYears = Math.max(0, safeCurrentYear - safePubYear);
    const lambda = Math.LN2 / safeHalfLife;
    return Math.exp(-lambda * deltaYears);
}

/**
 * Computes the individual composite evidence weight W_i for an empirical claim.
 * When halfLife is omitted, resolves the domain-specific half-life from claim.scope?.domain.
 */
export function calculateEvidenceWeight(
    claim: ScientificClaim,
    currentYear = 2026,
    halfLife?: number,
): number {
    const mWeight = getMethodologyBaseWeight(claim.methodology);
    const sWeight = calculateSampleSizeScaling(claim.metrics?.sampleSize);
    const rWeight = calculateStatisticalRigor(claim.metrics);
    const resolvedHalfLife = halfLife ?? getDomainHalfLife(claim.scope?.domain);
    const tWeight = calculateTemporalDecay(
        claim.sourceMetadata.year,
        currentYear,
        resolvedHalfLife,
    );

    const rawWeight = mWeight * sWeight * rWeight * tWeight;
    return Math.max(0.01, Math.min(1.0, rawWeight));
}

/**
 * Calculates the non-linear replication factor R(C).
 * R(C) = (1 + alpha * tanh(kRep / 2)) * (1 - beta * tanh(kRef / 1.5))
 *
 * Note: To prevent replication double-counting, if independent replications are already
 * included as individual claims in supportingWeights, alphaRep should be set to 0.0.
 * Setting betaRef = 1.0 guarantees asymptotic collapse to zero as kRef -> infinity.
 */
export function calculateReplicationFactor(
    kRep = 0,
    kRef = 0,
    alphaRep = DEFAULT_ALPHA_REP,
    betaRef = DEFAULT_BETA_REF,
): number {
    const safeKRep = Number.isFinite(kRep) ? Math.max(0, kRep) : 0;
    const safeKRef = Number.isFinite(kRef) ? Math.max(0, kRef) : 0;
    const safeAlpha = Number.isFinite(alphaRep) ? Math.max(0, alphaRep) : DEFAULT_ALPHA_REP;
    const safeBeta = Number.isFinite(betaRef)
        ? Math.max(0, Math.min(1, betaRef))
        : DEFAULT_BETA_REF;
    const repBonus = 1 + safeAlpha * Math.tanh(safeKRep / 2.0);
    const refPenalty = 1 - safeBeta * Math.tanh(safeKRef / 1.5);
    return Math.max(0.0, repBonus * refPenalty);
}

/**
 * Computes the calibrated epistemic confidence Conf(C) in [0, 1].
 *
 * Note on Replication Accounting:
 * When independent replications are already enumerated as distinct elements in supportingWeights,
 * pass `{ replicationsInWeights: true }` (or set alphaRep = 0.0) to prevent double-counting.
 * When supportingWeights contains a sentinel claim and kRep denotes external replication trials,
 * alphaRep (default 0.30) provides the replication boost.
 */
export function calculateConfidence(
    supportingWeights: number[],
    contradictingWeights: number[],
    kRep = 0,
    kRef = 0,
    epsilon0 = DEFAULT_EPSILON_0,
    alphaRep = DEFAULT_ALPHA_REP,
    betaRef = DEFAULT_BETA_REF,
    options?: ConfidenceOptions,
): number {
    const wSup = supportingWeights.reduce(
        (sum, w) => sum + (Number.isFinite(w) && w > 0 ? w : 0),
        0,
    );
    const wCon = contradictingWeights.reduce(
        (sum, w) => sum + (Number.isFinite(w) && w > 0 ? w : 0),
        0,
    );

    if (wSup === 0 && wCon === 0) {
        return 0.0;
    }

    const safeEpsilon = Number.isFinite(epsilon0) ? Math.max(1e-9, epsilon0) : DEFAULT_EPSILON_0;
    const effectiveAlphaRep = options?.replicationsInWeights ? 0.0 : alphaRep;
    const baseCredence = wSup / (wSup + wCon + safeEpsilon);
    const replicationFactor = calculateReplicationFactor(kRep, kRef, effectiveAlphaRep, betaRef);

    const calibrated = baseCredence * replicationFactor;
    return Math.max(0.0, Math.min(1.0, calibrated));
}

/**
 * Computes cluster effective sample size:
 * n_eff(m, rho) = m / (1 + (m - 1) * rho) for m >= 1, rho in [0, 1].
 */
export function calculateEffectiveSampleSize(m: number, rho = DEFAULT_CLUSTER_RHO): number {
    if (!Number.isFinite(m) || m <= 0) {
        return 0;
    }
    if (m <= 1) {
        return m;
    }
    const clampedRho = Number.isFinite(rho)
        ? Math.max(0.0, Math.min(1.0, rho))
        : DEFAULT_CLUSTER_RHO;
    return m / (1.0 + (m - 1.0) * clampedRho);
}

/**
 * Computes per-claim dependence discount multiplier:
 * d(m, rho) = 1 / (1 + (m - 1) * rho) = n_eff / m.
 */
export function calculateDependenceDiscountFactor(m: number, rho = DEFAULT_CLUSTER_RHO): number {
    if (!Number.isFinite(m) || m <= 1) {
        return 1.0;
    }
    const clampedRho = Number.isFinite(rho)
        ? Math.max(0.0, Math.min(1.0, rho))
        : DEFAULT_CLUSTER_RHO;
    return 1.0 / (1.0 + (m - 1.0) * clampedRho);
}

/**
 * Aggregates composite evidence weights for a set of claims with cluster/registry
 * dependence discounting using descending marginal effective sample sizes
 * sum_k (n_eff(k, rho) - n_eff(k-1, rho)) * w_(k), guaranteeing strict monotonicity,
 * permutation invariance, and exact idempotence for arbitrary heterogeneous weights.
 */
export function calculateClusteredEvidenceWeight(
    claims: ScientificClaim[],
    options?: ClusterWeightOptions,
): number {
    if (!claims || claims.length === 0) {
        return 0.0;
    }
    const rho = options?.rho ?? DEFAULT_CLUSTER_RHO;
    const currentYear = options?.currentYear ?? 2026;
    const clusters = new Map<string, number[]>();

    for (let i = 0; i < claims.length; i++) {
        const claim = claims[i];
        const clusterTag = claim.clusterId?.trim() || claim.registryId?.trim();
        const key =
            clusterTag ||
            (options?.clusterByPaperId ? claim.sourceMetadata.paperId?.trim() : undefined) ||
            `__unclustered_${claim.id}_${i}`;
        const w =
            claim.intrinsicEvidenceWeight !== undefined &&
            Number.isFinite(claim.intrinsicEvidenceWeight)
                ? Math.max(0.0, Math.min(1.0, claim.intrinsicEvidenceWeight))
                : calculateEvidenceWeight(claim, currentYear, options?.halfLife);
        const existing = clusters.get(key);
        if (existing) {
            existing.push(w);
        } else {
            clusters.set(key, [w]);
        }
    }

    let totalWeight = 0.0;
    for (const weights of clusters.values()) {
        if (weights.length === 1) {
            totalWeight += weights[0];
            continue;
        }
        const sorted = [...weights].sort((a, b) => b - a);
        let prevNEff = 0.0;
        for (let idx = 0; idx < sorted.length; idx++) {
            const currNEff = calculateEffectiveSampleSize(idx + 1, rho);
            totalWeight += (currNEff - prevNEff) * sorted[idx];
            prevNEff = currNEff;
        }
    }
    return totalWeight;
}

/**
 * Computes calibrated confidence directly from claim arrays with cluster dependence
 * discounting and automatic prevention of replication double-counting.
 */
export function calculateClusteredConfidence(
    supportingClaims: ScientificClaim[],
    contradictingClaims: ScientificClaim[],
    options?: ClusteredConfidenceOptions,
): number {
    const wSup = calculateClusteredEvidenceWeight(supportingClaims, options);
    const wCon = calculateClusteredEvidenceWeight(contradictingClaims, options);

    if (wSup === 0 && wCon === 0) {
        return 0.0;
    }

    const distinctSupportClusters = new Set(
        supportingClaims.map(
            (c, idx) =>
                c.clusterId?.trim() ||
                c.registryId?.trim() ||
                (options?.clusterByPaperId ? c.sourceMetadata.paperId?.trim() : undefined) ||
                `__unclustered_${c.id}_${idx}`,
        ),
    ).size;

    const mode = options?.replicationMode ?? 'auto';
    const useEnumerated = mode === 'enumerated' || (mode === 'auto' && distinctSupportClusters > 1);

    const kRep = useEnumerated
        ? 0
        : supportingClaims.reduce(
              (max, c) =>
                  Math.max(
                      max,
                      Number.isFinite(c.independentReplications)
                          ? (c.independentReplications as number)
                          : 0,
                  ),
              0,
          );

    const kRef =
        options?.kRefOverride ??
        [...supportingClaims, ...contradictingClaims].reduce(
            (max, c) =>
                Math.max(
                    max,
                    Number.isFinite(c.failedReplications) ? (c.failedReplications as number) : 0,
                ),
            0,
        );

    return calculateConfidence(
        [wSup],
        [wCon],
        kRep,
        kRef,
        options?.epsilon0 ?? DEFAULT_EPSILON_0,
        DEFAULT_ALPHA_REP,
        DEFAULT_BETA_REF,
        { replicationsInWeights: useEnumerated },
    );
}

/**
 * DerSimonian-Laird random-effects inverse-variance meta-analytic pooling.
 * Returns pooledEffect, pooledVariance, se, tau2, qStat, Higgins I^2 in [0, 1], and 95% CI.
 */
export function derSimonianLairdPool(studies: MetaAnalysisStudy[]): DerSimonianLairdResult {
    const valid = (studies ?? [])
        .filter(
            (s) =>
                s !== null &&
                s !== undefined &&
                Number.isFinite(s.effect) &&
                Number.isFinite(s.variance) &&
                s.variance >= 0,
        )
        .map((s) => ({
            effect: s.effect,
            variance: Math.max(1e-12, s.variance),
        }));

    const k = valid.length;
    if (k === 0) {
        return {
            pooledEffect: 0,
            pooledVariance: 0,
            se: 0,
            tau2: 0,
            qStat: 0,
            i2: 0,
            ci95: [0, 0],
        };
    }

    if (k === 1) {
        const y = valid[0].effect;
        const v = valid[0].variance;
        const se = Math.sqrt(v);
        return {
            pooledEffect: y,
            pooledVariance: v,
            se,
            tau2: 0,
            qStat: 0,
            i2: 0,
            ci95: [y - 1.96 * se, y + 1.96 * se],
        };
    }

    const weights = valid.map((s) => 1.0 / s.variance);
    const s1 = weights.reduce((acc, w) => acc + w, 0);
    const s2 = weights.reduce((acc, w) => acc + w * w, 0);
    const muFE = valid.reduce((acc, s, idx) => acc + weights[idx] * s.effect, 0) / s1;
    const qStat = valid.reduce((acc, s, idx) => {
        const diff = s.effect - muFE;
        return acc + weights[idx] * diff * diff;
    }, 0);
    const c = s1 - s2 / s1;
    const tau2 = qStat <= k - 1 || c <= 1e-15 ? 0 : (qStat - (k - 1)) / c;
    const i2 =
        qStat > k - 1 && qStat > 0 ? Math.max(0.0, Math.min(1.0, (qStat - (k - 1)) / qStat)) : 0.0;

    const reWeights = valid.map((s) => 1.0 / (s.variance + tau2));
    const sumWRE = reWeights.reduce((acc, w) => acc + w, 0);
    const pooledEffect = valid.reduce((acc, s, idx) => acc + reWeights[idx] * s.effect, 0) / sumWRE;
    const pooledVariance = 1.0 / sumWRE;
    const se = Math.sqrt(pooledVariance);

    return {
        pooledEffect,
        pooledVariance,
        se,
        tau2,
        qStat,
        i2,
        ci95: [pooledEffect - 1.96 * se, pooledEffect + 1.96 * se],
    };
}

/**
 * Aggregates a set of argument strengths using the published DF-QuAD combination operator.
 * C({s_1, ..., s_m}) = 1 - prod_{j=1}^m (1 - s_j)
 * Reference: Rago, Cocarascu, & Toni (KR 2016), Definition 3.
 */
export function dfQuadAggregate(strengths: number[]): number {
    if (!strengths || strengths.length === 0) {
        return 0.0;
    }
    const product = strengths.reduce((acc, s) => {
        const safeS = Number.isFinite(s) ? s : 0.0;
        const clamped = Math.max(0.0, Math.min(1.0, safeS));
        return acc * (1.0 - clamped);
    }, 1.0);
    return Math.max(0.0, Math.min(1.0, 1.0 - product));
}

/**
 * Computes the DF-QuAD combination function c(v0, vAtt, vSupp).
 * Reference: Rago, Cocarascu, & Toni (KR 2016), Definition 4:
 * - If vAtt >= vSupp: c = v0 - v0 * (vAtt - vSupp)
 * - If vAtt < vSupp:  c = v0 + (1 - v0) * (vSupp - vAtt)
 *
 * Guarantees:
 * 1. Conservation: c(v0, 0, 0) = v0 exactly.
 * 2. Monotonicity: Increasing support increases c; increasing attack decreases c.
 * 3. Continuity: At vAtt = vSupp, c = v0 smoothly.
 * 4. Bound preservation: Output is strictly in [0.0, 1.0].
 */
export function dfQuadCombine(v0: number, vAtt: number, vSupp: number): number {
    const safeV0 = Number.isFinite(v0) ? v0 : 0.5;
    const safeAtt = Number.isFinite(vAtt) ? vAtt : 0.0;
    const safeSupp = Number.isFinite(vSupp) ? vSupp : 0.0;

    const clampedV0 = Math.max(0.0, Math.min(1.0, safeV0));
    const clampedAtt = Math.max(0.0, Math.min(1.0, safeAtt));
    const clampedSupp = Math.max(0.0, Math.min(1.0, safeSupp));

    let result: number;
    if (clampedAtt >= clampedSupp) {
        result = clampedV0 - clampedV0 * (clampedAtt - clampedSupp);
    } else {
        result = clampedV0 + (1.0 - clampedV0) * (clampedSupp - clampedAtt);
    }

    return Math.max(0.0, Math.min(1.0, result));
}

/**
 * Computes final epistemic strength under DF-QuAD semantics from raw attack and support weight lists.
 * Parameter order: (v0, attackWeights, supportWeights).
 */
export function calculateDFQuadConfidence(
    v0: number,
    attackWeights: number[],
    supportWeights: number[],
): number {
    const vAtt = dfQuadAggregate(attackWeights);
    const vSupp = dfQuadAggregate(supportWeights);
    return dfQuadCombine(v0, vAtt, vSupp);
}
