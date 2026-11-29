/**
 * Open Access Finder (Unpaywall Client Integration)
 * Issue #01: Checks OA status for papers with DOIs (via /api/oa-resolver with
 * sessionStorage caching and staggered rate-limiting) and renders a green
 * Open Access badge + Read Full Text PDF button with license tooltip.
 */

const OA_CACHE_PREFIX = 'oa_status_';

export function formatLicenseTooltip(license, oaStatus) {
    const parts = [];
    if (oaStatus && oaStatus !== 'closed' && oaStatus !== 'unknown') {
        parts.push(`Status: ${oaStatus.toUpperCase()}`);
    }
    if (license) {
        parts.push(`License: ${String(license).toUpperCase()}`);
    }
    return parts.length > 0 ? parts.join(' • ') : 'Open Access Full Text Available';
}

export function isValidHttpUrl(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}

export async function fetchOpenAccessStatus(doi, fetchFn = fetch) {
    if (!doi || typeof doi !== 'string' || !doi.trim()) return null;
    const cleanDoi = doi.trim();
    const cacheKey = OA_CACHE_PREFIX + cleanDoi.toLowerCase();

    try {
        const cached = sessionStorage.getItem(cacheKey);
        if (cached) return JSON.parse(cached);
    } catch {
        // Ignore sessionStorage access errors
    }

    try {
        const res = await fetchFn(`/api/oa-resolver?doi=${encodeURIComponent(cleanDoi)}`);
        if (res.ok) {
            const data = await res.json();
            const normalized = {
                isOpenAccess: Boolean(data?.isOpenAccess),
                oaStatus: data?.oaStatus || 'unknown',
                pdfUrl: isValidHttpUrl(data?.pdfUrl) ? data.pdfUrl : null,
                license: data?.license || null,
            };
            try {
                sessionStorage.setItem(cacheKey, JSON.stringify(normalized));
            } catch {
                // Ignore quota errors
            }
            return normalized;
        }
    } catch {
        // Fall through to direct Unpaywall fallback
    }

    try {
        const unpaywallUrl = `https://api.unpaywall.org/v2/${encodeURIComponent(cleanDoi)}?email=unpaywall-support@abstractify.app`;
        const res = await fetchFn(unpaywallUrl);
        if (!res.ok) return null;
        const raw = await res.json();
        const pdfUrl =
            raw?.best_oa_location?.url_for_pdf ||
            raw?.oa_locations?.find((l) => l?.url_for_pdf)?.url_for_pdf ||
            null;
        const normalized = {
            isOpenAccess: Boolean(raw?.is_oa),
            oaStatus: raw?.oa_status || 'closed',
            pdfUrl: isValidHttpUrl(pdfUrl) ? pdfUrl : null,
            license: raw?.best_oa_location?.license || null,
        };
        try {
            sessionStorage.setItem(cacheKey, JSON.stringify(normalized));
        } catch {
            // Ignore quota errors
        }
        return normalized;
    } catch {
        return null;
    }
}

export function applyOpenAccessToCard(paper, card, oaData) {
    if (!card || !oaData || !oaData.isOpenAccess) return;

    const metaContainer = card.querySelector('.paper-meta-pills');
    const actionsContainer = card.querySelector('.paper-card-actions');
    const tooltip = formatLicenseTooltip(oaData.license, oaData.oaStatus);

    if (metaContainer && !metaContainer.querySelector('.oa-badge')) {
        const dot = document.createElement('span');
        dot.className = 'text-secondary-muted';
        dot.textContent = '•';

        const badge = document.createElement('span');
        badge.className = 'oa-badge';
        badge.title = tooltip;
        badge.innerHTML =
            '<span class="material-symbols-outlined text-[12px]">lock_open</span><span>Open Access</span>';

        metaContainer.appendChild(dot);
        metaContainer.appendChild(badge);
    }

    if (oaData.pdfUrl) {
        paper.downloadUrl = oaData.pdfUrl;
        if (actionsContainer && !actionsContainer.querySelector('.oa-pdf-badge')) {
            const link = document.createElement('a');
            link.href = oaData.pdfUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.title = tooltip;
            link.className =
                'oa-pdf-badge px-2 py-0.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded text-[11px] flex items-center gap-1 transition-colors';
            link.innerHTML =
                '<span class="material-symbols-outlined text-xs">picture_as_pdf</span><span>Read Free PDF</span>';
            actionsContainer.insertBefore(link, actionsContainer.firstChild);
        }
    }
}

export async function verifyPaperOpenAccess(paper, card, staggerMs = 0, fetchFn = fetch) {
    if (!paper || !paper.doi || !card) return null;
    if (staggerMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, staggerMs));
    }
    const oaData = await fetchOpenAccessStatus(paper.doi, fetchFn);
    if (oaData) {
        applyOpenAccessToCard(paper, card, oaData);
    }
    return oaData;
}
