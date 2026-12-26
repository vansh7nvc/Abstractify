# Cortex: Implementation Plan for a JMLR Submission

Prepared for Vansh Sharma, October 2026

## 1. Purpose and central claim

The paper should make one claim that can be tested: a structured evidence layer around a frontier language model produces better calibrated, more stable and more auditable syntheses of contested scientific questions than the same model alone, and the gain comes from specific components that can be isolated.

Two ideas carry the paper.

- Evidence aggregation: a calculus that turns extracted study metadata into calibrated belief, with weights that are fitted to data and not only hand-set.
- Evidence dependence: discounting studies that are not independent (same trial, same cohort, same group, same original data) and showing, in theory and in experiments, that this improves calibration.

Everything else is supporting machinery. If an ablation shows a component does not help, it moves to the appendix or is cut.

## 2. Scope decisions to lock first

- Four modules only: grounded perception, evidence calculus, argument graph with dialectical reasoner, calibration layer.
- Temporal cognition, paradigm-shift detection, the curiosity engine and the 7±2 branding move to future work. Working memory stays only as evidence selection under a context budget K, with an ablation.
- The LLM is the engine, Cortex is the evidence layer. The paper is framed as a harness, not a model.
- Primary venue: JMLR. The software toolkit can go to the JMLR open source track separately so the main paper stays on the method.
- Ground truth sources: Cochrane conclusions and replication outcomes (decide whether both are used, see section 4).
- Backbones: three currently available frontier models from different providers, with exact version strings recorded. The older names in the current specs (Claude 3.5 Sonnet, Gemini 1.5) should be replaced.

## 3. Phase 0: cleanup before any new work (weeks 1 to 2)

The existing manuscript and repo have problems that would sink a review. Fix these first.

### 3.1 Honesty of existing results

- Find out whether the baseline numbers in the benchmark table come from a simulator or from real model runs. If simulated, label them as simulated or remove them from the paper.
- Remove the Paper Target Threshold column and the idea that tests assert the paper's targets. Tests should check correctness of code, not that results hit a number.
- Reconcile the numbers that changed between drafts (ECE 0.114 versus 0.120, boundary resolution 89.2 percent versus 94.0 percent). Regenerate everything from one logged run.
- Treat perfect scores (0.0 percent flattening, 0.0 percent false concordance, 0.0 percent context degradation) as a warning that the metric may pass by construction. Redefine or drop them.
- Untick checklist items in the submission plan that have no results behind them yet.

### 3.2 Mathematical fixes

- Theorem 3: keep the corrected statement (the limit is 1 minus beta, not zero) and remove the word collapse unless beta is moved near 1.
- Recompute every case study number from the code and the formulas. The SGLT2 example as written cannot reach the reported confidence.
- Replication double counting: replication studies currently enter the weight sums and also the replication factor. Choose one route.
- DF-QuAD: either implement the published operator (Rago et al., 2016), in which the inputs are the strengths of attackers and supporters and the update depends on the difference of the two aggregates, or rename the current operator and prove its properties yourself. Fix the author attribution in the references.
- Theorems 1, 2 and 4 are properties of your own definitions. Present them as such, not as headline results.

### 3.3 Decisions and protocol

- Write the evaluation protocol, metrics, splits and statistical tests in a short document and freeze it before running any real experiment. Consider a time-stamped preregistration (OSF) so reviewers can see the plan came first.
- Create a frozen held-out test set that is never used for tuning.
- Set up experiment tracking: every run logs model version, prompt hash, seed, retrieval snapshot and code commit.

Exit gate: the manuscript has no number that cannot be regenerated from a logged run.

## 4. Phase 1: synthetic simulator (weeks 2 to 5)

This is the cheapest and most informative step, because truth is known and no extraction is needed.

### 4.1 Generative model

- A true effect for each claim, drawn from a specified prior, including a share of true nulls.
- Studies of different design tiers, each with its own bias variance and sampling variance that depends on n.
- Between-study heterogeneity (random effects) with a controllable variance.
- Publication bias: significant results are more likely to be observed, with a tunable selection strength.
- Dependence: clusters of studies that share data or a trial, with a tunable within-cluster correlation rho and a tunable duplication rate.
- Replication attempts: independent studies run later, with their own power.
- Scope variation: a hidden moderator that changes the true effect across subgroups, so boundary conditions exist in the data.

### 4.2 Methods compared on the simulator

- Naive vote or count of studies.
- Fixed-effect and random-effects meta-analysis (DerSimonian-Laird and REML).
- A Bayesian hierarchical model as a strong reference.
- Cortex with hand-set weights.
- Cortex with fitted weights.
- Cortex with and without the dependence discount, with oracle clusters and with estimated clusters.

