import { createHash } from 'node:crypto';
import { Context } from '@netlify/functions';
import pdf from 'pdf-parse';
import { checkPasscode } from './_utils.js';
import { cacheSet } from './shared/redis.js';
import { isR2Configured, uploadArtifact, getDownloadUrl } from './shared/storage.js';

interface FormulaItem {
    equation: string;
    context: string;
}

export interface TaggedChunk {
    docId: string;
    filename: string;
    paperTitle: string;
    chunkIndex: number;
    pageNumber: number;
    text: string;
}

export interface ParsedDocumentResult {
    docId: string;
    filename: string;
    paperTitle: string;
    chunkCount: number;
    chunks: TaggedChunk[];
    formulas: FormulaItem[];
}

export default async (req: Request, context: Context) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*' } });
    }

    const unauthorized = checkPasscode(req.headers);
    if (unauthorized) return unauthorized;

    try {
        const contentType = req.headers.get('content-type') || '';
        if (!contentType.includes('multipart/form-data')) {
            return new Response(
                JSON.stringify({ message: 'Content type must be multipart/form-data' }),
                {
                    status: 400,
                    headers: { 'Content-Type': 'application/json' },
                },
            );
        }

        const formData = await req.formData();
        const uploadedFiles: File[] = [];
        if (typeof (formData as any).getAll === 'function') {
            for (const entry of [...formData.getAll('pdfs'), ...formData.getAll('pdf')]) {
                if (entry && typeof entry !== 'string') {
                    uploadedFiles.push(entry as File);
                }
            }
        } else {
            const single = formData.get('pdfs') || formData.get('pdf');
            if (single && typeof single !== 'string') {
                uploadedFiles.push(single as File);
            }
        }

        if (uploadedFiles.length === 0) {
            return new Response(JSON.stringify({ message: 'No PDF file uploaded' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const documents: ParsedDocumentResult[] = await Promise.all(
            uploadedFiles.slice(0, 5).map(async (file, fileIdx) => {
                const arrayBuffer =
                    typeof file.arrayBuffer === 'function'
                        ? await file.arrayBuffer()
                        : await new Response(file).arrayBuffer();
                const buffer = Buffer.from(arrayBuffer);
                const pdfData = await pdf(buffer);
                const fullText = pdfData.text || '';
                const filename = file.name || `document_${fileIdx + 1}.pdf`;
                const docId = `doc_${fileIdx + 1}_${Date.now().toString(36)}`;
                const paperTitle = filename
                    .replace(/\.pdf$/i, '')
                    .replace(/[_-]+/g, ' ')
                    .trim();

                const docChunks: TaggedChunk[] = [];
                const chunkSize = 1000;
                const overlap = 200;
                let startIndex = 0;
                let chunkIndex = 0;

                while (startIndex < fullText.length) {
                    const endIndex = Math.min(startIndex + chunkSize, fullText.length);
                    const chunkText = fullText
                        .substring(startIndex, endIndex)
                        .replace(/\s+/g, ' ')
                        .trim();
                    if (chunkText.length > 50) {
                        docChunks.push({
                            docId,
                            filename,
                            paperTitle,
                            chunkIndex: chunkIndex++,
                            pageNumber: Math.max(1, Math.floor(startIndex / 2800) + 1),
                            text: chunkText,
                        });
                    }
                    startIndex += chunkSize - overlap;
                }

                const docFormulas: FormulaItem[] = [];
                const seenFormulas = new Set<string>();
                const displayRegex = /\$\$([^$]+)\$\$/g;
                const inlineRegex = /\$([^$]+)\$/g;
                let match: RegExpExecArray | null;

                while ((match = displayRegex.exec(fullText)) !== null) {
                    const equation = `$$${match[1].trim()}$$`;
                    if (!seenFormulas.has(equation) && equation.length < 150) {
                        seenFormulas.add(equation);
                        const context = fullText
                            .substring(
                                Math.max(0, match.index - 120),
                                Math.min(fullText.length, match.index + match[0].length + 120),
                            )
                            .replace(/\s+/g, ' ')
                            .trim();
                        docFormulas.push({ equation, context });
                    }
                }

                while ((match = inlineRegex.exec(fullText)) !== null) {
                    const equation = `$${match[1].trim()}$`;
                    if (
                        !seenFormulas.has(equation) &&
                        equation.length > 3 &&
                        equation.length < 80
                    ) {
                        seenFormulas.add(equation);
                        const context = fullText
                            .substring(
                                Math.max(0, match.index - 120),
                                Math.min(fullText.length, match.index + match[0].length + 120),
                            )
                            .replace(/\s+/g, ' ')
                            .trim();
                        docFormulas.push({ equation, context });
                    }
                }

                return {
                    docId,
                    filename,
                    paperTitle,
                    chunkCount: docChunks.length,
                    chunks: docChunks.slice(0, 60),
                    formulas: docFormulas.slice(0, 10),
                };
            }),
        );

        const mergedChunks = documents.flatMap((d) => d.chunks.map((c) => c.text));
        const mergedFormulas = documents.flatMap((d) => d.formulas);

        return new Response(
            JSON.stringify({
                message: 'PDF parsed successfully',
                chunkCount: mergedChunks.length,
                chunks: mergedChunks.slice(0, 150),
                formulas: mergedFormulas.slice(0, 15),
                documents,
            }),
            {
                headers: {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                },
            },
        );
    } catch (error: any) {
        console.error('PDF upload/parsing error:', error);
        return new Response(JSON.stringify({ message: error.message }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
};

export const config = {
    path: '/api/pdf-upload',
};
