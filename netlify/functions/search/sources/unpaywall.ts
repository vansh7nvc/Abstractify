/**
 * Unpaywall Real-Time Open Access PDF Link Resolver
 * Issue #31: Queries api.unpaywall.org/v2/{doi} to resolve legal open-access
 * PDF links, OA status (gold/green/bronze/hybrid/closed), license, and version.
 */

import { Paper } from '../../_utils.js';
import { cacheGet, cacheSet } from '../../shared/redis.js';
import { normalizeDoi } from './crossref.js';

export type OaStatus = 'gold' | 'green' | 'bronze' | 'hybrid' | 'closed' | 'unknown';

export interface UnpaywallLocation {
    url?: string | null;
    url_for_pdf?: string | null;
    url_for_landing_page?: string | null;
    license?: string | null;
    version?: string | null;
    host_type?: string | null;
}

export interface UnpaywallApiResponse {
    doi?: string;
    is_oa?: boolean;
    oa_status?: string;
    best_oa_location?: UnpaywallLocation | null;
    oa_locations?: UnpaywallLocation[];
}

export interface UnpaywallResult {
    doi: string;
    isOpenAccess: boolean;
    oaStatus: OaStatus;
    pdfUrl?: string;
    landingUrl?: string;
    license?: string;
    version?: string;
}

export interface UnpaywallOptions {
    email?: string;
    timeoutMs?: number;
    useCache?: boolean;
}

export const UNPAYWALL_CACHE_TTL_SECONDS = 14 * 24 * 60 * 60; // 14 days

/**
 * Parses a raw Unpaywall v2 JSON response into normalized UnpaywallResult.
 */
export function parseUnpaywallResponse(
    rawDoi: string,
    data: UnpaywallApiResponse,
): UnpaywallResult {
    const doi = normalizeDoi(data?.doi || rawDoi);
    const isOpenAccess = Boolean(data?.is_oa);
    const rawStatus = (data?.oa_status || 'closed').toLowerCase();
    const validStatuses: OaStatus[] = ['gold', 'green', 'bronze', 'hybrid', 'closed'];
    const oaStatus: OaStatus = validStatuses.includes(rawStatus as OaStatus)
        ? (rawStatus as OaStatus)
        : 'unknown';

    const best = data?.best_oa_location;
    let pdfUrl = best?.url_for_pdf || undefined;
    let license = best?.license || undefined;
    let version = best?.version || undefined;
    const landingUrl = best?.url_for_landing_page || best?.url || undefined;

    // Fallback to any oa_location with a direct PDF URL if best_oa_location lacked one
    if (!pdfUrl && Array.isArray(data?.oa_locations)) {
        const withPdf = data.oa_locations.find((loc) => Boolean(loc?.url_for_pdf));
        if (withPdf?.url_for_pdf) {
            pdfUrl = withPdf.url_for_pdf;
            license = license || withPdf.license || undefined;
            version = version || withPdf.version || undefined;
        }
    }

    return {
        doi,
        isOpenAccess,
        oaStatus,
        pdfUrl,
        landingUrl,
        license,
        version,
    };
}

/**
 * Resolves a single DOI against Unpaywall v2 API with optional 14-day Redis caching.
 */
export async function resolveUnpaywallDoi(
    rawDoi: string,
    options: UnpaywallOptions = {},
): Promise<UnpaywallResult | null> {
    const cleanDoi = normalizeDoi(rawDoi);
    if (!cleanDoi) return null;

    const useCache = options.useCache !== false;
    const cacheKey = `oa:doi:${cleanDoi.toLowerCase()}`;

    if (useCache) {
        try {
            const cached = await cacheGet<UnpaywallResult>(cacheKey);
            if (cached) return cached;
        } catch (err) {
            console.warn('[Unpaywall] Redis cache read failed:', err);
        }
    }

    const email = (
        options.email ||
        process.env.UNPAYWALL_EMAIL ||
        'oa@abstractify.app'
    ).trim();
    const timeoutMs = options.timeoutMs ?? 6000;
    const url = `https://api.unpaywall.org/v2/${encodeURIComponent(cleanDoi)}?email=${encodeURIComponent(email)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            headers: {
                Accept: 'application/json',
                'User-Agent': `AbstractiFy/2.0 (mailto:${email})`,
            },
            signal: controller.signal,
        });

        if (!response.ok) {
            if (response.status !== 404) {
                console.warn(`[Unpaywall] HTTP ${response.status} for DOI "${cleanDoi}"`);
            }
            return null;
        }

        const data = (await response.json()) as UnpaywallApiResponse;
        const result = parseUnpaywallResponse(cleanDoi, data);

        if (useCache) {
            cacheSet(cacheKey, result, UNPAYWALL_CACHE_TTL_SECONDS).catch((err) =>
                console.warn('[Unpaywall] Redis cache write failed:', err),
            );
        }

        return result;
    } catch (error: any) {
        if (error?.name === 'AbortError') {
            console.warn(`[Unpaywall] Request timed out for DOI "${cleanDoi}"`);
        } else {
            console.warn('[Unpaywall] Lookup failed:', error);
        }
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Enriches Paper[] missing a downloadUrl by resolving DOIs via Unpaywall in parallel.
 */
export async function enrichPapersWithUnpaywall(
    papers: Paper[],
    options: UnpaywallOptions = {},
    maxLookups = 10,
): Promise<Paper[]> {
    const candidates = papers.filter((p) => !p.downloadUrl && p.doi).slice(0, maxLookups);
    if (candidates.length === 0) return papers;

    await Promise.all(
        candidates.map(async (paper) => {
            const oa = await resolveUnpaywallDoi(paper.doi!, options);
            if (oa?.isOpenAccess && oa.pdfUrl) {
                paper.downloadUrl = oa.pdfUrl;
            }
        }),
    );

    return papers;
}
