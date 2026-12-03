import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('pdf-parse', () => ({
    default: vi.fn(async (buf: Buffer) => ({
        text: `Document content from ${buf.toString('utf8')} with sufficient length to form a chunk above fifty characters for testing.`,
    })),
}));

import pdfUploadHandler from '../pdf-upload.js';
import pdfChatHandler from '../pdf-chat.js';

describe('Multi-Paper Cross-Chat RAG (Issue #20)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        delete process.env.GEMINI_API_KEY;
    });

    it('pdf-upload parses multiple PDFs concurrently and tags chunks with docId, filename, and pageNumber', async () => {
        const formData = new FormData();
        formData.append(
            'pdfs',
            new File([Buffer.from('Vaswani Transformer Attention')], 'Vaswani2017.pdf', {
                type: 'application/pdf',
            }),
        );
        formData.append(
            'pdfs',
            new File([Buffer.from('Devlin BERT Bidirectional Encoder')], 'Devlin2018.pdf', {
                type: 'application/pdf',
            }),
        );

        const req = {
            method: 'POST',
            headers: new Headers({ 'content-type': 'multipart/form-data; boundary=test' }),
            formData: async () => formData,
        } as unknown as Request;

        const res = await pdfUploadHandler(req, {} as any);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.documents).toHaveLength(2);
        expect(body.documents[0].filename).toBe('Vaswani2017.pdf');
        expect(body.documents[0].chunks[0]).toMatchObject({
            filename: 'Vaswani2017.pdf',
            pageNumber: 1,
        });
        expect(body.documents[1].filename).toBe('Devlin2018.pdf');
    });

    it('pdf-chat retrieves across multiple tagged documents with source attribution', async () => {
        const fetchSpy = vi
            .spyOn(globalThis, 'fetch')
            // Step 1: agent calls retrieve_context
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    candidates: [
                        {
                            content: {
                                parts: [
                                    {
                                        text: JSON.stringify({
                                            tool: 'retrieve_context',
                                            tool_query: 'attention vs encoder',
                                        }),
                                    },
                                ],
                            },
                        },
                    ],
                }),
            } as any)
            // Embeddings for query + 2 chunks
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({ embedding: { values: [1, 0] } }),
            } as any)
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({ embedding: { values: [0.9, 0.1] } }),
            } as any)
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({ embedding: { values: [0.8, 0.2] } }),
            } as any)
            // Step 2: final reply
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    candidates: [
                        {
                            content: {
                                parts: [
                                    {
                                        text: JSON.stringify({
                                            tool: 'none',
                                            reply: 'Vaswani2017 introduces multi-head attention while Devlin2018 uses bidirectional encoders.',
                                        }),
                                    },
                                ],
                            },
                        },
                    ],
                }),
            } as any);

        const req = new Request('http://localhost/api/pdf-chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-gemini-key': 'test-key' },
            body: JSON.stringify({
                message: 'Compare Vaswani and Devlin',
                documents: [
                    {
                        docId: 'doc_1',
                        filename: 'Vaswani2017.pdf',
                        chunks: [{ text: 'Multi-head attention mechanism', pageNumber: 4 }],
                    },
                    {
                        docId: 'doc_2',
                        filename: 'Devlin2018.pdf',
                        chunks: [{ text: 'Bidirectional Transformer encoders', pageNumber: 2 }],
                    },
                ],
            }),
        });

        const res = await pdfChatHandler(req, {} as any);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.reply).toContain('Vaswani2017');
        expect(fetchSpy).toHaveBeenCalled();
    });
});
