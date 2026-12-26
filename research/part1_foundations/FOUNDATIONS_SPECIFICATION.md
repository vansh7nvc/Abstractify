# 📐 Part 1: Formal Mathematical & Ontological Foundations

**Module**: `research/part1_foundations/`  
**Parent Project**: Cortex (`@abstractify/cortex`)  
**Tracking Issue**: [Issue #36: 🧠 Cortex — Novel Epistemic Cognitive Architecture](file:///c:/Users/Acer/OneDrive/Desktop/DESKTOP%20VANSH/Abstractify/issues/ISSUE_36_CORTEX_COGNITIVE_ARCHITECTURE.md)  
**Status**: Formal Specification Locked  

---

## 1. System Identity: The Epistemic Reasoning Harness

Cortex is an open-source **Epistemic Reasoning Harness** designed to decouple formal evidence calculus, cognitive capacity constraints, and dialectical dispute resolution from generative language models.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       THE CORTEX HARNESS ARCHITECTURE                       │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  [Raw Scientific Literature (PDFs / Abstracts / OpenAlex)]                  │
│                               │                                             │
│                               ▼                                             │
│       ┌───────────────────────────────────────────────┐                     │
│       │ 1. SEMANTIC SENSOR (Pluggable LLM)            │                     │
│       │ • Extracts atomic claims C_i with exact spans │                     │
│       │ • Extracts boundary scope vector κ            │                     │
│       └───────────────────────┬───────────────────────┘                     │
│                               │                                             │
│   ════════════════════════════╪══════════════════════════════════════════   │
│   CORTEX DETERMINISTIC KERNEL │ (100% Local TypeScript / No API Calls)       │
│   ════════════════════════════╪══════════════════════════════════════════   │
│                               ▼                                             │
│       ┌───────────────────────────────────────────────┐                     │
│       │ 2. CLOSED-FORM EVIDENCE CALCULUS              │                     │
│       │ • GRADE Base Weights M(M)                     │                     │
│       │ • Diminishing Sample Size Scaling S(n)        │                     │
│       │ • Statistical Rigor Factor R_stat             │                     │
│       │ • Temporal Half-Life Decay V_temporal(t)      │                     │
│       │ • Non-Linear Replication Discounting R(C)     │                     │
│       └───────────────────────┬───────────────────────┘                     │
│                               │                                             │
│                               ▼                                             │
│       ┌───────────────────────────────────────────────┐                     │
│       │ 3. DF-QuAD BIPOLAR ARGUMENTATION GRAPH        │                     │
│       │ • Directed Supports (S) & Contradicts (A)     │                     │
│       │ • Bounded Non-Discontinuous Aggregation       │                     │
│       │ • Convergence & Conservation Guarantees       │                     │
│       └───────────────────────┬───────────────────────┘                     │
│                               │                                             │
│                               ▼                                             │
│       ┌───────────────────────────────────────────────┐                     │
│       │ 4. DIALECTICAL BOUNDARY RESOLUTION            │                     │
│       │ • Isolates Parameter Divergence Δκ            │                     │
│       │ • Reconciles Thesis vs. Antithesis            │                     │
│       └───────────────────────┬───────────────────────┘                     │
│                               │                                             │
│   ════════════════════════════╪══════════════════════════════════════════   │
│                               ▼                                             │
│       ┌───────────────────────────────────────────────┐                     │
│       │ 5. ABSTRACTIFY LIVE INTERACTIVE UI            │                     │
│       │ • Visual Dialectical Controversy Matrix       │                     │
│       │ • Calibrated Confidence Gauge (ECE < 0.12)    │                     │
│       │ • Clickable Source-Span Audit Trail           │                     │
│       └───────────────────────────────────────────────┘                     │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Formal Epistemic Claim Ontology

### 2.1 The Epistemic Universe
We model the scientific universe as a 4-tuple:
$$\mathcal{U} = (\mathcal{C}, \mathcal{E}, \mathcal{P}, \mathcal{T})$$
where:
- $\mathcal{C} = \{C_1, C_2, \dots, C_m\}$ is the set of atomic **Scientific Claims**.
- $\mathcal{E} = \{e_1, e_2, \dots, e_k\}$ is the set of directed **Epistemic Relations** (supports, contradicts, replicates, refutes, extends).
- $\mathcal{P} = \{P_1, P_2, \dots, P_n\}$ is the set of source **Scientific Publications**.
- $\mathcal{T} \subseteq \mathbb{R}_{\ge 0}$ is the continuous **Temporal Timeline**.

### 2.2 The Atomic Claim: $C_i$
Each claim $C_i \in \mathcal{C}$ is formalized as a 7-tuple:
$$C_i = \langle \text{id}, \sigma, \kappa, \mathcal{M}, \Theta, \mathcal{S}, \tau \rangle$$

1. **`id` $\in \Sigma^*$**: Unique, content-addressable SHA-256 identifier.
2. **`$\sigma$` $\in \text{String}$**: Propositional Statement in canonical phrasing (e.g., *"SGLT2 inhibitors attenuate renal function decline in chronic kidney disease"*).
3. **`$\kappa$` $\in \mathcal{K}$**: Epistemic Scope & Parameter Boundary Vector:
   $$\kappa = \langle \kappa_{\text{threshold}}, \kappa_{\text{cohort}}, \kappa_{\text{dosage}}, \kappa_{\text{setting}}, \kappa_{\text{model}} \rangle$$
   - $\kappa_{\text{threshold}}$: Numerical cutoff (e.g., $\text{eGFR} \ge 25\text{ mL/min/1.73m}^2$).
   - $\kappa_{\text{cohort}}$: Population criteria (e.g., *diabetic adults*, *pediatric*, *elderly $>75$*).
   - $\kappa_{\text{dosage}}$: Intervention dosage/intensity (e.g., *10mg daily*).
   - $\kappa_{\text{setting}}$: Clinical trial, prospective cohort, in vitro, or synthetic benchmark.
   - $\kappa_{\text{model}}$: Human, murine, cell culture, or algorithmic model.
4. **`$\mathcal{M}$` $\in \mathcal{M}_{\text{GRADE}}$**: Methodological Classification Tier.
5. **`$\Theta$`**: Quantitative Statistical Metrics Vector:
   $$\Theta = \langle n, \delta, [\text{CI}_{\text{low}}, \text{CI}_{\text{high}}], p, BF_{10}, \pi_{\text{power}} \rangle$$
6. **`$\mathcal{S}$`**: Grounded Provenance Tuple $\langle \text{paper\_id}, \text{verbatim\_quote}, \text{page}, \text{entailment\_score} \rangle$.
7. **`$\tau$` $\in \mathcal{T}$**: Publication timestamp (year/epoch).

---

## 3. Closed-Form Evidence Calculus Engine

The individual evidence weight $W_i$ of an empirical observation $i$ is calculated locally via four closed-form components:
$$W_i = M(\mathcal{M}_i) \cdot S(n_i) \cdot R_{\text{stat}}(p_i, \text{CI}_i, BF_i) \cdot V_{\text{temporal}}(\Delta t_i)$$

### 3.1 Methodological Base Weight: $M(\mathcal{M})$
Grounding evidence quality in the formal GRADE hierarchy (Guyatt et al., 2008):

$$M(\mathcal{M}) = \begin{cases}
1.00 & \text{Tier 1: Preregistered Systematic Review \& Meta-Analysis} \\
0.85 & \text{Tier 2: Multi-Center Double-Blind Randomized Controlled Trial (RCT)} \\
0.65 & \text{Tier 3: Prospective Longitudinal Cohort Study} \\
0.50 & \text{Tier 4: Retrospective Case-Control / Matched Observational Study} \\
0.35 & \text{Tier 5: Cross-Sectional Survey / Exploratory Association} \\
0.25 & \text{Tier 6: In Vitro / Animal Model / Cell Culture} \\
0.15 & \text{Tier 7: Expert Opinion / Editorial / Case Report / Conceptual Framework}
\end{cases}$$

### 3.2 Bounded Diminishing-Returns Sample Size Scaling: $S(n)$
Because standard error scales as $\mathcal{O}(n^{-1/2})$, empirical reliability exhibits logarithmic diminishing returns beyond target power:
$$S(n) = S_{\min} + (1.0 - S_{\min}) \cdot \min\left(1.0, \frac{\log_{10}(1 + n)}{\log_{10}(1 + n_{\text{target}})}\right)$$
*(with base floor $S_{\min} = 0.20$ and target sample size $n_{\text{target}} = 2000$)*.

Where primary effect sizes and standard errors ($\text{SE}_i$) are available, Cortex invokes DerSimonian-Laird inverse-variance pooling:
$$w_i = \frac{1}{\text{SE}_i^2 + \tau_{\text{hetero}}^2}$$

### 3.3 Statistical Rigor Factor: $R_{\text{stat}}$
Penalizes $p$-hacking, underpowered exploratory trials, and uncorrected significance:
$$R_{\text{stat}} = \begin{cases}
1.00 & \text{if } p < 0.001 \lor BF_{10} \ge 100 \lor (\text{CI}_{\text{low}} > 0 \land \pi_{\text{power}} \ge 0.80) \\
0.85 & \text{if } p < 0.01 \lor BF_{10} \ge 30 \\
0.70 & \text{if } p < 0.05 \lor BF_{10} \ge 3 \\
0.35 & \text{if } p \ge 0.05 \text{ (statistically non-significant)} \\
0.50 & \text{if statistical parameters are unstated/unreported}
\end{cases}$$

### 3.4 Temporal Obsolescence Decay: $V_{\text{temporal}}(\Delta t)$
Let $\Delta t = t_{\text{current}} - t_{\text{pub}}$ and domain-specific half-life $t_{1/2}$:
$$V_{\text{temporal}}(\Delta t) = e^{-\left(\frac{\ln 2}{t_{1/2}}\right) \Delta t}$$
- *Computer Science & AI*: $t_{1/2} = 3.5\text{ years}$
- *Biomedicine & Pharmacology*: $t_{1/2} = 8.0\text{ years}$
- *Mathematics & Physics*: $t_{1/2} = 25.0\text{ years}$

### 3.5 Non-Linear Replication Factor: $\mathcal{R}(C)$
Let $k_{\text{rep}} \in \mathbb{N}$ denote independent successful replications and $k_{\text{ref}} \in \mathbb{N}$ denote failed replications:
$$\mathcal{R}(C) = \left( 1 + \alpha_{\text{rep}} \tanh\left(\frac{k_{\text{rep}}}{2}\right) \right) \cdot \left( 1 - \beta_{\text{ref}} \tanh\left(\frac{k_{\text{ref}}}{1.5}\right) \right)$$
*(with boost $\alpha_{\text{rep}} = 0.30$ and refutation penalty $\beta_{\text{ref}} = 0.85$)*.

---

## 4. Formal DF-QuAD Quantitative Bipolar Argumentation Semantics

We implement **DF-QuAD** (*Discontinuity-Free Quantitative Argumentation Debates*, Cayrol, Amgoud, Rago & Toni, 2016), guaranteeing mathematical convergence, bound preservation, and conservation:

### 4.1 Base Score Formulation: $\tau(C)$
Each claim $C$ has an intrinsic base score $\tau(C) \in [0.01, 0.99]$ computed from its own direct evidence:
$$\tau(C) = \operatorname{clamp}\left( \frac{W_{\text{sup}}(C)}{W_{\text{sup}}(C) + W_{\text{con}}(C) + \epsilon_0} \cdot \mathcal{R}(C), \ 0.01, \ 0.99 \right)$$
where $\epsilon_0 = 0.50$ is the uninformative Bayesian prior damping constant.

### 4.2 Bounded Combination Operator: $\mathcal{C}$
Let $\mathcal{A}(C) = \{a_1, \dots, a_k\}$ be the set of incoming attack edge weights and $\mathcal{S}(C) = \{s_1, \dots, s_m\}$ be the supportive weights. The combination operator $\mathcal{C}$ is defined as:
$$\mathcal{C}(\{v_1, \dots, v_m\}) = 1 - \prod_{j=1}^m (1 - v_j)$$
Let $v_{\text{att}} = \mathcal{C}(\mathcal{A}(C))$ and $v_{\text{supp}} = \mathcal{C}(\mathcal{S}(C))$.

### 4.3 DF-QuAD Epistemic Strength Transformation: $\sigma(C)$
The final updated strength $\sigma(C)$ is computed via:

$$\sigma(C) = \begin{cases}
\tau(C) & \text{if } v_{\text{att}} = 0 \land v_{\text{supp}} = 0 \quad \text{\textbf{(Conservation)}} \\
\tau(C) \cdot (1 - v_{\text{att}}) & \text{if } v_{\text{att}} > 0 \land v_{\text{supp}} = 0 \quad \text{\textbf{(Pure Attack)}} \\
\tau(C) + (1 - \tau(C)) \cdot v_{\text{supp}} & \text{if } v_{\text{att}} = 0 \land v_{\text{supp}} > 0 \quad \text{\textbf{(Pure Support)}} \\
\tau(C) - \tau(C) \cdot v_{\text{att}} + (1 - \tau(C)) \cdot v_{\text{supp}} & \text{if } v_{\text{att}} > 0 \land v_{\text{supp}} > 0 \quad \text{\textbf{(Bipolar Synthesis)}}
\end{cases}$$

---

## 5. Dialectical Parameter Divergence ($\Delta \kappa$)

When evidence clusters into a strong **Thesis** ($T$) and strong **Antithesis** ($A$), Cortex executes the **Parameter Divergence Resolution**:

### 5.1 Parameter Subtraction
$$\Delta \kappa = \kappa_T \setminus \kappa_A = \left\{ (\text{dim}, v_T, v_A) \mid \kappa_T[\text{dim}] \neq \kappa_A[\text{dim}] \right\}$$
over the five dimensions: $\{\text{threshold}, \text{cohort}, \text{dosage}, \text{setting}, \text{model}\}$.

### 5.2 Resolution Types
1. **Boundary Condition Resolution**: If $\Delta \kappa \neq \emptyset$:
   $$\text{Synthesis} = \text{Reconcile}(T, A, \Delta \kappa) \implies P(T \mid \kappa_T) \approx 1 \land P(A \mid \kappa_A) \approx 1$$
2. **Methodological Superiority Resolution**: If $\Delta \kappa = \emptyset$ and $M(\mathcal{M}_T) - M(\mathcal{M}_A) \ge 0.30$:
   $$\text{Synthesis} = \text{Dominance}(T) \implies T \text{ dominates due to higher-tier study design.}$$
3. **Genuine Epistemic Crisis**: If $\Delta \kappa = \emptyset$ and study designs are equal:
   $$\text{Synthesis} = \text{Equivalence}(T, A) \implies \text{Epistemic State set to } \texttt{uncertain}.$$
