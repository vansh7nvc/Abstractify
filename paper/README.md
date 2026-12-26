# Cortex Academic Research Paper Package

This directory contains the academic research manuscript and citation databases for **Cortex (`@abstractify/cortex`)**, a novel epistemic cognitive architecture for scientific reasoning and meta-analytic synthesis.

## Contents

- **`cortex_paper.tex`**: Publication-ready LaTeX source formatted for academic submission (computer science / AI venues such as NeurIPS, ICLR, ACL, or arXiv).
- **`references.bib`**: BibTeX bibliography containing complete citation metadata for all referenced foundational works in philosophy of science, cognitive architectures, and formal argumentation.
- **`CORTEX_MASTER_PAPER_MAP.md`**: Master Research Paper, System Architecture & Operational Roadmap mapping the full paper, completed milestones, live benchmark scorecard, and multi-phase roadmap.
- **`CORTEX_RESEARCH_PAPER.md`**: Full Markdown manuscript including all definitions, theorems, mathematical proofs, algorithm blocks, and empirical benchmark tables.

## Quick Compilation

To compile the LaTeX manuscript to PDF:
```bash
pdflatex cortex_paper.tex
bibtex cortex_paper
pdflatex cortex_paper.tex
pdflatex cortex_paper.tex
```
