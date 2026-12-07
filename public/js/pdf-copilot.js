/**
 * In-Document PDF Visual Copilot & Coordinate-Mapped Explainer
 * Issue #39: Renders PDF pages via PDF.js canvas + selectable textLayer,
 * positions a floating action popover with edge-collision detection, and
 * detects in-text citations.
 */

export function computePopoverPosition(
    selectionRect,
    popoverSize = { width: 300, height: 44 },
    viewport = { width: 1280, height: 800 },
    margin = 10,
) {
    const centerX = selectionRect.left + selectionRect.width / 2;
    let left = centerX - popoverSize.width / 2;
    left = Math.max(margin, Math.min(left, viewport.width - popoverSize.width - margin));

    // Prefer 10px above selection; flip below if clipped at top
    let top = selectionRect.top - popoverSize.height - margin;
    if (top < margin) {
        top = Math.min(
            selectionRect.bottom + margin,
            viewport.height - popoverSize.height - margin,
        );
    }

    return {
        top: Math.round(top),
        left: Math.round(left),
    };
}

export function detectCitationsInText(text) {
    if (!text || typeof text !== 'string') return [];
    const matches = [];
    const bracketRegex = /\[(\d+(?:\s*[-,]\s*\d+)*)\]/g;
    const authorYearRegex = /\(([A-Z][A-Za-z-]+(?:\s+et\s+al\.)?,\s*\d{4}[a-z]?)\)/g;

    let m;
    while ((m = bracketRegex.exec(text)) !== null) {
        matches.push({ type: 'numeric', raw: m[0], label: m[1] });
    }
    while ((m = authorYearRegex.exec(text)) !== null) {
        matches.push({ type: 'author-year', raw: m[0], label: m[1] });
    }
    return matches;
}

export class PDFVisualCopilot {
    constructor(options = {}) {
        this.canvas = options.canvas || null;
        this.textLayer = options.textLayer || null;
        this.pageIndicator = options.pageIndicator || null;
        this.pdfDoc = null;
        this.currentPage = 1;
        this.scale = 1.25;
        this.currentPageText = '';
        this.renderTask = null;
        this._renderSeq = 0;
        this._resizeObserver = null;
        this._resizeTimer = null;
        this._lastViewportWidth = 0;
    }

    async loadFromFile(file, pdfjsLib = null) {
        const lib = pdfjsLib || (typeof window !== 'undefined' ? window.pdfjsLib : null);
        if (!file || !lib) return false;
        const buffer =
            typeof file.arrayBuffer === 'function'
                ? await file.arrayBuffer()
                : await new Response(file).arrayBuffer();
        this.pdfDoc = await lib.getDocument({ data: new Uint8Array(buffer) }).promise;
        this.currentPage = 1;
        await this.renderPage(this.currentPage);
        return true;
    }

    async renderPage(pageNum) {
        if (!this.pdfDoc || !this.canvas) return;
        const seq = ++this._renderSeq;

        if (this.renderTask && typeof this.renderTask.cancel === 'function') {
            try {
                this.renderTask.cancel();
            } catch {
                // Ignore cancellation errors on completed tasks
            }
            this.renderTask = null;
        }

        const clamped = Math.max(1, Math.min(pageNum, this.pdfDoc.numPages || 1));
        this.currentPage = clamped;

        const page = await this.pdfDoc.getPage(clamped);
        if (seq !== this._renderSeq) return;

        const viewport = page.getViewport({ scale: this.scale });
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;

        this.canvas.width = Math.floor(viewport.width * dpr);
        this.canvas.height = Math.floor(viewport.height * dpr);
        this.canvas.style.width = `${Math.floor(viewport.width)}px`;
        this.canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = this.canvas.getContext('2d');
        if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const task = page.render({ canvasContext: ctx, viewport });
            this.renderTask = task;
            try {
                await task.promise;
            } catch (err) {
                if (err?.name === 'RenderingCancelledException') {
                    return;
                }
                throw err;
            } finally {
                if (this.renderTask === task) {
                    this.renderTask = null;
                }
            }
        }

        if (seq !== this._renderSeq) return;

        const textContent = await page.getTextContent();
        if (seq !== this._renderSeq) return;

        this.currentPageText = (textContent?.items || []).map((i) => i.str || '').join(' ');

        if (this.textLayer) {
            this.textLayer.innerHTML = '';
            this.textLayer.style.width = `${Math.floor(viewport.width)}px`;
            this.textLayer.style.height = `${Math.floor(viewport.height)}px`;
            (textContent?.items || []).forEach((item) => {
                if (!item.str || !item.str.trim()) return;
                const span = document.createElement('span');
                span.textContent = item.str + ' ';
                span.style.fontSize = `${Math.max(10, Math.round((item.height || 12) * this.scale))}px`;
                this.textLayer.appendChild(span);
            });
        }

        if (this.pageIndicator) {
            this.pageIndicator.textContent = `Page ${this.currentPage} / ${this.pdfDoc.numPages}`;
        }
    }

    async handleResize() {
        if (!this.pdfDoc || !this.canvas) return false;
        await this.renderPage(this.currentPage);
        return true;
    }

    detachResizeObserver() {
        if (this._resizeTimer) {
            clearTimeout(this._resizeTimer);
            this._resizeTimer = null;
        }
        if (this._resizeObserver) {
            this._resizeObserver.disconnect();
            this._resizeObserver = null;
        }
    }

    attachResizeObserver(viewportEl, debounceMs = 150) {
        this.detachResizeObserver();
        if (!viewportEl || typeof ResizeObserver === 'undefined') {
            return () => {};
        }

        const observer = new ResizeObserver((entries) => {
            const entry = entries && entries[0];
            const rect = entry?.contentRect || viewportEl.getBoundingClientRect?.() || { width: 0 };
            const width = Math.round(rect.width || 0);
            if (width <= 0) return;

            const prevWidth = this._lastViewportWidth;
            if (Math.abs(width - prevWidth) < 2) return;
            this._lastViewportWidth = width;

            if (!this.pdfDoc) return;

            if (this._resizeTimer) clearTimeout(this._resizeTimer);
            if (debounceMs <= 0) {
                this.handleResize();
            } else {
                this._resizeTimer = setTimeout(() => {
                    this._resizeTimer = null;
                    this.handleResize();
                }, debounceMs);
            }
        });

        observer.observe(viewportEl);
        this._resizeObserver = observer;

        return () => this.detachResizeObserver();
    }

    async nextPage() {
        if (!this.pdfDoc || this.currentPage >= this.pdfDoc.numPages) return;
        await this.renderPage(this.currentPage + 1);
    }

    async prevPage() {
        if (!this.pdfDoc || this.currentPage <= 1) return;
        await this.renderPage(this.currentPage - 1);
    }

    async zoomIn() {
        this.scale = Math.min(2.5, Math.round((this.scale + 0.2) * 100) / 100);
        await this.renderPage(this.currentPage);
    }

    async zoomOut() {
        this.scale = Math.max(0.6, Math.round((this.scale - 0.2) * 100) / 100);
        await this.renderPage(this.currentPage);
    }
}
