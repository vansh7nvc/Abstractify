import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    trackEvent,
    trackSearchPerformed,
    trackConsensusGenerated,
    trackComparisonGenerated,
    trackPdfUploaded,
    trackExportTriggered,
} from '../js/analytics.js';

describe('Plausible Privacy Analytics (Issue #14)', () => {
    afterEach(() => {
        delete window.plausible;
        vi.restoreAllMocks();
    });

    it('dispatches custom events when window.plausible is available', () => {
        const spy = vi.fn();
        window.plausible = spy;

        expect(trackSearchPerformed(18)).toBe(true);
        expect(spy).toHaveBeenCalledWith('SearchPerformed', { props: { queryLength: 18 } });

        expect(trackConsensusGenerated()).toBe(true);
        expect(spy).toHaveBeenCalledWith('ConsensusGenerated', { props: {} });

        expect(trackComparisonGenerated()).toBe(true);
        expect(spy).toHaveBeenCalledWith('ComparisonGenerated', { props: {} });

        expect(trackPdfUploaded()).toBe(true);
        expect(spy).toHaveBeenCalledWith('PdfUploaded', { props: {} });

        expect(trackExportTriggered('bibtex')).toBe(true);
        expect(spy).toHaveBeenCalledWith('ExportTriggered', { props: { format: 'bibtex' } });
    });

    it('fails gracefully when blocked by ad-blockers or when plausible throws', () => {
        delete window.plausible;
        expect(trackEvent('SearchPerformed')).toBe(false);
        expect(trackEvent('')).toBe(false);

        window.plausible = () => {
            throw new Error('Blocked by extension');
        };
        expect(trackSearchPerformed(5)).toBe(false);
    });
});