### 4.3 Outputs

- Calibration curves, Brier score and ECE against the known truth, across a grid of heterogeneity, bias, publication bias and duplication settings.
- A map of where Cortex helps, where it ties a standard meta-analysis, and where it loses. Report the losses.

Exit gate: a clear answer to whether the dependence discount improves calibration under realistic settings. If it does not, rethink the central claim before building anything else.

## 5. Phase 2: grounded perception (weeks 4 to 9)

### 5.1 Data access and parsing

- Sources: PubMed and PubMed Central, Europe PMC, OpenAlex, Semantic Scholar, ClinicalTrials.gov, and the Retraction Watch database for retraction checks.
- Full text where licensing allows, abstracts otherwise. Use a PDF structure tool such as GROBID, and record where parsing fails.
- Cache a fixed retrieval snapshot per experiment so results are repeatable.

### 5.2 Extraction schema and prompts

- Schema-constrained output for the claim tuple: statement, scope vector (threshold, cohort, dosage, setting, model), design tier, n, effect size and type, confidence interval, p value or Bayes factor, power if reported, registry ID, dataset name, authors and institutions.
- Each field carries a source span and a flag for missing or inferred values.
- Normalize units and effect size types, and map conditions to a standard vocabulary (MeSH or UMLS) so scope comparison is possible.

### 5.3 Verification

- An entailment check that the cited span supports the extracted claim.
- Statistical recomputation: check that reported p values, confidence intervals and effect sizes are internally consistent (statcheck style), and flag suspicious means for small samples (GRIM style).
- Retraction and correction lookup for every study.

### 5.4 Extraction gold set and metrics

- Hand-annotate a gold set (aim for at least 200 papers across the three domains, two annotators on a subset for agreement).
- Report field-level accuracy, exact match on n and effect size, span entailment precision, and the rate of silent errors (confidently wrong values).
- Error injection study: perturb extracted values by known amounts and measure how final confidence moves. This feeds the robustness theory.

Exit gate: extraction accuracy on n, effect size and design tier is known, with an error profile. The pipeline can run end to end on raw abstracts.

## 6. Phase 3: evidence calculus and dependence (weeks 6 to 10)

### 6.1 Calculus variants

- Keep the current closed-form version as a prior and as a baseline.
- Add an inverse-variance and random-effects variant for studies with usable effect sizes and standard errors.
- Add a fitted variant: learn the design tier weights, the sample size curve, the statistical rigor factors and the replication parameters on a training split, with monotonicity and range constraints.
- Resolve how replications enter (one route only) and how missing values are handled.
- Sensitivity analysis: vary every hand-set constant and report how much the outputs move.

### 6.2 Dependence module

- Signals: shared registry IDs, shared cohort or dataset names, author and institution overlap, citation overlap, and reuse of the same original data.
- Clustering: group dependent studies, estimate within-cluster correlation (or fix it as a hyperparameter and show sensitivity).
- Discount: replace the raw study count by an effective count, for example n\_eff = m / (1 + (m - 1) rho), applied before weights enter the support and opposition sums.
- Evaluation: precision and recall of cluster detection against hand-labelled clusters and registry-derived clusters.

Exit gate: fitted weights and the dependence discount are implemented and tested on simulated and real data.

## 7. Phase 4: argument graph and dialectical reasoner (weeks 8 to 12)

- Relation labelling: LLM proposes supports, attacks, extends or replicates between claims, an entailment model gates low-confidence relations, and every relation stores its span.
- Graph semantics: implement DF-QuAD as published, with unit tests for conservation, monotonicity and boundedness. Decide how cycles are handled, because the original operator is defined for acyclic graphs. Use a published cyclic semantics or restrict the graph to acyclic structure, and state which.
- Scope divergence: compute the difference between the scope vectors of the strongest supporting and opposing claims, with normalized units so differences are real and not formatting artefacts.
- Dialectical reasoner: define precisely what a synthesis is, when each of the three resolution types applies, and prove termination. Replace the fixed 0.30 methodological margin with a tested or fitted value.
- Evaluation: compare detected scope divergence to blind human annotation on the boundary-resolution set.

Exit gate: graph results are stable, deterministic given the extracted claims, and match human judgement on a labelled set.

## 8. Phase 5: calibration layer (weeks 10 to 13)

- Fit Platt scaling and isotonic regression with cross-fitting so the calibration set never overlaps the test set.
- Consider conformal prediction as an additional guarantee on coverage.
- Define the four epistemic states with thresholds chosen on validation data, not by hand.
- Report Brier score with its decomposition into reliability, resolution and uncertainty, adaptive-bin ECE, reliability diagrams, and bootstrap confidence intervals. Show that low ECE is not coming from trivial mean predictions.

