import { describe, it, expect } from 'vitest';
import {
    GroundedPerception,
    PerceptionExtractor,
    classifyMethodologyTier,
    classifyStance,
    extractClaimScope,
    extractClaimsFromText,
    extractMetricsFromText,
    segmentSentencesWithSpans,
    verifySourceGrounding,
} from '../modules/perception.js';
import { PaperProvenance, ScientificClaim } from '../types.js';

const BASE_PROVENANCE: PaperProvenance = {
    paperId: 'paper_001',
    title: 'Dapagliflozin in Chronic Kidney Disease',
    authors: ['Heerspink et al.'],
    year: 2020,
    venue: 'NEJM',
    doi: '10.1056/NEJMoa2024816',
};

describe('Module 1: Grounded Perception & Source-Span Verification', () => {
    describe('Decimal- and Abbreviation-Safe Sentence Segmentation', () => {
        it('never splits on decimal numbers or standard academic abbreviations and preserves exact slices', () => {
            const text =
                '  In a multi-center randomized trial (n=4,304, p < 0.001), dapagliflozin 10 mg daily reduced eGFR decline by 39% (HR = 0.61, 95% CI [0.45, 0.82]).\n' +
                'However, Smith et al. (2024) reported no significant renal preservation in stage 4 CKD vs. placebo (e.g. eGFR < 20 mL/min, p=0.22)! ' +
                'Wait: did it help?';

            const spans = segmentSentencesWithSpans(text);
            expect(spans).toHaveLength(3);
            expect(spans[0].text).toContain('0.001');
            expect(spans[0].text).toContain('0.61');
            expect(spans[1].text).toContain('et al.');
            expect(spans[1].text).toContain('vs.');
            expect(spans[1].text).toContain('e.g.');
            expect(spans[2].text).toBe('Wait: did it help?');

            for (const span of spans) {
                expect(text.slice(span.start, span.end)).toBe(span.text);
            }

            expect(segmentSentencesWithSpans('')).toEqual([]);
        });
    });

    describe('Quantitative Metric Extraction', () => {
        it('parses sampleSize, pValue (< adjustment), effectSize & type, CI, SE, BF, and power', () => {
            const m1 = extractMetricsFromText(
                'A double-blind RCT enrolled 4,304 patients (p < 0.001, HR = 0.61, 95% CI [0.45, 0.82], SE = 0.08, power >= 85%).',
            );
            expect(m1.sampleSize).toBe(4304);
            expect(m1.pValue).toBeCloseTo(0.0009, 6);
            expect(m1.pValue).toBeLessThan(0.001);
            expect(m1.effectSize).toBeCloseTo(0.61, 6);
            expect(m1.effectSizeType).toBe('hazard_ratio');
            expect(m1.confidenceInterval).toEqual([0.45, 0.82]);
            expect(m1.standardError).toBeCloseTo(0.08, 6);
            expect(m1.statisticalPower).toBeCloseTo(0.85, 6);

            const m2 = extractMetricsFromText(
                'Replication (n=112) found Cohen d = 0.75, BF10 = 150, p = 0.004.',
            );
            expect(m2.sampleSize).toBe(112);
            expect(m2.effectSize).toBeCloseTo(0.75, 6);
            expect(m2.effectSizeType).toBe('cohens_d');
            expect(m2.bayesFactor).toBe(150);
            expect(m2.pValue).toBeCloseTo(0.004, 6);

            const m3 = extractMetricsFromText(
                'Pooled estimate showed g = 0.42, OR = 1.85, RR = 1.30, r = 0.38, 27% reduction.',
            );
            expect(m3.effectSizeType).toBe('hedges_g');
            expect(m3.effectSize).toBeCloseTo(0.42, 6);

            expect(extractMetricsFromText('OR = 2.10 in case-control').effectSizeType).toBe(
                'odds_ratio',
            );
            expect(extractMetricsFromText('RR = 0.72 in cohort').effectSizeType).toBe(
                'relative_risk',
            );
            expect(extractMetricsFromText('Correlation r = -0.44 observed').effectSizeType).toBe(
                'correlation_r',
            );
            expect(
                extractMetricsFromText('Achieved a 39% reduction in risk').effectSize,
            ).toBeCloseTo(0.39, 6);
        });
    });

    describe('GRADE Methodology Classification, 7-Dim Scope & Stance Classification', () => {
        it('classifies all 7 GRADE MethodologyTiers accurately and falls back to document context', () => {
            expect(
                classifyMethodologyTier('A Cochrane review and meta-analysis pooled 12 trials.'),
            ).toBe('META');
            expect(classifyMethodologyTier('In a double-blind placebo-controlled trial...')).toBe(
                'RCT',
            );
            expect(
                classifyMethodologyTier('A prospective longitudinal cohort followed 5000 adults.'),
            ).toBe('COHORT');
            expect(classifyMethodologyTier('A retrospective matched case-control analysis.')).toBe(
                'CASE_CONTROL',
            );
            expect(classifyMethodologyTier('An open-label pilot study surveyed 45 patients.')).toBe(
                'CROSS_SECTIONAL',
            );
            expect(
                classifyMethodologyTier('Murine cell culture assay demonstrated clearance.'),
            ).toBe('IN_VITRO');
            expect(
                classifyMethodologyTier('This conceptual model and expert opinion argues...'),
            ).toBe('THEORETICAL');
            expect(
                classifyMethodologyTier(
                    'Secondary subgroup results showed benefit.',
                    'This randomized controlled trial evaluated therapy X.',
                ),
            ).toBe('RCT');
        });

        it('extracts all 7 ClaimScope dimensions and avoids substring negation traps like "notable"', () => {
            const text =
                'In a double-blind multi-center trial of patients with stage 3 CKD (humans, eGFR >= 25 mL/min), dapagliflozin 10 mg daily produced a notable reduction in eGFR decline (p < 0.001).';
            const scope = extractClaimScope(text);

            expect(scope.domain).toBe('biomedicine');
            expect(scope.organism).toBe('humans');
            expect(scope.population).toContain('patients with stage 3 CKD');
            expect(scope.threshold).toContain('eGFR >= 25');
            expect(scope.dosage).toBe('10 mg daily');
            expect(scope.experimentalConditions).toContain('double-blind');
            expect(scope.endpoint).toBe('eGFR decline');

            // Word-boundary check: "notable" must NOT trigger negation!
            expect(
                classifyStance('Dapagliflozin produced a notable reduction in mortality.', {
                    pValue: 0.001,
                }),
            ).toBe('supports');

            expect(
                classifyStance('Treatment does not reduce 28-day mortality.', { pValue: 0.22 }),
            ).toBe('contradicts');
            expect(classifyStance('Observed a modest change in biomarker.', { pValue: 0.45 })).toBe(
                'contradicts',
            );
            expect(classifyStance('Baseline demographics were balanced across arms.', {})).toBe(
                'neutral',
            );
        });
    });

    describe('End-to-End Deterministic Extraction & Grounding Verification', () => {
        it('extracts verbatim-grounded ScientificClaims satisfying text.slice === sourceSpan.text === verbatimQuote', () => {
            const abstract =
                'In a multi-center randomized trial (n=4,304, p < 0.001), dapagliflozin 10 mg daily reduced eGFR decline by 39% in patients with CKD. ' +
                'In contrast, treatment failed to improve cognitive decline in early symptomatic AD (n=112, p=0.22).';

            const perception = new GroundedPerception();
            const claims = perception.extractClaimsFromText(abstract, BASE_PROVENANCE);

            expect(claims).toHaveLength(2);
            expect(claims[0].methodology).toBe('RCT');
            expect(claims[0].stance).toBe('supports');
            expect(claims[0].metrics.sampleSize).toBe(4304);
            expect(claims[1].stance).toBe('contradicts');
            expect(claims[1].metrics.sampleSize).toBe(112);

            for (const claim of claims) {
                expect(claim.sourceSpan).toBeDefined();
                const span = claim.sourceSpan!;
                expect(abstract.slice(span.start, span.end)).toBe(span.text);
                expect(claim.sourceMetadata.verbatimQuote).toBe(span.text);

                const check = perception.verifySourceGrounding(claim, abstract);
                expect(check.grounded).toBe(true);
                expect(check.spanMatched).toBe(true);
                expect(check.entailmentScore).toBeGreaterThanOrEqual(0.5);
                expect(check.issues).toEqual([]);
            }

            expect(extractClaimsFromText('   ', BASE_PROVENANCE)).toEqual([]);
        });

        it('rejects fabricated quotes, shifted sourceSpan offsets, polarity reversals, and numerical contradictions', () => {
            const sourceText =
                'Dapagliflozin 10 mg daily significantly reduced eGFR decline in patients with CKD (n=4,304, p < 0.001, d=0.65).';
            const [validClaim] = extractClaimsFromText(sourceText, BASE_PROVENANCE);

            // 1. Shifted sourceSpan
            const shifted: ScientificClaim = {
                ...validClaim,
                sourceSpan: { start: 1, end: 20, text: validClaim.sourceSpan!.text },
            };
            const shiftedRes = verifySourceGrounding(shifted, sourceText);
            expect(shiftedRes.grounded).toBe(false);
            expect(shiftedRes.spanMatched).toBe(false);

            // 2. Fabricated verbatimQuote without sourceSpan
            const fabricated: ScientificClaim = {
                ...validClaim,
                sourceSpan: undefined,
                sourceMetadata: {
                    ...validClaim.sourceMetadata,
                    verbatimQuote: 'Completely fabricated sentence not in source.',
                },
            };
            expect(verifySourceGrounding(fabricated, sourceText).grounded).toBe(false);

            // 3. Polarity reversal
            const reversedPolarity: ScientificClaim = {
                ...validClaim,
                statement: 'Dapagliflozin does not reduce eGFR decline in patients with CKD.',
            };
            const polarityRes = verifySourceGrounding(reversedPolarity, sourceText);
            expect(polarityRes.grounded).toBe(false);
            expect(polarityRes.issues.some((i) => i.includes('Polarity mismatch'))).toBe(true);

            // 4. Numerical contradictions (sampleSize, pValue, effectSize)
            const badNumbers: ScientificClaim = {
                ...validClaim,
                metrics: { sampleSize: 50, pValue: 0.45, effectSize: 0.1 },
            };
            const numRes = verifySourceGrounding(badNumbers, sourceText);
            expect(numRes.grounded).toBe(false);
            expect(numRes.issues.some((i) => i.includes('Sample size mismatch'))).toBe(true);
            expect(numRes.issues.some((i) => i.includes('p-value mismatch'))).toBe(true);
            expect(numRes.issues.some((i) => i.includes('Effect size mismatch'))).toBe(true);

            // 5. Missing span and quote
            const ungrounded: ScientificClaim = {
                ...validClaim,
                sourceSpan: undefined,
                sourceMetadata: { ...validClaim.sourceMetadata, verbatimQuote: undefined },
            };
            expect(verifySourceGrounding(ungrounded, sourceText).grounded).toBe(false);
        });
    });

    describe('Injectable PerceptionExtractor Adapter Integration', () => {
        it('backfills sourceSpan from verbatimQuote and computes entailmentScore via adapter, or falls back offline', async () => {
            const sourceText =
                'Multi-query associative recall degrades on uncurated synthetic training runs (n=500, p < 0.001).';

            const mockAdapter: PerceptionExtractor = {
                async extractClaims(_text, provenance) {
                    return [
                        {
                            id: 'llm_claim_1',
                            statement:
                                'Multi-query associative recall degrades on uncurated synthetic training runs.',
                            scope: { domain: 'artificial_intelligence' },
                            methodology: 'RCT',
                            metrics: { sampleSize: 500, pValue: 0.0009 },
                            sourceMetadata: {
                                ...provenance,
                                verbatimQuote: sourceText,
                            },
                            stance: 'contradicts',
                        },
                    ];
                },
            };

            const perception = new GroundedPerception();
            const adapterClaims = await perception.extractWithAdapter(
                sourceText,
                BASE_PROVENANCE,
                mockAdapter,
            );
            expect(adapterClaims).toHaveLength(1);
            expect(adapterClaims[0].sourceSpan).toEqual({
                start: 0,
                end: sourceText.length,
                text: sourceText,
            });
            expect(adapterClaims[0].entailmentScore).toBeGreaterThanOrEqual(0.8);

            // Fallback to deterministic offline extractor when no adapter is provided
            const fallbackClaims = await perception.extractWithAdapter(sourceText, BASE_PROVENANCE);
            expect(fallbackClaims).toHaveLength(1);
            expect(fallbackClaims[0].scope.domain).toBe('artificial_intelligence');
        });
    });
});
