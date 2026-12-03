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
        const clamped = Math.max(1, Math.min(pageNum, this.pdfDoc.numPages || 1));
        this.currentPage = clamped;

        const page = await this.pdfDoc.getPage(clamped);
        const viewport = page.getViewport({ scale: this.scale });
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;

        this.canvas.width = Math.floor(viewport.width * dpr);
        this.canvas.height = Math.floor(viewport.height * dpr);
        this.canvas.style.width = `${Math.floor(viewport.width)}px`;
        this.canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = this.canvas.getContext('2d');
        if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            await page.render({ canvasContext: ctx, viewport }).promise;
        }

        const textContent = await page.getTextContent();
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
