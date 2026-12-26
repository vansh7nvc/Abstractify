# 📋 Cortex Frozen Empirical Evaluation Protocol
**Target Venue**: Journal of Machine Learning Research (JMLR) / *Nature Machine Intelligence*  
**Document Status**: Frozen Preregistration Protocol (Phase 0 Deliverable)  
**Date**: October 2026  
**Authors**: Vansh Sharma & Abstractify Research Labs (`research@abstractify.ai`)

---

## 1. Objective & Preregistration Commitment

This protocol freezes the experimental setup, ground truth sources, evaluation metrics, statistical significance tests, and baseline conditions for evaluating **Cortex** as an **Epistemic Reasoning Harness** around frontier Large Language Models (LLMs). 

To ensure complete scientific integrity and prevent $p$-hacking or post-hoc threshold tuning:
1. No experimental condition or metric definition may be altered after live API traces are collected.
2. All baseline runs must be saved as frozen, immutable JSON execution logs with timestamps, model checkpoints, temperature seeds ($T=0$), and verbatim input/output spans.
3. All code, prompts, dataset splits, and random seeds are committed to version control and archived on Zenodo with an open DOI.

---

## 2. Primary Ground Truth Datasets

We evaluate across four complementary external datasets representing distinct epistemic challenges:

| Dataset | Sample Size | Primary Ground Truth | Epistemic Target |
| :--- | :--- | :--- | :--- |
| **Cochrane Reviews SoF** | 100 reviews | Expert human GRADE summary of findings tables | Methodological weighting & direction calibration |
| **SCORE / Many Labs** | 120 empirical pairs | Preregistered replication outcome (binary pass/fail) | Popperian falsification collapse (Theorem 3) |
| **SciFact & LitQA2** | 1,400 claims | Expert-annotated evidence spans (Support / Refute) | Grounded perception & quote attribution |
| **Dialectical Scenarios** | 50 contested pairs | Documented parameter divergence vector $\Delta \kappa$ | Consensus flattening prevention & boundary isolation |

### 2.1 Cochrane Reviews Summary of Findings (SoF)
- **Source**: Cochrane Database of Systematic Reviews.
- **Labels**: Each review provides an expert GRADE evaluation of evidence certainty (*High, Moderate, Low, Very Low*) and effect direction.
- **Extraction**: Unstructured trial abstracts are provided to agents; models must predict effect direction and confidence.

### 2.2 SCORE & Many Labs Replication Battery
- **Source**: Center for Open Science DARPA SCORE program and Many Labs 1–5.
- **Labels**: High-powered preregistered multi-site replication outcomes paired with original exploratory discovery papers.
- **Test Objective**: Does the harness collapse confidence when presented with failed high-powered replications, or does it succumb to the citation inertia of the original paper?

### 2.3 Contested Boundary Dataset (50 Scenarios)
- **Source**: 50 curated disputes across Biomedicine (18), Artificial Intelligence (16), and Cognitive Science (16).
- **Labels**: Explicit ground-truth parameter divergence $\Delta \kappa$ (e.g., Clinical Threshold $\text{eGFR} \ge 25 \text{ vs } < 20$; Population $\text{Early symptomatic vs Established neurodegeneration}$; Architecture Scale).

---

## 3. The 3×7 Comparative Experimental Grid

To establish that performance improvements derive from the **Cortex Harness** rather than an individual LLM's latent capabilities, every condition is evaluated across three frontier model backbones:

### 3.1 The 3 LLM Backbones
1. **OpenAI**: `astra-6.1` (Astra 6.1 — frontier reasoning model; no legacy ChatGPT / GPT-4o)
2. **Anthropic**: `claude-sonnet-latest` (Claude Sonnet latest generation)
3. **Google**: `gemini-4.0-argon` / `gemini-3.8-pro` (Gemini 4.0 Argon / 3.8 Pro — benchmarking 80%+ API reduction and local calculus offloading)

All API calls are executed with deterministic temperature $T = 0.0$, top-$p = 1.0$, fixed random seeds, and strict JSON-schema enforcement where available.

