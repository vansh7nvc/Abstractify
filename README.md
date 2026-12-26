# 🎓 AbstractiFy

> **De-jargonize research. Find consensus. Map the science.**

[![Live Demo](https://img.shields.io/badge/demo-live-brightgreen?style=flat-square&logo=netlify)](https://abstractify1.netlify.app)
[![MIT License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-5.4-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Netlify Functions](https://img.shields.io/badge/Netlify-Serverless-00C7B7?style=flat-square&logo=netlify&logoColor=white)
![Gemini](https://img.shields.io/badge/Google%20Gemini-AI-4285F4?style=flat-square&logo=google&logoColor=white)
[![CodeQL Scan](https://img.shields.io/badge/CodeQL-Security%20Scan-brightgreen?style=flat-square&logo=github)](.github/workflows/codeql.yml)

![AbstractiFy Feature Suite](public/screenshots/abstractify_hero.svg)

## 🎬 Product Launch Video & Interactive Demo

- **1080p Launch Video**: [`abstractify-launch-1080p.mp4`](abstractify-launch-1080p.mp4) — 35-second, 16:9 (1920×1080) motion-graphics product reel with synchronized audio covering 12-source search, Cortex dialectical synthesis, the research cockpit, and 1-click exports.
- **Interactive Ad-Style Web Demo**: [`public/demo.html`](public/demo.html) — self-contained, scrubbable 5-scene browser showcase with Web Audio chimes.

<video src="abstractify-launch-1080p.mp4" controls width="100%" poster="public/screenshots/landing_page.jpg"></video>

## ℹ️ About

AbstractiFy is an open-source academic search and synthesis platform that transforms static literature lists into an interactive research intelligence workspace. It combines hybrid semantic search, structured extraction, and an interactive citation network to help researchers, students, and practitioners quickly understand consensus, compare study designs, and explore citation lineages — all without paywalls or proprietary lock-in.

Key points:

- Free and MIT-licensed: built to remain accessible to the research community.
- Multi-source academic ingestion: queries **12 scholarly & preprint databases** (Semantic Scholar, OpenAlex, arXiv, PubMed, Europe PMC, bioRxiv, CORE, Crossref, NASA ADS, DBLP, DOAJ, and Unpaywall) with cross-source deduplication and local semantic re-ranking.
- Interactive analysis: consensus meter, study comparison matrix, citation network graphs, research geography map, trend timeline, audio podcast briefs, and an in-document PDF visual copilot speed up literature triage and synthesis.

---

## ⚡ Why AbstractiFy? (Feature Comparison)

| Feature | AbstractiFy 🎓 | Google Scholar | Elicit | Consensus.ai |
|---|:---:|:---:|:---:|:---:|
| **100% Free & Open Source** | ✅ MIT | ✅ Free | ❌ Paid Tier | ❌ Paid Tier |
| **Consensus Meter** | ✅ Free | ❌ No | ❌ No | 💰 Paid |
| **Study Comparison Matrix** | ✅ Free | ❌ No | 💰 Paid | 💰 Paid |
| **Citation Network Graph** | ✅ Interactive | ❌ No | ❌ No | ❌ No |
| **Obsidian Graph & BibTeX Sync** | ✅ Native | ❌ No | ❌ No | ❌ No |
| **Local Vector Search (BYOK)** | ✅ Free | ❌ No | ❌ No | ❌ No |
| **PDF In-Doc Equation Explainer** | ✅ Native | ❌ No | ❌ No | ❌ No |

---

> **AbstractiFy** is a premium, zero-cost academic search and synthesis portal that transforms research exploration from static paper lists into an interactive, consensus-driven intelligence suite[...] 

---

## 📸 Latest Application Screenshots

| Landing Page | Consensus & Scientific Synthesis |
|---|---|
| ![AbstractiFy Landing Page](public/screenshots/landing_page.jpg) | ![Consensus & Scientific Synthesis](public/screenshots/consensus_synthesis.jpg) |

| Study Comparison Matrix | Interactive Citation Lineage |
|---|---|
| ![Study Comparison Matrix](public/screenshots/study_matrix.jpg) | ![Interactive Citation Lineage](public/screenshots/citation_lineage.jpg) |

| Literature Explorer (12 Sources) | Assistant & PDF Visual Copilot |
|---|---|
| ![Literature Explorer](public/screenshots/literature_explorer.jpg) | ![Assistant & PDF Visual Copilot](public/screenshots/pdf_copilot.jpg) |

---

## ✨ Features

### 🔍 Multi-Source Semantic Search & Deduplication
Dynamically queries **12 academic & preprint APIs** — **Semantic Scholar**, **OpenAlex**, **arXiv**, **PubMed**, **Europe PMC**, **bioRxiv**, **CORE**, **Crossref**, **NASA ADS**, **DBLP**, **DOAJ**, and **Unpaywall**. Cross-source deduplication, hybrid relevance ranking, and L2-normalized vector similarity re-ranking deliver unified, high-signal results.

### 📊 The Consensus Meter & Retraction Checks
Classifies findings from the top relevant papers on a query assertion (e.g., *"Does physical exercise decrease beta-amyloid accumulation?"*), visualising support vs. contradiction balances alongside automated DOI verification and Crossref retraction status checks.

### 🧮 Study Comparison Matrix & Multi-Format Export
Auto-extracts design parameters, core methodologies, primary outcomes, and limitations using structured JSON generation (Gemini schema parsing). Renders findings in an interactive table with one-click export to **Markdown**, **CSV**, **BibTeX**, **Obsidian**, and **PNG** screenshots.

### 🕸️ Interactive Citation Network, Geography Map & Trend Timeline
Visualises reference and citation lineages up to 2 degrees of depth using **vis-network**, plots global institutional research output on an interactive **Leaflet** map, and tracks publication velocity over time.

### 💬 In-Document PDF Visual Copilot & Equation Explainer
Upload academic PDFs for coordinate-mapped visual reading, local chunking, and RAG-based Q&A. A LaTeX parser identifies math equations (`$`/`$$`) and runs a structured breakdown of variables and mathematical intuition.

### 🎙️ Research Podcast Script & TTS Audio Briefs
Generates structured two-host audio overview scripts from synthesized papers (`podcast-script.ts`) paired with browser text-to-speech playback (`tts.js`) and estimated reading-time indicators.

### 🔗 Smart Citation Context & Open-Access Resolution
Analyses how a paper is cited by others — classifying citation intent (supports, contradicts, extends, methodological) — while resolving legal open-access PDF links via **Unpaywall** and surfacing **Altmetric** attention badges.

### 🤖 Multi-Agent Research Orchestration
Coordinates dedicated search, evidence analysis, methodology review, memory, and academic writing agents behind `POST /api/agent/multi-query`. Independent specialists can run in staged parallel phases, while sequential mode is available for deterministic workflows. Clients can request JSON results or `text/event-stream` lifecycle events for live agent visualizers.

### 🧠 Cortex Epistemic Reasoning Harness (`@abstractify/cortex`)
AbstractiFy now includes **Cortex** (`cortex/`), an open-source epistemic reasoning harness designed to wrap frontier LLMs in a structured evidence layer rather than flattening conflicting studies into generic summaries:
- **Grounded Perception (`perception.ts`)**: Extracts atomic claims with verbatim source spans, GRADE methodology tiers, and quantitative metrics ($n$, $\delta$, CI, $p$-value).
- **Meta-Analytic Confidence Calculus (`confidence-calculus.ts`)**: Combines continuous GRADE weighting, sample-size scaling, $n_{\text{eff}}$ cluster-dependence discounting, DerSimonian–Laird random-effects pooling, and non-linear replication discounting.
- **DF-QuAD Epistemic Graph & Dialectical Reasoner (`epistemic-graph.ts`, `dialectical-reasoner.ts`)**: Evaluates bipolar argumentation graphs under Rago et al. (2016) DF-QuAD semantics (DAG topological pass + damped Jacobi cyclic relaxation) and isolates boundary divergences ($\Delta\kappa$) under a configurable context budget $K$ (`working-memory.ts`).
- **Metacognition & Benchmarks (`metacognition.ts`, `benchmarks/`)**: Evaluates 50 contested scientific scenarios (`ECE = 0.120`, `Brier = 0.027`, `94.0%` boundary resolution, `4.0%` consensus flattening in `npx vitest run cortex`).
- **Academic Manuscript & Specs**: Tracked in [`paper/cortex_paper.tex`](paper/cortex_paper.tex), [`paper/CORTEX_RESEARCH_PAPER.md`](paper/CORTEX_RESEARCH_PAPER.md), and [`research/`](research/README.md).

### 🔒 Flexible Credentials Management
- **Secure Background Mode**: Runs with pre-configured server-side keys without exposing secrets to the client.
- **Bring Your Own Key (BYOK)**: Input your custom Gemini API key securely in the frontend settings panel.

---

## 🏗️ Architecture

```mermaid
graph TD
    User["User Browser"] -->|Search / Upload / Visual Copilot| FE["Frontend (Vanilla JS Modules + CSS)"]
    FE -->|API Requests / SSE| BF["Netlify Serverless Functions (TypeScript)"]

    subgraph External_APIs["External APIs & Data Sources"]
        SCHOLAR["12 Scholarly APIs (Semantic Scholar, OpenAlex, arXiv, PubMed, Crossref, etc.)"]
        GEM["Google Gemini API"]
    end

    subgraph Cloud_Infra["Optional Cloud Infrastructure"]
        UPSTASH["Upstash (Redis Cache, Vector, QStash Queue)"]
        R2["Cloudflare R2 (PDF & Artifact Storage)"]
    end

    BF --> SCHOLAR
    BF --> GEM
    BF -.-> UPSTASH
    BF -.-> R2

    FE -->|Vector Embeddings| EMBED["In-Memory Vector Search Index"]
    FE -->|Graph / Map / Math| VIS["vis-network + Leaflet + KaTeX + PDF.js"]
```

---

## 📂 Project Structure

```
Abstractify/
├── abstractify-launch-1080p.mp4        # 16:9 1080p product launch video
├── cortex/                             # Cortex Epistemic Reasoning Harness (@abstractify/cortex)
│   ├── __tests__/                      # 6 test suites (63 tests: calculus, DF-QuAD, perception, benchmarks)
│   ├── benchmarks/                     # 50 contested scientific scenarios & evaluator
│   ├── calculus/                       # GRADE, n_eff dependence, DerSimonian-Laird & replication calculus
│   ├── modules/                        # perception, working-memory, epistemic-graph, dialectical-reasoner, metacognition
│   ├── index.ts                        # Unified library facade
│   └── types.ts                        # Core epistemic TypeScript interfaces
│
├── paper/                              # Academic manuscript & references
│   ├── cortex_paper.tex                # LaTeX manuscript
│   ├── references.bib                  # BibTeX bibliography
│   ├── CORTEX_RESEARCH_PAPER.md        # Markdown paper draft
│   └── CORTEX_MASTER_PAPER_MAP.md      # Unified paper & implementation map
│
├── public/                             # Frontend (served as static files)
│   ├── index.html                      # Landing page + workspace UI
│   ├── demo.html                       # Interactive 35s ad-style product demo
│   ├── app.js                          # Client-side controller
│   ├── styles.css                      # Custom styling
│   ├── js/                             # Modular frontend features
│   │   ├── pdf-copilot.js              # In-document PDF visual reader
│   │   ├── network-visualizer.js       # vis-network citation graph
│   │   ├── research-map.js             # Leaflet research geography map
│   │   ├── trend-timeline.js           # Publication trend timeline
│   │   ├── export.js                   # Markdown, CSV, BibTeX & Obsidian export
│   │   ├── tts.js                      # Audio brief & TTS playback
│   │   ├── sessions.js                 # Saved research session manager
│   │   └── ...                         # altmetric, katex-helper, open-access, theme, shortcuts
│   └── screenshots/                    # App screenshots
│
├── netlify/functions/                  # Serverless API layer (TypeScript)
│   ├── _utils.ts                       # Shared: API keys, Gemini client, types
│   ├── agent/                          # Typed specialist agents + executive orchestrator
│   ├── search/                         # Deduplicator, hybrid ranker & 10+ source adapters
│   ├── shared/                         # Upstash Redis, Vector, QStash & Cloudflare R2 helpers
│   ├── multi-query.ts                  # Multi-agent JSON and SSE endpoint
│   ├── search.ts                       # Multi-source semantic search + re-ranking
│   ├── consensus.ts                    # Consensus Meter classification
│   ├── compare.ts                      # Study Comparison Matrix extraction
│   ├── citation-context.ts             # Smart citation intent analysis
│   ├── network-graph.ts                # Citation network builder
│   ├── doi-check.ts                    # DOI metadata resolution
│   ├── retraction-check.ts             # Retraction status verification
│   ├── oa-resolver.ts                  # Open-access PDF link resolver
│   ├── recommend.ts                    # Paper recommendations
│   ├── podcast-script.ts               # Audio overview script generator
│   ├── sessions.ts                     # Session persistence API
│   ├── tasks-worker.ts                 # Async QStash background worker
│   ├── pdf-upload.ts                   # PDF chunking handler
│   ├── pdf-chat.ts                     # In-document vector chat (RAG)
│   └── pdf-explain-math.ts             # LaTeX equation explainer
│
├── research/                           # Cortex research specifications & notebook
│   ├── part1_foundations/              # Claim ontology, DF-QuAD semantics & formal theorems
│   ├── part2_pipeline/                 # 4-module cognitive harness specification
│   ├── part3_benchmarks/               # Cochrane, SCORE & frozen evaluation protocol
│   ├── part4_kernel/                   # TypeScript kernel alignment map
│   ├── part5_manuscript/               # Publication & submission plan
│   ├── part6_live_demo/                # Live demo & caching specification
│   └── AbstractiFy_Research_Intelligence_System.ipynb
│
├── .github/                            # GitHub automation & community health
│   ├── ISSUE_TEMPLATE/                 # Structured YAML issue forms
│   │   ├── bug_report.yml              # Bug report form
│   │   ├── feature_request.yml         # Feature request form
│   │   ├── documentation.yml           # Documentation improvement form
│   │   └── config.yml                  # Issue chooser settings
│   ├── workflows/                      # GitHub Actions CI/CD
│   │   ├── ci.yml                      # Typecheck + Lint + Format + Vitest Coverage
│   │   ├── codeql.yml                  # CodeQL SAST security scan
│   │   ├── gitleaks.yml                # Secret scanning
│   │   ├── security-audit.yml          # npm audit dependency check
│   │   ├── release-drafter.yml         # Automated release notes
│   │   ├── dependabot-auto-merge.yml   # Dependabot automation
│   │   └── stale.yml                   # Stale issue/PR management
│   ├── PULL_REQUEST_TEMPLATE.md        # PR checklist template
│   ├── CODEOWNERS                      # Code review ownership
│   ├── FUNDING.yml                     # GitHub Sponsors config
│   └── dependabot.yml                  # Dependency update automation
│
├── .eslintrc.json                      # ESLint config
├── .prettierrc                         # Prettier config
├── .gitattributes                      # GitHub language detection
├── .env.example                        # Environment variable template
├── CONTRIBUTING.md                     # Contributor guide
├── CODE_OF_CONDUCT.md                  # Contributor Covenant v2.1
├── SECURITY.md                         # Vulnerability disclosure policy
├── CHANGELOG.md                        # Release history (Keep a Changelog)
├── LICENSE                             # MIT License
├── netlify.toml                        # Build config + security headers
├── package.json                        # Dependencies & scripts
└── tsconfig.json                        # TypeScript compiler options
```

---

## ⚙️ Quick Start

### Prerequisites

- [Node.js](https://nodejs.org/) v22+ (`>=22.23.4` per `package.json`)
- [Netlify CLI](https://docs.netlify.com/cli/get-started/) (`npm install -g netlify-cli`)
- A [Google Gemini API key](https://aistudio.google.com/app/apikey)

### Setup

```bash
# 1. Clone the repository
git clone https://github.com/vansh7nvc/Abstractify.git
cd Abstractify

# 2. Install dependencies
npm install

# 3. Configure environment
cp .env.example .env
# Edit .env and add your GEMINI_API_KEY

# 4. Start the dev server
netlify dev

# 5. Open http://localhost:8888
```

### 🐳 Docker Self-Hosting

Run a self-hosted local instance with a single command:

```bash
cp .env.example .env
docker compose up -d --build
# Open http://localhost:8888
```

### Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start local Netlify dev server |
| `npm test` | Run Vitest unit & integration test suite |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run test:coverage` | Run Vitest with V8 coverage thresholds |
| `npm run validate` | Run typecheck + lint + format:check + tests in one command |
| `npm run lint` | Run ESLint on serverless functions |
| `npm run lint:fix` | Auto-fix ESLint issues |
| `npm run format` | Format code with Prettier |
| `npm run format:check` | Check formatting without writing |
| `npm run typecheck` | TypeScript type checking |
| `npm run sync-wiki` | Sync documentation with GitHub Wiki |

---

## 🌐 Deployment

Deploy to Netlify in a single command:

```bash
netlify deploy --prod
```

> [!IMPORTANT]
> Configure `GEMINI_API_KEY` in **Netlify Site Settings** → **Environment variables** so serverless functions can access the model in production without exposing the key on the client.

---

## 🛡️ Security

- **Security headers** enforced via `netlify.toml` (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`)
- **Subresource Integrity (SRI)** enforced on third-party CDN scripts (`pdf.js`, `three.js`)
- **Automated security scanning** via **CodeQL**, **Gitleaks**, and **npm Security Audit** on every pull request
- **No client-side API key exposure** in Secure Background Mode
- **BYOK keys** are sent via headers, never persisted server-side
- For vulnerability reports, see our [Security Policy](SECURITY.md)

---

## 🗺️ Roadmap

Check out our public [ROADMAP.md](ROADMAP.md) to track project progress across Phase 1 to Phase 6.

---

## 🤝 Contributing & Community Support

We welcome contributions from everyone! Whether it's fixing a typo, improving documentation, or building a new feature — every contribution matters.

- 📖 Read the [Contributing Guide](CONTRIBUTING.md) to get started
- 🎯 Browse [36 community issue specifications](https://github.com/vansh7nvc/Abstractify/issues) ready for open source contributors
- 🏷️ Look for [`good first issue`](https://github.com/vansh7nvc/Abstractify/labels/good%20first%20issue) labels
- 💬 Read the [Community Support Guide](SUPPORT.md) for help & FAQ
- 📋 Check the [Code of Conduct](CODE_OF_CONDUCT.md)

---

## 📋 Changelog

All notable changes are documented in the [CHANGELOG](CHANGELOG.md), following the [Keep a Changelog](https://keepachangelog.com/) format.

---

## 🏆 Contributors Hall of Fame

Thank you to all our amazing open-source contributors! 💖

<a href="https://github.com/vansh7nvc/Abstractify/graphs/contributors">
  <img src="https://contrib.rocks/preview?repo=vansh7nvc%2FAbstractify" alt="AbstractiFy Contributors" />
</a>

Want to see your avatar here? Check out our [`good first issue`](https://github.com/vansh7nvc/Abstractify/labels/good%20first%20issue) list and submit your first PR! 🚀

---

## ⭐ Star History

If you find AbstractiFy useful, consider giving it a ⭐ on GitHub — it helps the project grow!

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).

**Copyright © 2026 Vansh Sharma**
