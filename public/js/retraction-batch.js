/**
 * Batch Retraction & Correction Status Client (Phase 3 / Issue #28)
 * Replaces per-card GET /api/doi-check calls with chunked POST /api/retraction-check,
 * case-insensitive DOI deduplication, sessionStorage caching (non-unknown only),
 * and explicit 4-state reliability classification.
 */

const RETRACTION_CACHE_PREFIX = 'doi_retraction_';
export const DEFAULT_CHUNK_SIZE = 25;

/**
 * Normalizes a DOI string by stripping URI prefixes, `doi:` prefixes, and bounding slashes/whitespace.
 * Matches server-side `normalizeDoi` in `netlify/functions/search/sources/crossref.ts`.
 * @param {string} rawDoi
 * @returns {string}
 */
export function normalizeDoiClient(rawDoi) {
    if (typeof rawDoi !== 'string') return '';
    return rawDoi
        .trim()
        .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
        .replace(/^doi:\s*/i, '')
        .replace(/^\/+|\/+$/g, '')
        .trim();
}

/**
 * Deduplicates normalized DOIs case-insensitively (preserving first-seen casing and
 * visible-first order) and splits them into chunks of at most `maxSize` (default 25).
 * @param {string[]} dois
 * @param {number} [maxSize=25]
 * @returns {string[][]}
 */
export function chunkDois(dois, maxSize = DEFAULT_CHUNK_SIZE) {
    if (!Array.isArray(dois) || dois.length === 0) return [];
    const limit = Math.max(1, Number.isFinite(Number(maxSize)) ? Math.floor(Number(maxSize)) : DEFAULT_CHUNK_SIZE);

    const seen = new Set();
    const unique = [];
    for (const raw of dois) {
        const normalized = normalizeDoiClient(raw);
        if (!normalized) continue;
        const lower = normalized.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        unique.push(normalized);
    }

    const chunks = [];
    for (let i = 0; i < unique.length; i += limit) {
        chunks.push(unique.slice(i, i + limit));
    }
    return chunks;
}

/**
 * Computes the explicit 4-state reliability status for a paper + optional Crossref entry.
 * States:
 * - 'retracted'     -> 'Retracted'
 * - 'corrected'     -> 'Corrected'
 * - 'checked-clean' -> 'Checked (No Notices)'
 * - 'unchecked'     -> 'Unchecked / No DOI'
 *
 * @param {Object|null|undefined} paper
 * @param {Object|null|undefined} [entry]
 * @returns {{ status: string, label: string, badgeClass: string, noticeDoi: string|null, updatedDate: string|null }}
 */
export function getRetractionState(paper, entry) {
    const resolved = entry || paper?._retractionEntry || paper?.retractionEntry || null;

    if (paper?.isRetracted || resolved?.isRetracted) {
        return {
            status: 'retracted',
            label: 'Retracted',
            badgeClass:
                'px-2 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 font-bold text-xs',
            noticeDoi: resolved?.noticeDoi || null,
            updatedDate: resolved?.updatedDate || null,
        };
    }

    if (paper?.hasCorrections || resolved?.hasCorrections) {
        return {
            status: 'corrected',
            label: 'Corrected',
            badgeClass:
                'px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold text-xs',
            noticeDoi: resolved?.noticeDoi || null,
            updatedDate: resolved?.updatedDate || null,
        };
    }

    if (resolved && resolved.type !== 'unknown') {
        return {
            status: 'checked-clean',
            label: 'Checked (No Notices)',
            badgeClass:
                'px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs',
            noticeDoi: null,
            updatedDate: resolved?.updatedDate || null,
        };
    }

    return {
        status: 'unchecked',
        label: 'Unchecked / No DOI',
        badgeClass:
            'px-2 py-0.5 rounded bg-surface-muted text-secondary border border-outline text-xs',
        noticeDoi: null,
        updatedDate: null,
    };
}

