/**
 * Module 1: Grounded Perception for Cortex (@abstractify/cortex)
 *
 * Deterministic offline claim extraction, verbatim source-span verification,
 * GRADE methodology classification, quantitative metric parsing, 7-dimensional
 * experimental scope extraction, and pluggable LLM adapter integration.
 */

import {
    ClaimScope,
    ClaimStance,
    EffectSizeType,
    MethodologyTier,
    PaperProvenance,
    QuantitativeMetrics,
    ScientificClaim,
    SourceSpan,
} from '../types.js';

export interface PerceptionExtractionOptions {
    domain?: string;
    minSegmentLength?: number;
    maxClaims?: number;
    defaultMethodology?: MethodologyTier;
}

export interface SourceGroundingResult {
    grounded: boolean;
    spanMatched: boolean;
    entailmentScore: number;
    issues: string[];
}

export interface PerceptionExtractor {
    extractClaims(
        text: string,
        provenance: PaperProvenance,
        options?: PerceptionExtractionOptions,
    ): Promise<ScientificClaim[]>;
}

const ABBREVIATION_SUFFIX_RE =
    /\b(?:et\s+al|e\.g|i\.e|vs|fig|eq|dr|prof|no|approx|ca|al|st|ref|vol|pp)\.$/i;

const NEGATION_CUE_RE =
    /\b(?:does\s+not|did\s+not|do\s+not|cannot|can\s+not|no\s+significant|non-significant|not\s+significant|fails\s+to|failed\s+to|ineffective|no\s+benefit|no\s+survival\s+benefit|no\s+effect|indistinguishable\s+from\s+zero|degrades|refutes|contradicts|lacks|no\s+difference|absence\s+of|not\s+associated|null\s+effect)\b/i;

const POSITIVE_FINDING_RE =
    /\b(?:reduces|reduced|reduction|attenuates|attenuated|attenuation|improves|improved|improvement|enhances|enhanced|enhancement|increases|increased|demonstrates|demonstrated|confirms|confirmed|replicates|replicated|prevents|prevented|prevention|clears|cleared|restores|restored|prolongs|prolonged|matches|outperforms|outperformed|preserves|preserved|preservation|lowers|lowered|protects|protected|benefit|efficacy)\b/i;

const STOPWORDS = new Set([
    'the',
    'and',
    'for',
    'that',
    'with',
    'this',
    'from',
    'were',
    'was',
    'are',
    'have',
    'has',
    'had',
    'been',
    'being',
    'into',
    'than',
    'then',
    'when',
    'where',
    'which',
    'while',
    'their',
    'there',
    'these',
    'those',
    'such',
    'over',
    'under',
    'between',
    'among',
    'across',
    'within',
    'without',
    'about',
    'after',
    'before',
    'during',
    'through',
    'study',
    'trial',
    'results',
    'showed',
    'reported',
    'found',
    'observed',
    'significant',
    'significantly',
]);

function clamp01(value: number): number {
    if (!Number.isFinite(value)) {
        return 0.0;
    }
    return Math.max(0.0, Math.min(1.0, value));
}

function normalizeToken(token: string): string {
    if (token.length > 5 && token.endsWith('ing')) {
        return token.slice(0, -3);
    }
    if (token.length > 4 && token.endsWith('ed')) {
        return token.slice(0, -2);
    }
    if (token.length > 4 && token.endsWith('es')) {
        return token.slice(0, -2);
    }
    if (token.length > 3 && token.endsWith('s')) {
        return token.slice(0, -1);
    }
    return token;
}

function tokenizeContent(text: string): string[] {
    const rawTokens = text.toLowerCase().match(/[a-z]{3,}/g) ?? [];
    return rawTokens.filter((token) => !STOPWORDS.has(token)).map((token) => normalizeToken(token));
}

/**
 * Segments scientific prose into trimmed SourceSpans while preserving the exact invariant
 * `text.slice(span.start, span.end) === span.text` and avoiding splits on decimals or abbreviations.
 */
