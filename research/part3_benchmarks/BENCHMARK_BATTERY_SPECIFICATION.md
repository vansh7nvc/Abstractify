# 📊 Part 3: Journal-Grade Empirical Benchmarking Battery

**Module**: `research/part3_benchmarks/`  
**Parent Project**: Cortex (`@abstractify/cortex`)  
**Target Paper Venue**: NeurIPS / ICLR / JAIR  
**Status**: Experimental Design  

---

## 1. Multi-Backbone & Multi-Baseline Experimental Grid

To ensure model-agnosticism and avoid strawman baselines, Cortex is evaluated across a $3 \times 4$ comparative grid:

### 1.1 The 3 Foundation Model Backbones
1. **OpenAI**: Astra 6.1 (Frontier reasoning engine; no legacy ChatGPT / GPT-4o)
2. **Anthropic**: Claude Sonnet Latest
3. **Google**: Gemini 4.0 Argon / Gemini 3.8 Pro (benchmarking local calculus offloading and API reduction)

### 1.2 The 4 Comparative Architectures
1. **Baseline 1 (Direct Few-Shot CoT)**: Foundation model alone prompted directly with literature text.
2. **Baseline 2 (Dense RAG / LangGraph)**: Standard top-$k$ vector retrieval with naive summarization.
3. **Baseline 3 (State-of-the-Art Literature Agent)**: **PaperQA2** (FutureHouse) / **OpenScholar** (Allen AI).
4. **Ours (Cortex Harness)**: Foundation model wrapped in the Cortex Epistemic Harness.

---

## 2. External, Un-Curated Benchmark Datasets

```
┌────────────────────────────────────────────────────────────────────────┐
│                      THE 4-BENCHMARK TEST BATTERY                      │
├────────────────────────────────────────────────────────────────────────┤
│ 1. Cochrane Reviews Benchmark (Clinical Truth)                         │
│    • 100 Cochrane Systematic Reviews with human GRADE tables.          │
│    • Metric: Match rate with human expert direction & GRADE tier.      │
│                                                                        │
│ 2. The Replication Crisis Benchmark (SCORE / Many Labs)                │
│    • Real empirical studies that passed vs. failed preregistered reps. │
│    • Metric: Does Cortex successfully collapse confidence on failed    │
│      replications (Popperian Asymmetry) while baselines still cite?    │
│                                                                        │
│ 3. SciFact & LitQA2 (Allen AI / FutureHouse)                           │
│    • 1,400 expert scientific claims.                                   │
│    • Metric: Precision / Recall on Supports vs. Refutes spans.         │
│                                                                        │
│ 4. Dialectical Boundary Resolution Benchmark                           │
│    • 50 contested real-world literature pairs (SGLT2, Amyloid, SSMs).  │
│    • Metric: Accuracy in identifying parameter divergence Δκ.          │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Statistical Testing Protocol & Error Bars

1. **Bootstrap 95% Confidence Intervals**:
   - Every metric reported as $\text{Score} \ [\text{CI}_{\text{low}}, \text{CI}_{\text{high}}]$ via 1,000 bootstrap resamples.
2. **Statistical Significance**:
   - Paired Wilcoxon signed-rank tests comparing Cortex against PaperQA2 and Direct LLM.
   - Exact $p$-values reported.
3. **Brier Decomposition**:
   $$\text{Brier} = \text{Reliability (Calibration)} - \text{Resolution} + \text{Uncertainty}$$
   Proving that low ECE is not achieved by trivial mean predictions.
