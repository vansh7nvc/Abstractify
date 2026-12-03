import { describe, it, expect } from 'vitest';
import { computePopoverPosition, detectCitationsInText } from '../js/pdf-copilot.js';

describe('In-Document PDF Visual Copilot (Issue #39)', () => {
    it('computePopoverPosition places popover 10px above selection and handles edge collisions', () => {
        const normal = computePopoverPosition(
            { top: 300, bottom: 320, left: 400, width: 120 },
            { width: 280, height: 44 },
            { width: 1280, height: 800 },
        );
        expect(normal).toEqual({ top: 246, left: 320 });

        // Top edge collision flips below selection; left edge clamps to margin=10
        const clippedTopLeft = computePopoverPosition(
            { top: 20, bottom: 40, left: 5, width: 40 },
            { width: 280, height: 44 },
            { width: 1280, height: 800 },
        );
        expect(clippedTopLeft).toEqual({ top: 50, left: 10 });
    });

    it('detectCitationsInText detects numeric and author-year citations', () => {
        const text = 'As shown in prior work [14] and (Vaswani et al., 2017), attention scales.';
        const citations = detectCitationsInText(text);
        expect(citations).toEqual([
            { type: 'numeric', raw: '[14]', label: '14' },
            { type: 'author-year', raw: '(Vaswani et al., 2017)', label: 'Vaswani et al., 2017' },
        ]);
        expect(detectCitationsInText('')).toEqual([]);
    });
});