export function segmentSentencesWithSpans(text: string): SourceSpan[] {
    if (!text) {
        return [];
    }

    const spans: SourceSpan[] = [];
    let segStart = 0;

    const pushTrimmedSpan = (rawStart: number, rawEnd: number): void => {
        let start = rawStart;
        let end = rawEnd;
        while (start < end && /\s/.test(text[start])) {
            start++;
        }
        while (end > start && /\s/.test(text[end - 1])) {
            end--;
        }
        if (end > start) {
            spans.push({
                start,
                end,
                text: text.slice(start, end),
            });
        }
    };

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];

        if (ch === '\n' || ch === '\r') {
            pushTrimmedSpan(segStart, i);
            segStart = i + 1;
            continue;
        }

        if (ch === '!' || ch === '?') {
            const nextCh = text[i + 1];
            if (nextCh === undefined || /\s/.test(nextCh)) {
                pushTrimmedSpan(segStart, i + 1);
                segStart = i + 1;
            }
            continue;
        }

        if (ch === '.') {
            const prevCh = i > 0 ? text[i - 1] : '';
            const nextCh = i + 1 < text.length ? text[i + 1] : '';

            // Skip decimal numbers (e.g. 0.001, 25.0)
            if (/\d/.test(prevCh) && /\d/.test(nextCh)) {
                continue;
            }

            // Skip intra-abbreviation periods (e.g., e.g., i.e., U.S.)
            if (nextCh !== '' && !/[\s"')\]}]/.test(nextCh)) {
                continue;
            }

            // Skip common scientific/academic abbreviations
            const lookbehind = text.slice(Math.max(0, i - 12), i + 1);
            if (ABBREVIATION_SUFFIX_RE.test(lookbehind)) {
                continue;
            }

            // Consume optional closing punctuation immediately after period
            let endPos = i + 1;
            while (endPos < text.length && /["')\]}]/.test(text[endPos])) {
                endPos++;
            }

            const afterEnd = text[endPos];
            if (afterEnd === undefined || /\s/.test(afterEnd)) {
                pushTrimmedSpan(segStart, endPos);
                segStart = endPos;
                i = endPos - 1;
            }
        }
    }

    if (segStart < text.length) {
        pushTrimmedSpan(segStart, text.length);
    }

    return spans;
}

/**
 * Extracts quantitative statistical metrics from a scientific sentence or span.
 */
