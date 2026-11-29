import { describe, it, expect } from 'vitest';
import { Paper } from '../_utils.js';
import {
    deduplicatePapers,
    normalizeTitle,
    titleSimilarity,
} from '../search/deduplicator.js';
import {
    computeBm25Scores,
    computeCitationVelocity,
    rankPapersHybrid,
} from '../search/ranker.js';

describe('Multi-Source Paper Deduplicator & Hybrid Cross-Ranker (Issue #35)', () => {
    describe('Deduplicator', () => {
        it('merges duplicates by normalized DOI and combines citations, OA PDFs, and sources', () => {
            const papers: Paper[] = [
                {
                    id: 'pmid:123',
                    title: 'Attention Is All You Need',
                    authors: ['Ashish Vaswani'],
                    year: 2017,
                    abstract: 'Short abstract from PubMed.',
                    doi: 'https://doi.org/10.48550/ARXIV.1706.03762',
                    citations: 100,
                    sources: ['PubMed'],
                },
                {
                    id: 'arxiv:1706.03762',
                    title: 'Attention is all you need.',
                    authors: ['Ashish Vaswani', 'Noam Shazeer'],
                    year: 2017,
                    abstract:
                        'The dominant sequence transduction models are based on complex recurrent or convolutional neural networks.',
                    doi: '10.48550/arxiv.1706.03762',
                    citations: 50000,
                    downloadUrl: 'https://arxiv.org/pdf/1706.03762.pdf',
                    sources: ['arXiv'],
                },
            ];

            const deduped = deduplicatePapers(papers);
            expect(deduped).toHaveLength(1);
            expect(deduped[0].citations).toBe(50000);
            expect(deduped[0].downloadUrl).toBe('https://arxiv.org/pdf/1706.03762.pdf');
            expect(deduped[0].authors).toEqual(['Ashish Vaswani', 'Noam Shazeer']);
            expect(deduped[0].sources).toEqual(['PubMed', 'arXiv']);
        });

        it('merges near-duplicate titles (>= 92% Levenshtein) within +/- 1 year without DOIs', () => {
            const papers: Paper[] = [
                {
                    id: 'oa-1',
                    title: 'CRISPR-Cas9 Genome Engineering in Human Cells',
                    authors: ['Doudna J'],
                    year: 2023,
                    abstract: 'Genome engineering study in human cell lines.',
                    citations: 25,
                    sources: ['OpenAlex'],
                },
                {
                    id: 'epmc-1',
                    title: 'CRISPR-Cas9 Genome Engineering in Human Cell',
                    authors: ['Doudna J', 'Charpentier E'],
                    year: 2024,
                    abstract: 'Genome engineering study in human cell lines with extended analysis.',
                    citations: 40,
                    downloadUrl: 'https://europepmc.org/articles/PMC123?pdf=render',
                    sources: ['Europe PMC'],
                },
            ];

            expect(
                titleSimilarity(normalizeTitle(papers[0].title), normalizeTitle(papers[1].title)),
            ).toBeGreaterThanOrEqual(0.92);

            const deduped = deduplicatePapers(papers);
            expect(deduped).toHaveLength(1);
            expect(deduped[0].citations).toBe(40);
            expect(deduped[0].sources).toEqual(['OpenAlex', 'Europe PMC']);
        });

        it('does not merge papers with similar titles if publication years differ by > 1 year', () => {
            const papers: Paper[] = [
                {
                    id: 'p1',
                    title: 'Deep Learning for Protein Structure Prediction',
                    authors: ['A'],
                    year: 2018,
                    abstract: '2018 study.',
                    citations: 10,
                },
                {
                    id: 'p2',
                    title: 'Deep Learning for Protein Structure Prediction',
                    authors: ['B'],
                    year: 2024,
                    abstract: '2024 study.',
                    citations: 20,
                },
            ];

            const deduped = deduplicatePapers(papers);
            expect(deduped).toHaveLength(2);
        });

        it('deduplicates 120 mixed papers with >= 40% duplication in under 50ms', () => {
            const domains = [
                'Quantum Error Correction',
                'CRISPR Base Editing',
                'Graph Neural Networks',
                'Paleoclimate Modeling',
                'Single-Cell Proteomics',
                'Federated Differential Privacy',
                'Perovskite Solar Photovoltaics',
                'mRNA Lipid Nanoparticles',
                'Gravitational Wave Interferometry',
                'Autonomous Robotic Manipulation',
            ];
            const methods = [
                'Variational Autoencoders',
                'Bayesian Optimization',
                'Cryo-EM Reconstruction',
                'Sparse Tensor Decomposition',
                'Reinforcement Learning',
                'Topological Data Analysis',
                'Spectral Clustering',
            ];
            const makeTitle = (i: number) =>
                `${domains[i % domains.length]} via ${methods[Math.floor(i / domains.length) % methods.length]} in Cohort ${i}`;

            const mixed: Paper[] = [];
            for (let i = 0; i < 70; i++) {
                mixed.push({
                    id: `srcA:${i}`,
                    title: makeTitle(i),
                    authors: [`Author ${i}`],
                    year: 2020 + (i % 5),
                    abstract: `Detailed abstract number ${i} covering ${domains[i % domains.length]}.`,
                    doi: i % 2 === 0 ? `10.1000/paper.${i}` : undefined,
                    citations: i * 3,
                    sources: ['Semantic Scholar'],
                });
            }
            // Add 50 duplicates (41.6% duplication)
            for (let i = 0; i < 50; i++) {
                mixed.push({
                    id: `srcB:${i}`,
                    title: `${makeTitle(i)}!`,
                    authors: [`Author ${i}`, `Coauthor ${i}`],
                    year: 2020 + (i % 5),
                    abstract: `Detailed abstract number ${i}.`,
                    doi: i % 2 === 0 ? `https://doi.org/10.1000/PAPER.${i}` : undefined,
                    citations: i * 5,
                    downloadUrl: `https://repo.org/${i}.pdf`,
                    sources: ['CORE'],
                });
            }

            const start = performance.now();
            const deduped = deduplicatePapers(mixed);
            const elapsed = performance.now() - start;

            expect(deduped).toHaveLength(70);
            expect(elapsed).toBeLessThan(50);
        });
    });

    describe('Hybrid Cross-Ranker', () => {
        it('computeBm25Scores scores relevant titles higher than unrelated ones', () => {
            const papers: Paper[] = [
                {
                    id: '1',
                    title: 'Quantum Computing Algorithms',
                    authors: [],
                    year: 2022,
                    abstract: 'Shor algorithm and quantum error correction.',
                    citations: 10,
                },
                {
                    id: '2',
                    title: 'CRISPR Gene Editing in Yeast',
                    authors: [],
                    year: 2022,
                    abstract: 'Genome editing using Cas9 endonuclease.',
                    citations: 10,
                },
            ];

            const scores = computeBm25Scores('CRISPR gene editing', papers);
            expect(scores[1]).toBeGreaterThan(scores[0]);
        });

        it('computeCitationVelocity favors recent high-impact papers', () => {
            const recent: Paper = {
                id: '1',
                title: 'Recent',
                authors: [],
                year: 2025,
                abstract: '...',
                citations: 100,
            };
            const old: Paper = {
                id: '2',
                title: 'Old',
                authors: [],
                year: 2000,
                abstract: '...',
                citations: 100,
            };
            expect(computeCitationVelocity(recent, 2026)).toBeGreaterThan(
                computeCitationVelocity(old, 2026),
            );
        });

        it('rankPapersHybrid fuses BM25, citation velocity, and vector scores via RRF and demotes retracted papers', () => {
            const papers: Paper[] = [
                {
                    id: 'retracted',
                    title: 'CRISPR Gene Editing Breakthrough',
                    authors: [],
                    year: 2024,
                    abstract: 'CRISPR gene editing breakthrough.',
                    citations: 500,
                    isRetracted: true,
                },
                {
                    id: 'relevant',
                    title: 'CRISPR Gene Editing Specificity',
                    authors: [],
                    year: 2024,
                    abstract: 'High precision CRISPR gene editing in human cells.',
                    citations: 120,
                },
                {
                    id: 'unrelated',
                    title: 'Astrophysics of Neutron Stars',
                    authors: [],
                    year: 2024,
                    abstract: 'Pulsar timing arrays and gravitational waves.',
                    citations: 200,
                },
            ];

            const vectorScores = new Map<string, number>([
                ['retracted', 0.9],
                ['relevant', 0.92],
                ['unrelated', 0.1],
            ]);

            const ranked = rankPapersHybrid('CRISPR gene editing', papers, { vectorScores });
            expect(ranked[0].id).toBe('relevant');
            expect(ranked[ranked.length - 1].id).toBe('retracted');
        });
    });
});