function readCachedEntry(storage, lowerDoi) {
    if (!storage || typeof storage.getItem !== 'function') return null;
    try {
        const raw = storage.getItem(RETRACTION_CACHE_PREFIX + lowerDoi);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || parsed.type === 'unknown') {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

function writeCachedEntry(storage, lowerDoi, entry) {
    if (!storage || typeof storage.setItem !== 'function') return;
    if (!entry || typeof entry !== 'object' || entry.type === 'unknown') return;
    try {
        storage.setItem(RETRACTION_CACHE_PREFIX + lowerDoi, JSON.stringify(entry));
    } catch {
        // Ignore storage quota or restricted-mode errors
    }
}

/**
 * Fetches retraction/correction status in batches (`<= 25` DOIs per request) via `POST /api/retraction-check`.
 * Uses sessionStorage caching for non-`unknown` entries, matches response keys case-insensitively,
 * updates each `paper` object in place, and never throws on HTTP/network errors.
 *
 * @param {Array<Object>} papers
 * @param {Object} [options]
 * @param {Function} [options.fetchFn=fetch]
 * @param {Record<string, string>} [options.headers={}]
 * @param {Storage|null} [options.storage]
 * @param {number} [options.chunkSize=25]
 * @param {string} [options.endpoint='/api/retraction-check']
 * @returns {Promise<Record<string, Object>>}
 */
export async function fetchRetractionBatch(papers, options = {}) {
    if (!Array.isArray(papers) || papers.length === 0) return {};

    const {
        fetchFn = typeof fetch === 'function' ? fetch : null,
        headers = {},
        storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
        chunkSize = DEFAULT_CHUNK_SIZE,
        endpoint = '/api/retraction-check',
    } = options;

    const resolvedByLower = new Map();
    const uncachedDois = [];

    for (const paper of papers) {
        const normDoi = normalizeDoiClient(paper?.doi);
        if (!normDoi) continue;
        const lower = normDoi.toLowerCase();

        if (paper._retractionEntry && paper._retractionEntry.type !== 'unknown') {
            resolvedByLower.set(lower, paper._retractionEntry);
            continue;
        }

        if (resolvedByLower.has(lower)) continue;

        const cached = readCachedEntry(storage, lower);
        if (cached) {
            resolvedByLower.set(lower, cached);
        } else {
            uncachedDois.push(normDoi);
        }
    }

    const chunks = chunkDois(uncachedDois, chunkSize);
    if (chunks.length > 0 && typeof fetchFn === 'function') {
        for (const chunk of chunks) {
            try {
                const res = await fetchFn(endpoint, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...headers,
                    },
                    body: JSON.stringify({ dois: chunk }),
                });

                if (!res || !res.ok) continue;

                const data = await res.json().catch(() => null);
                if (!data || typeof data !== 'object' || Array.isArray(data)) continue;

                const responseLowerMap = new Map();
                for (const [k, v] of Object.entries(data)) {
                    if (!v || typeof v !== 'object') continue;
                    const normKey = normalizeDoiClient(k) || k;
                    responseLowerMap.set(normKey.toLowerCase(), v);
                }

                for (const doi of chunk) {
                    const lower = doi.toLowerCase();
                    const entry = responseLowerMap.get(lower);
                    if (!entry) continue;
                    resolvedByLower.set(lower, entry);
                    if (entry.type !== 'unknown') {
                        writeCachedEntry(storage, lower, entry);
                    }
                }
            } catch {
                // Isolate HTTP/network errors; unresolved DOIs remain unchecked
            }
        }
    }

    const output = {};
    for (const paper of papers) {
        if (!paper || typeof paper !== 'object') continue;
        const normDoi = normalizeDoiClient(paper.doi);
        const entry = normDoi ? resolvedByLower.get(normDoi.toLowerCase()) || null : null;

        if (entry) {
            paper._retractionEntry = entry;
            paper.retractionEntry = entry;
            if (entry.isRetracted) paper.isRetracted = true;
            if (entry.hasCorrections) paper.hasCorrections = true;
            output[normDoi] = entry;
        }

        const state = getRetractionState(paper, entry);
        paper.retractionStatus = state.status;
    }

    return output;
}

/**
 * Updates a paper card's pre-allocated `.retraction-slot` inside `.paper-meta-pills`
 * and inserts `.retraction-banner` into `.paper-card-content` when retracted.
 * Stores `_retractionEntry` and `retractionStatus` on `paper` so re-renders preserve state.
 *
 * @param {Object} paper
 * @param {Element} card
 * @param {Object|null|undefined} entry
 * @returns {{ status: string, label: string, badgeClass: string, noticeDoi: string|null, updatedDate: string|null }}
 */