export function extractMetricsFromText(text: string): QuantitativeMetrics {
    const metrics: QuantitativeMetrics = {};

    // Sample size
    const nPatterns = [
        /\b[nN]\s*=\s*(\d[\d,]*)\b/,
        /\b(?:sample\s+size(?:\s+of)?|total\s+of|enrolled|across)\s+(\d[\d,]*)\s*(?:patients|participants|subjects|adults|elderly|individuals|samples|trials|laboratories|labs|cases)?\b/i,
        /\b(\d[\d,]*)\s+(?:patients|participants|subjects|adults|elderly|individuals|humans|mice|rats|samples)\b/i,
    ];
    for (const pattern of nPatterns) {
        const match = text.match(pattern);
        if (match && match[1]) {
            const parsed = Number.parseInt(match[1].replace(/,/g, ''), 10);
            if (Number.isFinite(parsed) && parsed > 0) {
                metrics.sampleSize = parsed;
                break;
            }
        }
    }

    // p-value
    const pMatch = text.match(
        /\bp(?:-value)?\s*(?:of\s*)?(<=|>=|=|<|>)\s*(0?\.\d+(?:e-?\d+)?|\d+(?:\.\d+)?e-\d+)\b/i,
    );
    if (pMatch) {
        const op = pMatch[1];
        const rawP = Number.parseFloat(pMatch[2]);
        if (Number.isFinite(rawP) && rawP >= 0) {
            const adjusted = op === '<' ? rawP * 0.9 : rawP;
            metrics.pValue = clamp01(adjusted);
        }
    }

    // Effect size & type
    const effectExtractors: Array<{ regex: RegExp; type: EffectSizeType; scale?: number }> = [
        { regex: /(?:cohen'?s?\s+)?\bd\s*=\s*(-?\d+(?:\.\d+)?)/i, type: 'cohens_d' },
        { regex: /(?:hedges'?\s+)?\bg\s*=\s*(-?\d+(?:\.\d+)?)/i, type: 'hedges_g' },
        { regex: /\b(?:OR|odds\s+ratio)\s*(?:=|of)?\s*(-?\d+(?:\.\d+)?)/i, type: 'odds_ratio' },
        {
            regex: /\b(?:RR|relative\s+risk)\s*(?:=|of)?\s*(-?\d+(?:\.\d+)?)/i,
            type: 'relative_risk',
        },
        {
            regex: /\b(?:HR|hazard\s+ratio)\s*(?:=|of)?\s*(-?\d+(?:\.\d+)?)/i,
            type: 'hazard_ratio',
        },
        { regex: /\br\s*=\s*(-?0?\.\d+|-?1(?:\.0+)?)\b/, type: 'correlation_r' },
        { regex: /\b(?:effect\s+size|delta)\s*(?:=|of)?\s*(-?\d+(?:\.\d+)?)/i, type: 'other' },
        {
            regex: /\b(\d+(?:\.\d+)?)%\s+(?:reduction|decrease|lower|risk\s+reduction|improvement)\b/i,
            type: 'other',
            scale: 0.01,
        },
    ];
    for (const extractor of effectExtractors) {
        const match = text.match(extractor.regex);
        if (match && match[1]) {
            const val = Number.parseFloat(match[1]);
            if (Number.isFinite(val)) {
                metrics.effectSize = extractor.scale ? val * extractor.scale : val;
                metrics.effectSizeType = extractor.type;
                break;
            }
        }
    }

    // Confidence interval
    const ciMatch = text.match(
        /(?:95%\s*)?CI\s*[:=]?\s*[[(]\s*(-?\d+(?:\.\d+)?)\s*(?:,|to|-|–)\s*(-?\d+(?:\.\d+)?)\s*[\])]/i,
    );
    if (ciMatch) {
        const low = Number.parseFloat(ciMatch[1]);
        const high = Number.parseFloat(ciMatch[2]);
        if (Number.isFinite(low) && Number.isFinite(high)) {
            metrics.confidenceInterval = [Math.min(low, high), Math.max(low, high)];
        }
    }

    // Standard error
    const seMatch = text.match(/\b(?:SE|standard\s+error)\s*(?:=|of)?\s*(\d+(?:\.\d+)?)\b/i);
    if (seMatch) {
        const se = Number.parseFloat(seMatch[1]);
        if (Number.isFinite(se) && se >= 0) {
            metrics.standardError = se;
        }
    }

    // Bayes Factor
    const bfMatch = text.match(
        /\b(?:BF(?:_?10)?|Bayes\s+[fF]actor)\s*(?:=|of)?\s*(\d+(?:\.\d+)?)\b/i,
    );
    if (bfMatch) {
        const bf = Number.parseFloat(bfMatch[1]);
        if (Number.isFinite(bf) && bf >= 0) {
            metrics.bayesFactor = bf;
        }
    }

    // Statistical power
    const powerMatch = text.match(
        /\b(?:statistical\s+)?power\s*(?:=|>=|of)?\s*(\d+(?:\.\d+)?%?)\b/i,
    );
    if (powerMatch) {
        const raw = powerMatch[1];
        const isPercent = raw.endsWith('%');
        const val = Number.parseFloat(isPercent ? raw.slice(0, -1) : raw);
        if (Number.isFinite(val) && val >= 0) {
            metrics.statisticalPower = clamp01(isPercent || val > 1 ? val / 100 : val);
        }
    }

    return metrics;
}

const METHODOLOGY_PATTERNS: Array<{ tier: MethodologyTier; regex: RegExp }> = [
    {
        tier: 'META',
        regex: /\b(?:meta-analysis|meta\s+analysis|systematic\s+review|cochrane\s+review|registered\s+replication\s+report|multi-lab\s+replication|pooled\s+analysis)\b/i,
    },
    {
        tier: 'RCT',
        regex: /\b(?:randomized\s+controlled\s+trial|randomised\s+controlled\s+trial|double-blind|placebo-controlled|randomized\s+trial|multi-center\s+randomized|\brct\b)\b/i,
    },
    {
        tier: 'COHORT',
        regex: /\b(?:prospective\s+cohort|longitudinal\s+cohort|cohort\s+study|prospective\s+longitudinal|follow-up\s+cohort)\b/i,
    },
    {
        tier: 'CASE_CONTROL',
        regex: /\b(?:case-control|retrospective\s+matched|matched\s+observational|retrospective\s+cohort)\b/i,
    },
    {
        tier: 'CROSS_SECTIONAL',
        regex: /\b(?:cross-sectional|survey|open-label|exploratory\s+association|pilot\s+study)\b/i,
    },
    {
        tier: 'IN_VITRO',
        regex: /\b(?:in\s+vitro|in\s+silico|cell\s+culture|cell\s+line|murine|mouse\s+model|rat\s+model|animal\s+model|preclinical|xenograft|assay)\b/i,
    },
    {
        tier: 'THEORETICAL',
        regex: /\b(?:theoretical|conceptual\s+model|editorial|commentary|expert\s+opinion|case\s+report|framework)\b/i,
    },
];

/**
 * Classifies GRADE MethodologyTier from segment cues, falling back to document-level cues.
 */
export function classifyMethodologyTier(
    segment: string,
    fullText = '',
    fallback: MethodologyTier = 'THEORETICAL',
): MethodologyTier {
    for (const rule of METHODOLOGY_PATTERNS) {
        if (rule.regex.test(segment)) {
            return rule.tier;
        }
    }
    if (fullText) {
        for (const rule of METHODOLOGY_PATTERNS) {
            if (rule.regex.test(fullText)) {
                return rule.tier;
            }
        }
    }
    return fallback;
}

function inferDomain(text: string): string | undefined {
    if (
        /\b(?:transformer|llm|language\s+model|neural\s+network|benchmark|perplexity|attention|machine\s+learning|deep\s+learning|synthetic\s+(?:data|training)|associative\s+recall|multi-query)\b/i.test(
            text,
        )
    ) {
        return 'artificial_intelligence';
    }
    if (
        /\b(?:patients|clinical|mortality|egfr|ckd|amyloid|placebo|trial|mg|serum|cognitive\s+decline|cdr-sb|biomarker)\b/i.test(
            text,
        )
    ) {
        return 'biomedicine';
    }
    if (
        /\b(?:priming|walking\s+speed|undergraduate|cognitive|psychology|behavioral|behavioural|reaction\s+time)\b/i.test(
            text,
        )
    ) {
        return 'cognitive_science';
    }
    if (
        /\b(?:quantum|theorem|hamiltonian|topological|eigenvalue|statistical\s+physics)\b/i.test(
            text,
        )
    ) {
        return 'physics_mathematics';
    }
    return undefined;
}

/**
 * Extracts the 7-dimensional ClaimScope (domain, organism, population,
 * experimentalConditions, threshold, dosage, endpoint) from a segment.
 */
export function extractClaimScope(segment: string, domainHint?: string): ClaimScope {
    const scope: ClaimScope = {};

    const domain = domainHint ?? inferDomain(segment);
    if (domain) {
        scope.domain = domain;
    }

    // Organism (prefer explicit taxonomic terms over clinical role labels)
    const taxonMatch = segment.match(
        /\b(humans|mice|murine|rats|cell\s+culture|primates|zebrafish|drosophila)\b/i,
    );
    const roleOrganismMatch = segment.match(/\b(patients|adults)\b/i);
    const organismMatch = taxonMatch ?? roleOrganismMatch;
    if (organismMatch) {
        scope.organism = organismMatch[1].toLowerCase();
    }

    // Population
    const popMatch = segment.match(
        /\b((?:patients\s+with\s+[^,.;()]+)|(?:adults\s+aged\s+[^,.;()]+)|(?:octogenarians(?:\s+[^,.;()]+)?)|(?:healthy\s+adults(?:\s+[^,.;()]+)?)|(?:early\s+symptomatic\s+[^,.;()]+)|(?:stage\s+\d(?:-\d)?\s+[^,.;()]+)|(?:undergraduate\s+[^,.;()]+)|(?:older\s+adults(?:\s+[^,.;()]+)?))\b/i,
    );
    if (popMatch) {
        scope.population = popMatch[1].trim();
    }

    // Threshold
    const thresholdMatch = segment.match(
        /\b((?:eGFR|serum\s+25\(OH\)D|HbA1c|age|baseline\s+[a-z0-9()-]+)\s*(?:<=|>=|<|>|=)\s*\d+(?:\.\d+)?(?:\s*[a-zA-Z/%]+(?:\/[a-zA-Z]+)?)?|(?:threshold|cutoff)\s+(?:of\s+)?[^,.;()]+)\b/i,
    );
    if (thresholdMatch) {
        scope.threshold = thresholdMatch[1].trim();
    }

    // Dosage (avoid matching physiological rate thresholds such as mL/min)
    const dosageMatch =
        segment.match(
            /\b(\d+(?:\.\d+)?\s*(?:mg|ug|mcg|g|IU|uM|nM)(?:\s*(?:daily|per\s+day|\/day|\/kg))?|low-dose|high-dose|standard-dose)\b/i,
        ) ??
        segment.match(
            /\b(\d+(?:\.\d+)?\s*mL(?!\s*\/\s*(?:min|hr|h))\b(?:\s*(?:daily|per\s+day|\/day|\/kg))?)\b/i,
        );
    if (dosageMatch) {
        scope.dosage = dosageMatch[1].trim();
    }

    // Experimental conditions
    const condMatch = segment.match(
        /\b(double-blind[^,.;()]*|open-label[^,.;()]*|multi-center[^,.;()]*|placebo-controlled[^,.;()]*|automated\s+infrared\s+timing|multi-query\s+associative\s+recall|uncurated\s+synthetic[^,.;()]*|in\s+vitro|in\s+vivo)\b/i,
    );
    if (condMatch) {
        scope.experimentalConditions = condMatch[1].trim();
    }

    // Endpoint
    const endpointMatch = segment.match(
        /\b(all-cause\s+mortality|mortality|eGFR\s+decline|renal\s+preservation|cognitive\s+decline|CDR-SB|PET\s+clearance|walking\s+speed|perplexity|viral\s+load|depressive\s+symptoms|overall\s+survival|progression-free\s+survival|HbA1c|blood\s+pressure)\b/i,
    );
    if (endpointMatch) {
        scope.endpoint = endpointMatch[1].trim();
    }

    return scope;
}

/**
 * Classifies claim polarity/stance using strict word-boundary negation and finding cues
 * (avoiding substring traps such as matching 'not' inside 'notable').
 */
export function classifyStance(segment: string, metrics?: QuantitativeMetrics): ClaimStance {
    if (NEGATION_CUE_RE.test(segment)) {
        return 'contradicts';
    }
    if (POSITIVE_FINDING_RE.test(segment)) {
        if (metrics?.pValue !== undefined && metrics.pValue >= 0.05) {
            return 'contradicts';
        }
        return 'supports';
    }
    if (metrics?.pValue !== undefined && metrics.pValue >= 0.05) {
        return 'contradicts';
    }
    return 'neutral';
}

/**
 * Deterministically extracts typed ScientificClaims with exact SourceSpans from prose.
 */
export function extractClaimsFromText(
    text: string,
    provenance: PaperProvenance,
    options: PerceptionExtractionOptions = {},
): ScientificClaim[] {
    if (!text || !text.trim()) {
        return [];
    }

    const minLen = options.minSegmentLength ?? 20;
    const maxClaims = options.maxClaims ?? 50;
    const spans = segmentSentencesWithSpans(text);
    const claims: ScientificClaim[] = [];

    for (const span of spans) {
        if (span.text.length < minLen) {
            continue;
        }
        if (claims.length >= maxClaims) {
            break;
        }

        const metrics = extractMetricsFromText(span.text);
        const methodology = classifyMethodologyTier(
            span.text,
            text,
            options.defaultMethodology ?? 'THEORETICAL',
        );
        const scope = extractClaimScope(span.text, options.domain);
        const stance = classifyStance(span.text, metrics);

        const claim: ScientificClaim = {
            id: `${provenance.paperId}_claim_${claims.length + 1}`,
            statement: span.text,
            scope,
            methodology,
            metrics,
            sourceMetadata: {
                ...provenance,
                verbatimQuote: span.text,
            },
            sourceSpan: {
                start: span.start,
                end: span.end,
                text: span.text,
            },
            entailmentScore: 1.0,
            stance,
        };

        claims.push(claim);
    }

    return claims;
}

/**
 * Verifies that a claim is verbatim-grounded in sourceText with consistent polarity and numbers.
 */
export function verifySourceGrounding(
    claim: ScientificClaim,
    sourceText: string,
): SourceGroundingResult {
    const issues: string[] = [];
    let spanMatched = false;
    let referenceText = '';

    if (claim.sourceSpan) {
        const { start, end, text } = claim.sourceSpan;
        const validBounds =
            Number.isInteger(start) &&
            Number.isInteger(end) &&
            start >= 0 &&
            end > start &&
            end <= sourceText.length;

        if (!validBounds) {
            issues.push(`Invalid sourceSpan bounds [${start}, ${end})`);
        } else {
            const slice = sourceText.slice(start, end);
            if (slice !== text) {
                issues.push('sourceText.slice(start, end) does not match sourceSpan.text');
            } else if (
                claim.sourceMetadata.verbatimQuote !== undefined &&
                claim.sourceMetadata.verbatimQuote !== text
            ) {
                issues.push('sourceMetadata.verbatimQuote does not match sourceSpan.text');
            } else {
                spanMatched = true;
                referenceText = text;
            }
        }
    } else if (claim.sourceMetadata.verbatimQuote) {
        const quote = claim.sourceMetadata.verbatimQuote;
        if (quote.length > 0 && sourceText.includes(quote)) {
            spanMatched = true;
            referenceText = quote;
        } else {
            issues.push('sourceMetadata.verbatimQuote not found verbatim in sourceText');
        }
    } else {
        issues.push('Claim is missing both sourceSpan and verbatimQuote');
    }

    let entailmentScore = 0.0;

    if (spanMatched && referenceText.length > 0) {
        const claimTokens = tokenizeContent(claim.statement);
        const refTokenSet = new Set(tokenizeContent(referenceText));

        if (claimTokens.length > 0) {
            const matched = claimTokens.filter((token) => refTokenSet.has(token)).length;
            entailmentScore = matched / claimTokens.length;
        } else if (claim.statement.trim() === referenceText.trim()) {
            entailmentScore = 1.0;
        }

        // Polarity alignment check
        const claimNegated = NEGATION_CUE_RE.test(claim.statement);
        const refNegated = NEGATION_CUE_RE.test(referenceText);
        if (claimNegated !== refNegated) {
            issues.push('Polarity mismatch between claim statement and cited span');
            entailmentScore *= 0.25;
        }

        // Numerical consistency check against span text
        const spanMetrics = extractMetricsFromText(referenceText);
        if (
            claim.metrics?.sampleSize !== undefined &&
            spanMetrics.sampleSize !== undefined &&
            claim.metrics.sampleSize !== spanMetrics.sampleSize
        ) {
            issues.push(
                `Sample size mismatch: claim=${claim.metrics.sampleSize} vs span=${spanMetrics.sampleSize}`,
            );
        }
        if (
            claim.metrics?.pValue !== undefined &&
            spanMetrics.pValue !== undefined &&
            Math.abs(claim.metrics.pValue - spanMetrics.pValue) >
                Math.max(1e-4, 0.25 * spanMetrics.pValue)
        ) {
            issues.push(
                `p-value mismatch: claim=${claim.metrics.pValue} vs span=${spanMetrics.pValue}`,
            );
        }
        if (
            claim.metrics?.effectSize !== undefined &&
            spanMetrics.effectSize !== undefined &&
            Math.abs(claim.metrics.effectSize - spanMetrics.effectSize) > 0.02
        ) {
            issues.push(
                `Effect size mismatch: claim=${claim.metrics.effectSize} vs span=${spanMetrics.effectSize}`,
            );
        }
    }

    entailmentScore = clamp01(entailmentScore);
    const grounded = spanMatched && issues.length === 0 && entailmentScore >= 0.5;

    return {
        grounded,
        spanMatched,
        entailmentScore,
        issues,
    };
}

export class GroundedPerception {
    private readonly defaultAdapter?: PerceptionExtractor;

    constructor(defaultAdapter?: PerceptionExtractor) {
        this.defaultAdapter = defaultAdapter;
    }

    public extractClaimsFromText(
        text: string,
        provenance: PaperProvenance,
        options?: PerceptionExtractionOptions,
    ): ScientificClaim[] {
        return extractClaimsFromText(text, provenance, options);
    }

    public verifySourceGrounding(
        claim: ScientificClaim,
        sourceText: string,
    ): SourceGroundingResult {
        return verifySourceGrounding(claim, sourceText);
    }

    public async extractWithAdapter(
        text: string,
        provenance: PaperProvenance,
        adapter?: PerceptionExtractor,
        options?: PerceptionExtractionOptions,
    ): Promise<ScientificClaim[]> {
        const activeAdapter = adapter ?? this.defaultAdapter;
        if (!activeAdapter) {
            return this.extractClaimsFromText(text, provenance, options);
        }

        const extracted = await activeAdapter.extractClaims(text, provenance, options);
        return extracted.map((claim) => {
            let enriched = claim;
            if (!claim.sourceSpan && claim.sourceMetadata.verbatimQuote) {
                const idx = text.indexOf(claim.sourceMetadata.verbatimQuote);
                if (idx >= 0) {
                    const quote = claim.sourceMetadata.verbatimQuote;
                    enriched = {
                        ...claim,
                        sourceSpan: {
                            start: idx,
                            end: idx + quote.length,
                            text: quote,
                        },
                    };
                }
            }
            const verification = this.verifySourceGrounding(enriched, text);
            return {
                ...enriched,
                entailmentScore: verification.entailmentScore,
            };
        });
    }
}
