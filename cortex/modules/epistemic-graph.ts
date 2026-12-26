/**
 * Module 3a: Bipolar Epistemic Graph (G = (V, E)) for Cortex (@abstractify/cortex)
 *
 * Implements directed Quantitative Bipolar Argumentation (QBA) over ScientificClaims
 * using Rago, Cocarascu, & Toni (KR 2016) DF-QuAD semantics with:
 * - Distinct polar semantics for all 5 EpistemicRelationType relations
 * - Cluster/registry dependence-aware edge aggregation via n_eff discounting
 * - O(|V| + |E|) Kahn topological single-pass evaluation on DAGs
 * - Deterministic damped Jacobi fixed-point relaxation on cyclic argumentation graphs
 */

import { EpistemicEdge, ScientificClaim } from '../types.js';
import {
    DEFAULT_CLUSTER_RHO,
    calculateConfidence,
    calculateEffectiveSampleSize,
    calculateEvidenceWeight,
    dfQuadAggregate,
    dfQuadCombine,
} from '../calculus/confidence-calculus.js';

export interface EpistemicGraphOptions {
    /** Enable cluster/registry dependence discounting during edge aggregation (default: true). */
    dependenceAware?: boolean;
    /** Assumed within-cluster correlation rho in [0, 1] when dependenceAware is true (default: 0.5). */
    dependenceRho?: number;
    /** Multiplier for 'extends' edges relative to direct 'supports' (default: 0.5). */
    extensionWeightFactor?: number;
    /** Exponent >= 1.0 boosting independent 'replicates' edges via 1 - (1 - s)^p (default: 1.25). */
    replicationExponent?: number;
    /** Exponent >= 1.0 amplifying 'refutes' edges via 1 - (1 - s)^p (default: 1.5). */
    refutationExponent?: number;
    /** Reference year passed to calculateEvidenceWeight when deriving base scores (default: 2026). */
    currentYear?: number;
}

export interface PropagationOptions {
    maxIterations?: number;
    damping?: number;
    tolerance?: number;
    dependenceAware?: boolean;
    dependenceRho?: number;
}

export interface PropagationTelemetry {
    mode: 'dag' | 'cyclic';
    hasCycle: boolean;
    converged: boolean;
    iterations: number;
    maxDelta: number;
}

export interface TargetSummary {
    baseScore: number;
    attackScore: number;
    supportScore: number;
    finalConfidence: number;
}

interface GraphNode {
    claim: ScientificClaim;
    baseScore: number;
}

interface PolarEdgeEntry {
    strength: number;
    clusterKey?: string;
    sharesTargetCluster: boolean;
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) {
        return 0.0;
    }
    return Math.max(0.0, Math.min(1.0, value));
}

export class EpistemicGraph {
    private readonly nodes: Map<string, GraphNode> = new Map();
    private readonly edges: EpistemicEdge[] = [];
    private readonly incomingEdges: Map<string, EpistemicEdge[]> = new Map();
    private readonly outgoingEdges: Map<string, EpistemicEdge[]> = new Map();
    private readonly options: Required<EpistemicGraphOptions>;
    private lastTelemetry: PropagationTelemetry | undefined;

    constructor(options: EpistemicGraphOptions = {}) {
        this.options = {
            dependenceAware: options.dependenceAware ?? true,
            dependenceRho: clamp01(options.dependenceRho ?? DEFAULT_CLUSTER_RHO),
            extensionWeightFactor: clamp01(options.extensionWeightFactor ?? 0.5),
            replicationExponent: Math.max(1.0, options.replicationExponent ?? 1.25),
            refutationExponent: Math.max(1.0, options.refutationExponent ?? 1.5),
            currentYear: options.currentYear ?? 2026,
        };
    }

    private computeDefaultBaseScore(claim: ScientificClaim): number {
        if (claim.confidence !== undefined && Number.isFinite(claim.confidence)) {
            return clamp01(claim.confidence);
        }
        const intrinsicWeight =
            claim.intrinsicEvidenceWeight !== undefined &&
            Number.isFinite(claim.intrinsicEvidenceWeight)
                ? clamp01(claim.intrinsicEvidenceWeight)
                : calculateEvidenceWeight(claim, this.options.currentYear);
        return clamp01(
            calculateConfidence(
                [intrinsicWeight],
                [],
                claim.independentReplications ?? 0,
                claim.failedReplications ?? 0,
            ),
        );
    }