export function applyRetractionStateToCard(paper, card, entry) {
    if (paper && typeof paper === 'object' && entry && typeof entry === 'object') {
        paper._retractionEntry = entry;
        paper.retractionEntry = entry;
        if (entry.isRetracted) paper.isRetracted = true;
        if (entry.hasCorrections) paper.hasCorrections = true;
    }

    const state = getRetractionState(paper, entry);
    if (paper && typeof paper === 'object') {
        paper.retractionStatus = state.status;
    }

    if (!card) return state;

    const metaContainer = card.querySelector('.paper-meta-pills');
    const contentContainer = card.querySelector('.paper-card-content');

    let slot = card.querySelector('.retraction-slot');
    if (!slot && metaContainer) {
        slot = document.createElement('span');
        slot.className = 'retraction-slot inline-flex items-center gap-1.5 min-h-[22px]';
        metaContainer.appendChild(slot);
    }

    if (slot) {
        slot.innerHTML = '';

        const dot = document.createElement('span');
        dot.className = 'text-secondary-muted';
        dot.textContent = '•';
        slot.appendChild(dot);

        const badge = document.createElement('span');
        badge.dataset.retractionStatus = state.status;

        if (state.status === 'retracted') {
            badge.className =
                'retraction-badge px-2 py-0.5 rounded text-xs font-mono font-bold inline-flex items-center gap-1 shadow-sm';
            badge.title = 'This publication has been RETRACTED according to Crossref metadata';
            const icon = document.createElement('span');
            icon.className = 'material-symbols-outlined text-xs text-rose-500';
            icon.textContent = 'warning';
            const label = document.createElement('span');
            label.textContent = state.label;
            badge.appendChild(icon);
            badge.appendChild(label);
        } else if (state.status === 'corrected') {
            badge.className =
                'correction-badge px-2 py-0.5 rounded text-xs font-mono inline-flex items-center gap-1';
            badge.title = 'This publication has formal corrections or errata';
            const icon = document.createElement('span');
            icon.className = 'material-symbols-outlined text-xs text-amber-500';
            icon.textContent = 'edit_note';
            const label = document.createElement('span');
            label.textContent = state.label;
            badge.appendChild(icon);
            badge.appendChild(label);
        } else if (state.status === 'checked-clean') {
            badge.className =
                'retraction-clean-badge px-2 py-0.5 rounded text-xs font-mono inline-flex items-center gap-1';
            badge.title = 'Checked against Crossref Crossmark: no retraction or correction notices';
            const icon = document.createElement('span');
            icon.className = 'material-symbols-outlined text-xs';
            icon.textContent = 'verified_user';
            const label = document.createElement('span');
            label.textContent = state.label;
            badge.appendChild(icon);
            badge.appendChild(label);
        } else {
            badge.className =
                'retraction-unchecked-badge px-2 py-0.5 rounded text-xs font-mono inline-flex items-center gap-1';
            badge.title = 'Retraction status could not be verified (missing DOI or service unavailable)';
            const label = document.createElement('span');
            label.textContent = state.label;
            badge.appendChild(label);
        }

        slot.appendChild(badge);
    }

    if (contentContainer) {
        const existingBanner = contentContainer.querySelector('.retraction-banner');
        if (state.status === 'retracted') {
            if (!existingBanner) {
                const banner = document.createElement('div');
                banner.className =
                    'retraction-banner text-xs font-mono flex flex-wrap items-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-rose-500/30';

                const icon = document.createElement('span');
                icon.className = 'material-symbols-outlined text-sm text-rose-500';
                icon.textContent = 'gpp_maybe';
                banner.appendChild(icon);

                const msg = document.createElement('span');
                const strong = document.createElement('strong');
                strong.textContent = 'CRITICAL WARNING:';
                msg.appendChild(strong);
                msg.appendChild(
                    document.createTextNode(
                        ` Retracted in Crossmark metadata${state.updatedDate ? ` (${state.updatedDate})` : ''}.`,
                    ),
                );
                if (state.noticeDoi) {
                    const link = document.createElement('a');
                    link.href = `https://doi.org/${encodeURIComponent(state.noticeDoi)}`;
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    link.className = 'underline text-rose-600 dark:text-rose-300 ml-1 text-xs';
                    link.textContent = 'View Notice';
                    msg.appendChild(link);
                }
                banner.appendChild(msg);
                contentContainer.insertBefore(banner, contentContainer.firstChild);
            }
        } else if (existingBanner) {
            existingBanner.remove();
        }
    }

    return state;
}
