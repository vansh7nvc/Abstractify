# ⚙️ Part 2: The Lean 4-Module Cognitive Harness

**Module**: `research/part2_pipeline/`  
**Parent Project**: Cortex (`@abstractify/cortex`)  
**Status**: Architecture Blueprint  

---

## 1. Architectural Consolidation: 7 Modules $\to$ 4 Core Modules

To ensure publication-grade evaluation without reviewer skepticism regarding module bloat, Cortex consolidates into **4 rigorously evaluable modules**:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       THE 4-MODULE COGNITIVE PIPELINE                       │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  MODULE 1: GROUNDED PERCEPTION & EXTRACTION                                 │
│  • Ingests raw full-text PDFs and abstracts.                                │
│  • Extracts atomic claim propositions σ and parameter scope κ.              │
│  • Enforces verbatim source-span extraction and NLI entailment scoring.     │
│                               │                                             │
│                               ▼                                             │
│  MODULE 2: META-ANALYTIC EVIDENCE CALCULUS                                  │
│  • Calculates continuous GRADE weights M(M).                                │
│  • Applies sample-size scaling S(n) / inverse-variance pooling.             │
│  • Applies statistical rigor R_stat and temporal decay V_temporal.          │
│  • Applies non-linear replication factor R(C).                              │
│                               │                                             │
│                               ▼                                             │
│  MODULE 3: DF-QuAD BIPOLAR ARGUMENTATION & DIALECTICAL REASONER             │
│  • Maintains directed argumentation graph (supports / contradicts).         │
│  • Computes bounded DF-QuAD belief propagation to equilibrium.              │
│  • Isolates parameter divergence Δκ = κ_thesis \ κ_antithesis.              │
│                               │                                             │
│                               ▼                                             │
│  MODULE 4: DUAL-PROCESS CALIBRATION & METACOGNITION LAYER                   │
│  • Integrates fast System-1 classification (Jev / RLCD) for relation gating. │
│  • Fits learned Platt / Isotonic calibration layer.                         │
│  • Classifies 4 Epistemic States: Confident, Uncertain, Speculative, Refuted.│
│  • Computes Expected Calibration Error (ECE) and Brier Score.               │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Evidence Selection Under Context Budget ($K$)
Replaces dogmatic "$7 \pm 2$" branding with **Evidence Selection under Context Budget $K$**:
- Parameterized buffer: $K \in \{3, 5, 7, 9, 15, 25, \infty\}$.
- Priority heap eviction over dynamic attention score:
  $$\text{Att}(C) = \gamma_1 \text{Sim} + \gamma_2 \text{Controversy} + \gamma_3 \text{Conf} + \gamma_4 V_{\text{temporal}}$$
- Ablation testing will empirically demonstrate the optimal sweet spot of $K$.