    public addClaim(claim: ScientificClaim, baseScore?: number): void {
        const resolvedBase =
            baseScore !== undefined && Number.isFinite(baseScore)
                ? clamp01(baseScore)
                : this.computeDefaultBaseScore(claim);
        this.nodes.set(claim.id, { claim, baseScore: resolvedBase });
        if (!this.incomingEdges.has(claim.id)) {
            this.incomingEdges.set(claim.id, []);
        }
        if (!this.outgoingEdges.has(claim.id)) {
            this.outgoingEdges.set(claim.id, []);
        }
    }

    public addEdge(edge: EpistemicEdge): EpistemicEdge {
        if (!this.nodes.has(edge.sourceId)) {
            throw new Error(`Cannot add edge: unknown sourceId "${edge.sourceId}"`);
        }
        if (!this.nodes.has(edge.targetId)) {
            throw new Error(`Cannot add edge: unknown targetId "${edge.targetId}"`);
        }

        const normalized: EpistemicEdge = {
            ...edge,
            id:
                edge.id ??
                `${edge.sourceId}::${edge.relation}::${edge.targetId}::${this.edges.length}`,
            weight: clamp01(edge.weight),
        };

        this.edges.push(normalized);
        this.incomingEdges.get(normalized.targetId)!.push(normalized);
        this.outgoingEdges.get(normalized.sourceId)!.push(normalized);
        return normalized;
    }

    public getClaim(id: string): ScientificClaim | undefined {
        return this.nodes.get(id)?.claim;
    }

    public getBaseScore(id: string): number | undefined {
        return this.nodes.get(id)?.baseScore;
    }

    public getEdges(targetId?: string): EpistemicEdge[] {
        if (targetId !== undefined) {
            return [...(this.incomingEdges.get(targetId) ?? [])];
        }
        return [...this.edges];
    }

    public size(): number {
        return this.nodes.size;
    }

    public edgeCount(): number {
        return this.edges.length;
    }

    public clear(): void {
        this.nodes.clear();
        this.edges.length = 0;
        this.incomingEdges.clear();
        this.outgoingEdges.clear();
        this.lastTelemetry = undefined;
    }

    public getLastPropagationTelemetry(): PropagationTelemetry | undefined {
        return this.lastTelemetry ? { ...this.lastTelemetry } : undefined;
    }

    /**
     * Returns a deterministic Kahn topological ordering of all node IDs if the graph is a DAG,
     * or null if any cycle (including self-loops) exists.
     */
    public getTopologicalOrder(): string[] | null {
        const nodeIds = Array.from(this.nodes.keys()).sort();
        const inDegree = new Map<string, number>();
        const uniqueTargets = new Map<string, Set<string>>();

        for (const id of nodeIds) {
            inDegree.set(id, 0);
            uniqueTargets.set(id, new Set());
        }

        for (const edge of this.edges) {
            if (edge.sourceId === edge.targetId) {
                return null;
            }
            const targets = uniqueTargets.get(edge.sourceId)!;
            if (!targets.has(edge.targetId)) {
                targets.add(edge.targetId);
                inDegree.set(edge.targetId, (inDegree.get(edge.targetId) ?? 0) + 1);
            }
        }

        const queue: string[] = [];
        for (const id of nodeIds) {
            if ((inDegree.get(id) ?? 0) === 0) {
                queue.push(id);
            }
        }

        const order: string[] = [];
        while (queue.length > 0) {
            const current = queue.shift()!;
            order.push(current);
            const neighbors = Array.from(uniqueTargets.get(current) ?? []).sort();
            for (const neighbor of neighbors) {
                const nextDeg = (inDegree.get(neighbor) ?? 0) - 1;
                inDegree.set(neighbor, nextDeg);
                if (nextDeg === 0) {
                    queue.push(neighbor);
                    queue.sort();
                }
            }
        }

        return order.length === nodeIds.length ? order : null;
    }

    public hasCycle(): boolean {
        return this.getTopologicalOrder() === null;
    }

