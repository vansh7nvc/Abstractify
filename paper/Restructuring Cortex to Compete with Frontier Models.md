# Restructuring Cortex to Compete with Frontier Models

Prepared for Vansh Sharma, October 2026

## The reframe

Cortex should not try to compete with frontier models. It is a scaffold, not a model. The claim to aim for is that a frontier model plus Cortex beats the same frontier model alone, and also beats its deep-research mode, on calibration and synthesis quality. That makes the frontier model the engine and Cortex the evidence layer, so every model improvement helps Cortex instead of threatening it.

The real competitors are PaperQA2, OpenScholar, STORM and the deep-research products, not the base models.

## What to restructure

### 1. Make the LLM the engine

Claim extraction, relation labelling (supports or contradicts) and boundary-condition detection should all be done by a frontier model with schema-constrained output. Cortex defines the structure and does the math. Keep it model-agnostic and test on at least two or three backbones.

### 2. Replace hand-set weights with fitted ones

The GRADE table, S(n), the R\_stat tiers, the half-lives and the 0.30 and 0.85 replication parameters are all guesses right now. Keep them as priors, then fit or calibrate them on data you did not write: Cochrane reviews, replication projects, held-out literature. Where effect sizes and variances are available, use inverse-variance weighting or a random-effects model instead of a log-sigmoid on n. A learned calibration layer (isotonic or Platt) on top would likely help ECE more than any new module.

### 3. Use real evidence signals

Add risk-of-bias, publication bias indicators, retraction checks, and statistical recomputation (statcheck or GRIM-style tools run as agent tools) so extracted numbers get verified instead of trusted. Add proper independence detection for replications, since the current limitations section admits this is unsolved.

### 4. Ground everything in the source text

Every extracted claim should carry its supporting span, and a verification step should confirm the span actually entails the claim. This is where most LLM literature tools fail, and it directly addresses the extraction-error problem.

### 5. Swap the graph for established semantics

Use a known quantitative bipolar argumentation semantics (DF-QuAD or similar) that comes with convergence guarantees, and put the contribution into how the base scores are produced. This also fixes the Algorithm 3 issue, where a claim with zero confidence and no incoming edges ends up at 0.5.

### 6. Build a real retrieval front end

Use full text where possible, citation-graph expansion, and an iterative loop where gaps found in the graph trigger new queries. This is the one place a curiosity module earns its keep: as a query planner, not a hypothesis generator.

### 7. Reframe working memory

Treat it as evidence selection under a context budget, and show an ablation of K. Drop the 7±2 branding unless the ablation supports it.

## What to cut or shrink

Seven modules is too many to evaluate honestly. Consider keeping four: Perception, Evidence Calculus, Argument Graph with Dialectical Reasoner, and Calibration. Temporal cognition, paradigm-shift detection and hypothesis generation can be future work until there is an evaluation for them.

## Where Cortex can realistically win

Raw answer accuracy is not the place, since frontier models are strong and improving. The defensible ground is:

- Calibration, measured with ECE and Brier score and proper confidence intervals.
- Recovering boundary conditions that a plain model glosses over.
- Auditability, meaning every confidence number traces back to specific studies.
- Consistency across runs, since a frontier model's answer to a contested question can vary from sample to sample.

If a strong model with a good prompt plus post-hoc calibration matches Cortex on these, you need to know that. It should be one of your baselines.

## Evaluation that makes the claim credible

- Same backbone with and without Cortex, plus deep-research and PaperQA2-style baselines, all run on raw text.
- Ground truth you did not curate: replication outcomes, Cochrane conclusions, and a temporal holdout (synthesize the literature up to year T, then check against what happened later).
- Ablations for each retained module and each fitted parameter.
- Cost and latency, since the structured pipeline will be slower than a single model call.

## Suggested order of work

1. Build Perception with source-grounded extraction and run it end to end on raw abstracts.
2. Set up the baseline harness with real models and a held-out dataset.
3. Add the learned calibration layer and see how far it alone moves the numbers.
4. Swap in established argumentation semantics and fix the math issues found earlier (Theorem 3, the case-study numbers, double counting of replications).
5. Add modules back only if an ablation shows they help.

## An honest caveat

This is a research bet, not a sure thing. Frontier models with good prompting may end up matching Cortex on calibration. If that happens, the paper becomes a careful negative or partial result, which is still publishable as long as the evaluation is solid.
