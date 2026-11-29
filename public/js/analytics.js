/**
 * Plausible Privacy Analytics & Custom Event Tracking
 * Issue #14: Cookieless, privacy-respecting event tracking with ad-blocker safety.
 */

export function trackEvent(eventName, props = {}) {
    if (!eventName || typeof eventName !== 'string') return false;
    try {
        if (typeof window !== 'undefined' && typeof window.plausible === 'function') {
            window.plausible(eventName, { props });
            return true;
        }
    } catch {
        // Fail gracefully if blocked by ad-blockers or CSP
    }
    return false;
}

export function trackSearchPerformed(queryLength) {
    return trackEvent('SearchPerformed', { queryLength: Number(queryLength) || 0 });
}

export function trackConsensusGenerated() {
    return trackEvent('ConsensusGenerated');
}

export function trackComparisonGenerated() {
    return trackEvent('ComparisonGenerated');
}

export function trackPdfUploaded() {
    return trackEvent('PdfUploaded');
}

export function trackExportTriggered(format) {
    return trackEvent('ExportTriggered', { format: String(format || 'unknown') });
}