    private mapEdgeToPolarEntry(
        edge: EpistemicEdge,
        sourceStrength: number,
        targetClaim: ScientificClaim,
        sourceClaim: ScientificClaim,
    ): { polarity: 'support' | 'attack'; entry: PolarEdgeEntry } {
        const raw = clamp01(sourceStrength * edge.weight);
        const sourceCluster =
            sourceClaim.clusterId?.trim() || sourceClaim.registryId?.trim() || undefined;
        const targetCluster =
            targetClaim.clusterId?.trim() || targetClaim.registryId?.trim() || undefined;
        const sameClusterAsTarget = Boolean(
            sourceCluster && targetCluster && sourceCluster === targetCluster,
        );

        switch (edge.relation) {
            case 'supports':
                return {
                    polarity: 'support',
                    entry: {
                        strength: raw,
                        clusterKey: sourceCluster,
                        sharesTargetCluster: false,
                    },
                };
            case 'extends':
                return {
                    polarity: 'support',
                    entry: {
                        strength: clamp01(raw * this.options.extensionWeightFactor),
                        clusterKey: sourceCluster,
                        sharesTargetCluster: false,
                    },
                };
            case 'replicates':
                return {
                    polarity: 'support',
                    entry: {
                        strength: sameClusterAsTarget
                            ? raw
                            : clamp01(1.0 - Math.pow(1.0 - raw, this.options.replicationExponent)),
                        clusterKey: sourceCluster,
                        sharesTargetCluster: sameClusterAsTarget,
                    },
                };
            case 'contradicts':
                return {
                    polarity: 'attack',
                    entry: {
                        strength: raw,
                        clusterKey: sourceCluster,
                        sharesTargetCluster: false,
                    },
                };
            case 'refutes':
                return {
                    polarity: 'attack',
                    entry: {
                        strength: clamp01(
                            1.0 - Math.pow(1.0 - raw, this.options.refutationExponent),
                        ),
                        clusterKey: sourceCluster,
                        sharesTargetCluster: false,
                    },
                };
        }
    }

    private aggregatePolarSide(
        entries: PolarEdgeEntry[],
        dependenceAware: boolean,
        rho: number,
    ): number {
        if (entries.length === 0) {
            return 0.0;
        }
        if (!dependenceAware) {
            return dfQuadAggregate(entries.map((entry) => entry.strength));
        }

        const independentSingletons: number[] = [];
        const clusters = new Map<string, PolarEdgeEntry[]>();

        for (const entry of entries) {
            if (!entry.clusterKey) {
                independentSingletons.push(entry.strength);
            } else {
                const existing = clusters.get(entry.clusterKey);
                if (existing) {
                    existing.push(entry);
                } else {
                    clusters.set(entry.clusterKey, [entry]);
                }
            }
        }

        const clusterStrengths: number[] = [];
        for (const clusterEntries of clusters.values()) {
            const hasTargetCluster = clusterEntries.some((entry) => entry.sharesTargetCluster);
            const sortedStrengths = clusterEntries
                .map((entry) => clamp01(entry.strength))
                .sort((a, b) => b - a);

            const offset = hasTargetCluster ? 1 : 0;
            let prevNEff = hasTargetCluster ? calculateEffectiveSampleSize(1, rho) : 0.0;
            let prodWeighted = 1.0;

            for (let idx = 0; idx < sortedStrengths.length; idx++) {
                const currNEff = calculateEffectiveSampleSize(idx + 1 + offset, rho);
                const delta = Math.max(0.0, currNEff - prevNEff);
                prevNEff = currNEff;
                if (delta > 0.0) {
                    prodWeighted *= Math.pow(1.0 - sortedStrengths[idx], delta);
                }
            }

            const sCluster = clamp01(1.0 - prodWeighted);
            clusterStrengths.push(sCluster);
        }

        return dfQuadAggregate([...independentSingletons, ...clusterStrengths]);
    }