## 9. Phase 6: benchmark harness (weeks 6 to 16, in parallel)

### 9.1 Datasets

- Cochrane systematic reviews with expert conclusions and GRADE tables. Aim above 100, ideally 200 or more.
- Replication outcomes from SCORE, Many Labs, the Reproducibility Projects in psychology and cancer biology.
- SciFact and LitQA2 for claim verification and literature question answering, with a clear note that they do not measure calibration on contested questions by themselves.
- A boundary-resolution set of contested pairs with blind annotation by at least two experts and reported agreement (kappa).
- A temporal holdout: synthesize the literature up to year T and check against what the field concluded later.

### 9.2 Contamination control

Frontier models have probably seen many Cochrane reviews and well-known replication results. Use post-cutoff reviews where possible, the temporal holdout, and a check that compares model answers with and without retrieval to estimate memorization. Report this openly.

### 9.3 Conditions

- A: raw text straight to the model.
- B: the model sees the extracted claim table and reasons freely.
- C: B with a strong prompt asking for calibrated probabilities and moderators.
- D: the table plus the calculus only.
- E: D plus the argument graph and dialectical step.
- F: E plus the learned calibration layer.
- G: A or C followed by the same learned calibration layer, to isolate what calibration alone provides.
- External systems: PaperQA2, OpenScholar, a deep-research product, and a plain multi-agent debate setup.
- Each condition on three backbones, with at least five samples per question so run-to-run variance can be reported.
- Run the ladder once with gold extraction and once with pipeline extraction.

### 9.4 Statistics

- Bootstrap 95 percent intervals for every metric.
- Paired tests (Wilcoxon signed-rank) with exact p values and a correction for multiple comparisons.
- Effect sizes alongside p values.
- Ablations for each module, for the context budget K, and for each fitted parameter.
- Cost, token use and latency per condition.

Exit gate: the full grid runs from one command and reproduces the same tables from logs.

## 10. Phase 7: theory (weeks 4 to 18, in parallel)

Targets, in order of priority.

1. A generative model of correlated studies, with a result showing that naive weight summation is overconfident by a quantifiable factor and that the effective-count discount restores calibration under the model.
2. A relationship between the calculus and Bayesian random-effects meta-analysis: show the calculus is an approximation or special case, with an error bound.
3. Robustness: a Lipschitz-type bound on how errors in extracted n, effect size, design tier and estimated rho propagate to the final confidence.
4. Axiomatic characterization: list the desired properties (monotonicity, symmetry, replication resilience, conservation, independence discounting) and state what the calculus satisfies, what is unique and what is not.
5. Graph properties: existence, uniqueness and convergence for the chosen argumentation semantics, with the cyclic case handled explicitly.
6. Dialectical reasoner: a formal definition of synthesis, termination, and complexity.
7. Calibration guarantee under the generative model, and a clear statement of how it fails when the model is misspecified.

Every theorem gets a numerical check in the test suite (property-based tests), and a plain statement of its assumptions. A friend or supervisor who did not write the proofs should read all of them.

## 11. Phase 8: human study (weeks 14 to 18)

- Recruit at least three domain experts (clinicians or researchers) for blind ratings of syntheses from conditions A, C and F.
- Rubric: correctness, whether boundary conditions are identified, whether uncertainty is appropriate, and usefulness.
- Report inter-rater agreement, and randomize condition order and hide system identity.
- Check with your institution whether ethics review or an exemption is needed before recruiting.

## 12. Phase 9: engineering and reproducibility (continuous)

- Decide the split between the TypeScript kernel and the evaluation code. Most statistics and simulation tooling is easier in Python, so either port the kernel, expose it through a small service, or keep one reference implementation and test the other against it.
- Tests: property-based tests for all theorems, regression tests for case studies computed from code, end-to-end tests on a small fixed dataset.
- Continuous integration, a pinned environment, a Docker image, and one command to reproduce each table and figure.
- Release code, prompts, model versions, seeds, retrieval snapshots, annotations and the benchmark, with a license and a DOI (Zenodo).
- The live demo in Abstractify is optional for the paper. Do not let it delay the evaluation.

## 13. Phase 10: manuscript (weeks 16 to 24)

### 13.1 Structure

1. Introduction with one clear question and a plain statement of contributions.
2. Related work: computational argumentation, evidence synthesis and meta-analysis, scientific claim extraction, calibration of language models, multi-agent debate, and scientific literature agents.
3. Problem formulation and the claim ontology.
4. Evidence calculus and dependence discount.
5. Argument graph and dialectical reasoning.
6. Calibration layer.
7. Theory.
8. Experiments: simulator, external benchmarks, ablations, human study.
9. Failure cases, negative results, cost and latency.
10. Limitations and discussion.
11. Appendices: full proofs, annotation guidelines, prompts, extra results.

