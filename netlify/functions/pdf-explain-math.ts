import { createHash } from 'node:crypto';
import { Context } from '@netlify/functions';
import { getApiKey, callGemini, checkPasscode } from './_utils.js';
import { cacheGet, cacheSet } from './shared/redis.js';

export type CopilotActionType =
    'explain_math' | 'de_jargonize' | 'summarize_table' | 'resolve_citation';

interface ExplainMathRequest {
    equation?: string;
    selectedText?: string;
    context?: string;
    surroundingContext?: string;
    pageNumber?: number;
    boundingBox?: { top: number; left: number; width: number; height: number };
    actionType?: CopilotActionType;
}

export default async (req: Request, context: Context) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*' } });
    }

    const unauthorized = checkPasscode(req.headers);
    if (unauthorized) return unauthorized;

    try {
        const body = (await req.json()) as ExplainMathRequest;
        const targetText = (body.equation || body.selectedText || '').trim();
        const mathContext = (body.context || body.surroundingContext || '').trim();
        const actionType: CopilotActionType = body.actionType || 'explain_math';

        if (!targetText) {
            return new Response(
                JSON.stringify({ message: 'Equation or selectedText parameter is required' }),
                {
                    status: 400,
                    headers: { 'Content-Type': 'application/json' },
                },
            );
        }

        const cacheKey = `pdf:copilot:${createHash('sha256')
            .update(`${actionType}:${targetText}:${mathContext.slice(0, 200)}`)
            .digest('hex')
            .slice(0, 20)}`;

        try {
            const cached = await cacheGet<{ breakdown: string; analogy: string }>(cacheKey);
            if (cached) {
                return new Response(JSON.stringify({ ...cached, cached: true }), {
                    headers: {
                        'Content-Type': 'application/json',
                        'Access-Control-Allow-Origin': '*',
                    },
                });
            }
        } catch {
            // Continue without cache
        }

        const geminiKey = getApiKey(req.headers, 'gemini');
        if (!geminiKey) {
            const fallbackByAction: Record<
                CopilotActionType,
                { breakdown: string; analogy: string }
            > = {
                explain_math: {
                    breakdown:
                        '1. W: Synaptic weight matrix.\n2. i, j: Presynaptic and postsynaptic neuron indices.\n3. Requires Gemini API Key in Settings to extract dynamic parameter details.',
                    analogy:
                        'Think of synaptic weights as the thickness of a bridge between two islands (neurons). A thicker bridge allows more cars (signals) to pass through quickly.',
                },
                de_jargonize: {
                    breakdown: `Plain-English Summary: "${targetText.slice(0, 180)}" describes a core domain mechanism in simpler terms. Configure a Gemini API key for full contextual translation.`,
                    analogy:
                        'Like translating technical blueprints into everyday assembly instructions.',
                },
                summarize_table: {
                    breakdown: `Table Highlights (Page ${body.pageNumber || 1}): Key metrics and statistical comparisons extracted from "${targetText.slice(0, 140)}".`,
                    analogy:
                        'Think of the table as a scoreboard comparing each method side by side.',
                },
                resolve_citation: {
                    breakdown: `Citation Reference Detected: ${targetText}. Configure a Gemini API key or check the paper bibliography for full DOI resolution.`,
                    analogy: 'A signpost pointing to the foundational study supporting this claim.',
                },
            };
            return new Response(JSON.stringify(fallbackByAction[actionType]), {
                headers: {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                },
            });
        }

        const instructionByAction: Record<CopilotActionType, string> = {
            explain_math:
                'De-jargonize this mathematical equation/formula. Explain each variable and provide a simple physical analogy.',
            de_jargonize:
                'Translate this dense academic excerpt into clear, plain English for an interdisciplinary reader, preserving scientific accuracy.',
            summarize_table:
                'Summarize the rows, columns, key metrics, and statistical significance (e.g., p-values, confidence intervals) in this table excerpt.',
            resolve_citation:
                'Identify the cited work(s) referenced in this excerpt using the surrounding context and explain why it is cited here.',
        };

        const prompt = `You are an academic PDF Visual Copilot. ${instructionByAction[actionType]}

Selected Content (Page ${body.pageNumber || 1}):
${targetText}

Surrounding Context:
${mathContext}

Provide your response in JSON format without markdown backticks:
{
  "breakdown": "Clear structured explanation or bulleted breakdown.",
  "analogy": "A concise takeaway or real-world analogy."
}
`;

        const responseText = await callGemini(prompt, 'application/json', geminiKey);

        // Clean JSON formatting if Gemini adds markdown codeblocks
        const cleanedText = responseText
            .replace(/```json/g, '')
            .replace(/```/g, '')
            .trim();
        const result = JSON.parse(cleanedText) as { breakdown: string; analogy: string };

        Promise.resolve(cacheSet(cacheKey, result, 86400 * 7)).catch(() => {});

        return new Response(JSON.stringify(result), {
            headers: {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
            },
        });
    } catch (error: any) {
        console.error('Explain Math API error:', error);
        return new Response(JSON.stringify({ message: error.message }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    }
};

export const config = {
    path: '/api/pdf-explain-math',
};