    private aggregateIncoming(
        targetId: string,
        strengths: Map<string, number>,
        dependenceAware: boolean,
        rho: number,
    ): { vAtt: number; vSupp: number } {
        const targetNode = this.nodes.get(targetId)!;
        const incoming = this.incomingEdges.get(targetId) ?? [];
        const supportEntries: PolarEdgeEntry[] = [];
        const attackEntries: PolarEdgeEntry[] = [];

        for (const edge of incoming) {
            const sourceNode = this.nodes.get(edge.sourceId);
            if (!sourceNode) {
                continue;
            }
            const sourceStrength = strengths.get(edge.sourceId) ?? sourceNode.baseScore;
            const mapped = this.mapEdgeToPolarEntry(
                edge,
                sourceStrength,
                targetNode.claim,
                sourceNode.claim,
            );
            if (mapped.polarity === 'support') {
                supportEntries.push(mapped.entry);
            } else {
                attackEntries.push(mapped.entry);
            }
        }

        return {
            vAtt: this.aggregatePolarSide(attackEntries, dependenceAware, rho),
            vSupp: this.aggregatePolarSide(supportEntries, dependenceAware, rho),
        };
    }

    public propagate(options: PropagationOptions = {}): Map<string, number> {
        const strengths = new Map<string, number>();
        if (this.nodes.size === 0) {
            this.lastTelemetry = {
                mode: 'dag',
                hasCycle: false,
                converged: true,
                iterations: 0,
                maxDelta: 0,
            };
            return strengths;
        }

        const dependenceAware = options.dependenceAware ?? this.options.dependenceAware;
        const rho = clamp01(options.dependenceRho ?? this.options.dependenceRho);

        for (const [id, node] of this.nodes.entries()) {
            strengths.set(id, node.baseScore);
        }

        const topoOrder = this.getTopologicalOrder();
        if (topoOrder !== null) {
            for (const id of topoOrder) {
                const baseScore = this.nodes.get(id)!.baseScore;
                const { vAtt, vSupp } = this.aggregateIncoming(id, strengths, dependenceAware, rho);
                strengths.set(id, dfQuadCombine(baseScore, vAtt, vSupp));
            }
            this.lastTelemetry = {
                mode: 'dag',
                hasCycle: false,
                converged: true,
                iterations: 1,
                maxDelta: 0,
            };
            return strengths;
        }

        const maxIterations = Math.max(1, options.maxIterations ?? 50);
        const damping = Math.max(0.01, Math.min(1.0, options.damping ?? 0.85));
        const tolerance = Math.max(1e-12, options.tolerance ?? 1e-6);
        const nodeIds = Array.from(this.nodes.keys()).sort();

        let current = strengths;
        let maxDelta = 0;

        for (let iter = 1; iter <= maxIterations; iter++) {
            const next = new Map<string, number>();
            maxDelta = 0;

            for (const id of nodeIds) {
                const baseScore = this.nodes.get(id)!.baseScore;
                const { vAtt, vSupp } = this.aggregateIncoming(id, current, dependenceAware, rho);
                const target = dfQuadCombine(baseScore, vAtt, vSupp);
                const prev = current.get(id)!;
                const updated = clamp01((1.0 - damping) * prev + damping * target);
                next.set(id, updated);
                maxDelta = Math.max(maxDelta, Math.abs(updated - prev));
            }

            current = next;
            if (maxDelta < tolerance) {
                this.lastTelemetry = {
                    mode: 'cyclic',
                    hasCycle: true,
                    converged: true,
                    iterations: iter,
                    maxDelta,
                };
                return current;
            }
        }

        this.lastTelemetry = {
            mode: 'cyclic',
            hasCycle: true,
            converged: false,
            iterations: maxIterations,
            maxDelta,
        };
        return current;
    }

    public summarizeTarget(targetId: string, options: PropagationOptions = {}): TargetSummary {
        const node = this.nodes.get(targetId);
        if (!node) {
            throw new Error(`Unknown target claim id "${targetId}"`);
        }
        const strengths = this.propagate(options);
        const dependenceAware = options.dependenceAware ?? this.options.dependenceAware;
        const rho = clamp01(options.dependenceRho ?? this.options.dependenceRho);
        const { vAtt, vSupp } = this.aggregateIncoming(targetId, strengths, dependenceAware, rho);

        return {
            baseScore: node.baseScore,
            attackScore: vAtt,
            supportScore: vSupp,
            finalConfidence: strengths.get(targetId)!,
        };
    }
}
