/**
 * Working Memory Module for Cortex (@abstractify/cortex)
 *
 * Enforces George Miller's (7 ± 2) cognitive capacity bottleneck and Nelson Cowan's
 * focus of attention. Computes dynamic attention weighting to prevent context flooding
 * and executes hierarchical chunking or least-attended eviction.
 */

import { ScientificClaim } from '../types.js';

export interface AttentionItem {
    claim: ScientificClaim;
    attentionScore: number;
    timestamp: number;
}

export class WorkingMemory {
    private capacity: number;
    private maxCapacity: number;
    private items: Map<string, AttentionItem> = new Map();

    constructor(capacity = 7, maxCapacity = 9) {
        this.capacity = capacity;
        this.maxCapacity = maxCapacity;
    }

    /**
     * Computes the dynamic attention score for a claim relative to query Q.
     * Att(C) = gamma1 * Sim + gamma2 * Controversy + gamma3 * Conf + gamma4 * Recency
     */
    public computeAttention(claim: ScientificClaim, query: string): number {
        // Syntactic keyword overlap proxy for lexical similarity
        const queryTerms = query
            .toLowerCase()
            .split(/\s+/)
            .filter((w) => w.length > 2);
        const claimText = (claim.statement + ' ' + (claim.scope.population || '')).toLowerCase();
        const matches = queryTerms.filter((t) => claimText.includes(t)).length;
        const sim = queryTerms.length > 0 ? matches / queryTerms.length : 0.5;

        // Controversy boost: maximal at Conf = 0.50
        const conf = claim.confidence ?? 0.5;
        const controversy = 1.0 - 2.0 * Math.abs(conf - 0.5);

        // Recency factor (papers closer to 2026 receive higher recency weight)
        const year = claim.sourceMetadata.year;
        const recency = Math.max(0.1, Math.min(1.0, (year - 2000) / 26.0));

        const gamma1 = 0.4;
        const gamma2 = 0.3;
        const gamma3 = 0.15;
        const gamma4 = 0.15;

        return gamma1 * sim + gamma2 * controversy + gamma3 * conf + gamma4 * recency;
    }

    /**
     * Ingests a scientific claim into working memory, enforcing the capacity limit.
     */
    public addClaim(
        claim: ScientificClaim,
        query: string,
    ): { evicted?: ScientificClaim; chunkCreated?: boolean } {
        const attentionScore = this.computeAttention(claim, query);
        const item: AttentionItem = {
            claim,
            attentionScore,
            timestamp: Date.now(),
        };

        this.items.set(claim.id, item);

        // Check capacity threshold (strict bound: cannot exceed maxCapacity)
        if (this.items.size > this.maxCapacity) {
            // Check if we can chunk claims sharing the same domain/scope
            const chunkResult = this.attemptHierarchicalChunking();
            if (chunkResult) {
                return { chunkCreated: true };
            }

            // Otherwise evict the item with the lowest attention score
            let lowestScore = Infinity;
            let lowestKey: string | null = null;

            for (const [key, val] of this.items.entries()) {
                if (val.attentionScore < lowestScore) {
                    lowestScore = val.attentionScore;
                    lowestKey = key;
                }
            }

            if (lowestKey) {
                const evictedItem = this.items.get(lowestKey);
                this.items.delete(lowestKey);
                return { evicted: evictedItem?.claim };
            }
        }

        return {};
    }

    /**
     * Compresses multiple claims sharing identical scope and direction into a single chunk.
     */
    private attemptHierarchicalChunking(): boolean {
        const scopeBuckets = new Map<string, string[]>();

        for (const [id, item] of this.items.entries()) {
            const scopeKey = item.claim.scope.population || item.claim.scope.domain || 'general';
            const bucket = scopeBuckets.get(scopeKey) || [];
            bucket.push(id);
            scopeBuckets.set(scopeKey, bucket);
        }

        for (const [scopeKey, ids] of scopeBuckets.entries()) {
            if (ids.length >= 3) {
                // Chunk first 3 claims together
                const claimsToChunk = ids.slice(0, 3).map((id) => this.items.get(id)!.claim);
                const chunkedId = `chunk_${scopeKey}_${Date.now()}`;
                const combinedStatement = claimsToChunk.map((c) => c.statement).join('; ');

                const compositeClaim: ScientificClaim = {
                    id: chunkedId,
                    statement: `Composite Synthesis [${scopeKey}]: ${combinedStatement}`,
                    scope: claimsToChunk[0].scope,
                    methodology: 'META',
                    metrics: {
                        sampleSize: claimsToChunk.reduce(
                            (sum, c) => sum + (c.metrics.sampleSize || 0),
                            0,
                        ),
                    },
                    sourceMetadata: {
                        paperId: 'composite_chunk',
                        title: `Hierarchical Chunk of ${claimsToChunk.length} claims`,
                        authors: ['Cortex Working Memory'],
                        year: 2026,
                    },
                    confidence:
                        claimsToChunk.reduce((sum, c) => sum + (c.confidence || 0.5), 0) /
                        claimsToChunk.length,
                };

                // Remove chunked items and insert composite
                ids.slice(0, 3).forEach((id) => this.items.delete(id));
                this.items.set(chunkedId, {
                    claim: compositeClaim,
                    attentionScore: 0.9, // Composite chunks retain high attention
                    timestamp: Date.now(),
                });
                return true;
            }
        }

        return false;
    }

    public getActiveClaims(): ScientificClaim[] {
        return Array.from(this.items.values())
            .sort((a, b) => b.attentionScore - a.attentionScore)
            .map((item) => item.claim);
    }

    public size(): number {
        return this.items.size;
    }

    public getCapacity(): number {
        return this.capacity;
    }

    public getMaxCapacity(): number {
        return this.maxCapacity;
    }

    public clear(): void {
        this.items.clear();
    }
}
