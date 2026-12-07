import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    computePopoverPosition,
    detectCitationsInText,
    PDFVisualCopilot,
} from '../js/pdf-copilot.js';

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

    it('PDFVisualCopilot loads PDF, renders pages, and handles navigation & zoom', async () => {
        document.body.innerHTML = `
            <canvas id="c"></canvas>
            <div id="tl"></div>
            <span id="pi"></span>
        `;
        const canvas = document.getElementById('c');
        canvas.getContext = vi.fn(() => ({ setTransform: vi.fn() }));
        const textLayer = document.getElementById('tl');
        const pageIndicator = document.getElementById('pi');

        const pageMock = {
            getViewport: vi.fn(({ scale }) => ({ width: 400 * scale, height: 600 * scale })),
            render: vi.fn(() => ({ promise: Promise.resolve() })),
            getTextContent: vi.fn(async () => ({
                items: [{ str: 'Hello PDF', height: 12 }, { str: '   ' }],
            })),
        };
        const pdfjsLib = {
            getDocument: vi.fn(() => ({
                promise: Promise.resolve({
                    numPages: 2,
                    getPage: vi.fn(async () => pageMock),
                }),
            })),
        };

        const copilot = new PDFVisualCopilot({ canvas, textLayer, pageIndicator });
        expect(await copilot.loadFromFile(null, pdfjsLib)).toBe(false);

        const fakeFile = { arrayBuffer: async () => new ArrayBuffer(8) };
        expect(await copilot.loadFromFile(fakeFile, pdfjsLib)).toBe(true);
        expect(pageIndicator.textContent).toBe('Page 1 / 2');
        expect(copilot.currentPageText).toContain('Hello PDF');

        await copilot.nextPage();
        expect(pageIndicator.textContent).toBe('Page 2 / 2');
        await copilot.prevPage();
        expect(pageIndicator.textContent).toBe('Page 1 / 2');
        await copilot.zoomIn();
        expect(copilot.scale).toBe(1.45);
        await copilot.zoomOut();
        expect(copilot.scale).toBe(1.25);
    });

    const originalResizeObserver = globalThis.ResizeObserver;

    afterEach(() => {
        globalThis.ResizeObserver = originalResizeObserver;
        vi.useRealTimers();
    });

    it('cancels in-flight renderTask and ignores RenderingCancelledException', async () => {
        document.body.innerHTML = '<canvas id="c"></canvas><div id="tl"></div><span id="pi"></span>';
        const canvas = document.getElementById('c');
        canvas.getContext = vi.fn(() => ({ setTransform: vi.fn() }));
        const copilot = new PDFVisualCopilot({
            canvas,
            textLayer: document.getElementById('tl'),
            pageIndicator: document.getElementById('pi'),
        });

        let rejectFirst = null;
        const cancelFirst = vi.fn(() => {
            const err = new Error('Cancelled');
            err.name = 'RenderingCancelledException';
            rejectFirst(err);
        });

        let renderCall = 0;
        const pageMock = {
            getViewport: vi.fn(({ scale }) => ({ width: 300 * scale, height: 500 * scale })),
            render: vi.fn(() => {
                renderCall++;
                if (renderCall === 1) {
                    return {
                        cancel: cancelFirst,
                        promise: new Promise((_, rej) => {
                            rejectFirst = rej;
                        }),
                    };
                }
                return { cancel: vi.fn(), promise: Promise.resolve() };
            }),
            getTextContent: vi.fn(async () => ({ items: [{ str: 'Page 2', height: 12 }] })),
        };

        copilot.pdfDoc = { numPages: 3, getPage: vi.fn(async () => pageMock) };

        const firstPromise = copilot.renderPage(1);
        await Promise.resolve();
        const secondPromise = copilot.renderPage(2);

        await expect(Promise.all([firstPromise, secondPromise])).resolves.toBeDefined();
        expect(cancelFirst).toHaveBeenCalledTimes(1);
        expect(copilot.currentPage).toBe(2);
    });

    it('attachResizeObserver debounces viewport resizes and detaches cleanly', async () => {
        vi.useFakeTimers();
        let observerCallback = null;
        const observeSpy = vi.fn();
        const disconnectSpy = vi.fn();

        globalThis.ResizeObserver = class MockResizeObserver {
            constructor(cb) {
                observerCallback = cb;
            }
            observe = observeSpy;
            disconnect = disconnectSpy;
        };

        document.body.innerHTML = '<div id="vp"><canvas id="c"></canvas></div>';
        const vp = document.getElementById('vp');
        const canvas = document.getElementById('c');
        canvas.getContext = vi.fn(() => ({ setTransform: vi.fn() }));

        const copilot = new PDFVisualCopilot({ canvas });
        copilot.pdfDoc = {
            numPages: 1,
            getPage: vi.fn(async () => ({
                getViewport: vi.fn(() => ({ width: 300, height: 400 })),
                render: vi.fn(() => ({ promise: Promise.resolve() })),
                getTextContent: vi.fn(async () => ({ items: [] })),
            })),
        };

        const renderSpy = vi.spyOn(copilot, 'handleResize');
        const cleanup = copilot.attachResizeObserver(vp, 120);
        expect(observeSpy).toHaveBeenCalledWith(vp);

        // Rapid consecutive resizes debounce to a single render
        observerCallback([{ contentRect: { width: 400 } }]);
        observerCallback([{ contentRect: { width: 480 } }]);
        expect(renderSpy).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(130);
        expect(renderSpy).toHaveBeenCalledTimes(1);

        cleanup();
        expect(disconnectSpy).toHaveBeenCalledTimes(1);
    });
});
