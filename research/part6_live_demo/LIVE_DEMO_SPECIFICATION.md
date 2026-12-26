# 🌐 Part 6: Abstractify Live Demo & Production Engine

**Module**: `research/part6_live_demo/`  
**Parent Project**: Cortex (`@abstractify/cortex`) & Abstractify  
**Target URL**: `https://abstractify.ai`  
**Status**: Production Integration Specification  

---

## 1. The Interactive Scientific Cockpit

The live demo hosted on Abstractify serves as the interactive verification platform for reviewers and users:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          ABSTRACTIFY LIVE WEB COCKPIT                       │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  [Search Bar]: e.g., "SGLT2 inhibitors renal preservation in stage 4 CKD"   │
│                                                                             │
│  ┌───────────────────────────────┬───────────────────────────────────────┐  │
│  │ THESIS (Supports)             │ ANTITHESIS (Contradicts)              │  │
│  │ • DAPA-CKD (RCT, n=4,304)     │ • Retrospective Cohort (n=82)         │  │
│  │ • Base Weight: W = 0.743      │ • Base Weight: W = 0.056              │  │
│  │ • eGFR Threshold: ≥ 25        │ • eGFR Threshold: < 20                │  │
│  └───────────────────────────────┴───────────────────────────────────────┘  │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ ⚡ DIALECTICAL BOUNDARY RESOLUTION (Δκ)                               │  │
│  │ "The apparent conflict resolves across baseline glomerular filtration │  │
│  │ threshold (Δκ_threshold: eGFR ≥ 25 vs < 20). Protection established   │  │
│  │ down to stage 4 CKD; stage 5 remains an unproven frontier."           │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  [Calibrated Credence Gauge]: 88.4% [State: CONFIDENT] [ECE: 0.120]         │
│  [Audit Trail]: View Exact Mathematical Decomposition (GRADE, S(n), Reps)   │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Serverless Bridge & Upstash Redis Caching

To ensure sub-second response times and eliminate redundant API costs:
- **Netlify Serverless Function**: `netlify/functions/agent/cortex-bridge.ts`.
- **Pre-computed Cache**: Claims, DF-QuAD graph topologies, and boundary condition resolutions are cached in **Upstash Redis** (`netlify/functions/shared/redis.ts`).
- **Second-Query Latency**: If another user or reviewer tests an existing controversy, the entire synthesis renders in **$< 800\text{ ms}$** with zero LLM API calls.

---

## 3. Double-Blind Reviewer URL Protocol
- During peer review, Abstractify hosts an anonymized demo endpoint (e.g., `https://cortex-demo.anonymous.org` or Hugging Face Space) with no author or institution branding.
- Upon acceptance, the official demo links directly to `https://abstractify.ai`.