### 3.2 The 7 Comparative Conditions
- **Condition A (Direct Prompting + CoT)**: Backbone prompted with raw retrieved text and instructed to output a calibrated confidence score $[0, 1]$ and synthesis.
- **Condition B (Dense RAG / LangGraph)**: Standard top-$k$ vector retrieval ($k=10$), chunk aggregation, and ReAct tool loop.
- **Condition C (SOTA Literature Agent)**: **PaperQA2** (FutureHouse) / **OpenScholar** (Allen AI) execution pipeline.
- **Condition D (Cortex-Naive)**: Cortex harness with unweighted claim counts (GRADE tiers and sample size scaling disabled: $M=1, S=1$).
- **Condition E (Cortex-Calculus Only)**: Cortex harness with continuous GRADE evidence calculus, but without DF-QuAD dialectical graph resolution.
- **Condition F (Full Cortex Harness)**: Full 4-module harness (Grounded Perception + Evidence Calculus + DF-QuAD Argumentation Graph + Dialectical Reasoner).
- **Condition G (Condition F + Learned Calibration Layer)**: Full Cortex harness followed by out-of-fold Platt scaling / isotonic regression.

---

## 4. Formal Metric Definitions

### 4.1 Expected Calibration Error (ECE)
Partition predictions into $B = 10$ bins $I_b = (\frac{b-1}{B}, \frac{b}{B}]$:
$$\text{ECE} = \sum_{b=1}^B \frac{|B_b|}{N} \left| \operatorname{acc}(B_b) - \operatorname{conf}(B_b) \right|$$
where $\operatorname{conf}(B_b) = \frac{1}{|B_b|} \sum_{i \in B_b} \hat{p}_i$ and $\operatorname{acc}(B_b) = \frac{1}{|B_b|} \sum_{i \in B_b} y_i$.

### 4.2 Brier Score & Murphy Decomposition
$$\text{Brier} = \frac{1}{N} \sum_{i=1}^N (\hat{p}_i - y_i)^2 = \text{Reliability} - \text{Resolution} + \text{Uncertainty}$$
Reporting the decomposition proves that low ECE is achieved via genuine resolution rather than regression to the empirical base rate.

### 4.3 Boundary Condition Resolution Rate ($\text{BCRR}$)
$$\text{BCRR} = \frac{1}{|\mathcal{D}_{\text{disputed}}|} \sum_{s \in \mathcal{D}_{\text{disputed}}} \mathbb{I}\left( \hat{\Delta\kappa}_s = \Delta\kappa_s^* \right)$$
Evaluates whether the system isolates the true parameter difference (e.g., dosage, threshold, patient cohort) separating thesis from antithesis.

### 4.4 Consensus Flattening Rate ($\text{CFR}$)
$$\text{CFR} = \frac{1}{|\mathcal{D}_{\text{contradict}}|} \sum_{s \in \mathcal{D}_{\text{contradict}}} \mathbb{I}\left( \text{Output averages to neutral ``mixed/inconclusive''} \land \neg \text{Isolates } \Delta\kappa \right)$$

### 4.5 Span Attribution Precision & Recall
- **Token Precision**: Percentage of cited claim tokens present verbatim in the source PDF text.
- **NLI Entailment**: Percentage of cited quotes where an independent NLI model (DeBERTa-v3-large) predicts `entailment` with the extracted atomic claim ($p_{\text{entail}} \ge 0.85$).

---

## 5. Data Splitting & Contamination Defense

1. **5-Fold Cross-Fitting**: For any learned component (Condition G calibration layer), models are trained on 4 folds and evaluated on the held-out fold, rotated 5 times.
2. **Temporal Holdout**: Contested questions and papers are partitioned into:
   - *Pre-2023 Cohort* (potentially in LLM training corpora)
   - *Post-2023 Cohort* (published strictly after LLM knowledge cutoffs)
   Performance deltas between cohorts are reported to quantify and control for pre-training contamination.
3. **Memorization Probing**: Prior to running synthesis, each backbone is prompted with the study DOI/title alone to check if it has memorized the numerical results.

---

## 6. Statistical Significance & Error Bars

1. **Bootstrap Resampling**: Every primary metric is reported with a 95% confidence interval derived from $B = 1,000$ stratified bootstrap resamples.
2. **Hypothesis Testing**:
   - Primary Gate: Paired Wilcoxon signed-rank test comparing Condition F against Condition C on ECE and BCRR.
   - Significance threshold: $\alpha = 0.01$ (two-tailed).
   - Bonferroni-Holm correction applied across all pairwise ablation comparisons.

---

## 7. Preregistration Sign-off
This protocol is permanently locked prior to launching API collection scripts. Any subsequent modification must be recorded as an exploratory post-hoc analysis in the manuscript appendix.