### 13.2 Writing rules

- Replace the abstract with measured wording and numbers from logged runs only. Avoid words like eliminates and novel unless the evidence is direct.
- State clearly which parts are adapted from prior work and which are new.
- Include at least a handful of failure cases where Cortex does worse than a baseline.
- JMLR style files, and plan for a long paper, with proofs in the appendix.
- Plan an arXiv preprint at the point where the main experiments are complete.

## 14. Timeline and decision gates

The schedule below assumes steady part-time work and is optimistic for one person. Treat the weeks as a target and the gates as the real structure.

- Weeks 1 to 2: cleanup and protocol freeze.
- Weeks 2 to 5: simulator. Gate 1: does dependence-aware weighting improve calibration under the simulator?
- Weeks 4 to 9: perception and extraction gold set.
- Weeks 6 to 10: calculus variants and dependence module.
- Weeks 8 to 12: graph and dialectical reasoner.
- Weeks 10 to 13: calibration layer.
- Weeks 6 to 16: benchmark harness and baselines. Gate 2: does condition F beat condition C followed by calibration (G) on held-out data?
- Weeks 14 to 18: human study.
- Weeks 4 to 18: theory in parallel.
- Weeks 16 to 24: writing, internal review, preprint, submission.

If Gate 2 fails, the paper becomes a careful partial result about what structured evidence handling does and does not add, which is still publishable. If Gate 1 fails, revisit the central claim before spending on extraction and baselines.

## 15. Risks and mitigations

- Frontier models plus a good prompt and post-hoc calibration match Cortex. Mitigation: include that baseline from the start and write the paper around what the harness adds beyond it.
- Extraction errors dominate. Mitigation: measure extraction separately, run the gold-extraction condition, and publish the error propagation bound.
- Contamination of benchmarks. Mitigation: temporal holdout, post-cutoff data, memorization checks.
- Ground truth for contested questions is ambiguous. Mitigation: define labels before experiments, use replication outcomes and Cochrane conclusions, and report annotator agreement.
- Theory ends up thin. Mitigation: prioritize the correlated-studies overconfidence result and the robustness bound, and consider TMLR or Artificial Intelligence if the theory does not reach JMLR depth.
- Cost of running many conditions with repeated samples. Mitigation: estimate token use early, start on a small subset, cache retrieval, and cap sampling on expensive backbones.
- Scope creep from the other modules. Mitigation: nothing outside the four modules is added until the ablations support it.

## 16. Resources required

- API budget for three backbones, multiple samples per question and all baselines, estimated after a pilot on a small subset.
- Compute for fitting, simulation and any entailment or extraction models you host.
- Data access: Cochrane Library (check licensing and institutional access), replication datasets, PubMed and Europe PMC dumps or APIs, ClinicalTrials.gov and Retraction Watch data.
- Annotators: at least two for extraction and boundary labels, and at least three domain experts for the human study.
- A reviewer for the proofs and a reviewer for the experimental design, ideally from outside the project.
- Storage and a reproducible environment for logs, snapshots and results.

## 17. Deliverables checklist

- Frozen evaluation protocol and preregistration.
- Corrected manuscript math and regenerated case studies.
- Synthetic simulator with documented parameters.
- Perception module with source spans, verification and a labelled extraction gold set.
- Calculus variants (hand-set, random-effects, fitted) with sensitivity analysis.
- Dependence module with a labelled cluster set and detector metrics.
- Argument graph with the published DF-QuAD operator and tests.
- Dialectical reasoner with a formal definition and termination proof.
- Calibration layer with cross-fitting and proper reporting.
- Benchmark harness with the full condition grid, three backbones and baselines.
- Human study with agreement statistics.
- Theory section with full proofs and numerical checks.
- Reproducibility package: code, data, prompts, seeds, environment.
- JMLR manuscript, preprint, and optionally an open source track submission for the toolkit.

## 18. First two weeks, concretely

1. Check whether the baseline numbers in the current benchmark come from a simulator or from real runs, and write down the answer.
2. Recompute the three case studies from the code and compare with the manuscript.
3. Decide the replication double counting route and the DF-QuAD route (published operator or renamed own operator).
4. Write the one-page evaluation protocol and choose the primary ground truth.
5. Sketch the simulator's generative model and parameter grid, then implement a first version with naive count, random-effects and Cortex as the three compared methods.
6. Pick the three backbones and run a small pilot to estimate cost.
