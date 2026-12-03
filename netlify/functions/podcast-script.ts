import { createHash } from 'node:crypto';
import { Context } from '@netlify/functions';
import { checkPasscode, getApiKey } from './_utils.js';
import { cacheGet, cacheSet } from './shared/redis.js';

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers':
        'Content-Type, Authorization, x-gemini-key, x-groq-key, x-app-passcode',
};

export interface DialogueTurn {
    speaker: 'A' | 'B';
    text: string;
}

export interface PodcastRequest {
    type?: 'paper' | 'consensus';
    paper?: {
        id?: string;
        title?: string;
        authors?: string[];
        year?: number;
        abstract?: string;
        consensusStance?: string;
    };
    query?: string;
    consensus?: {
        consensusScore?: number;
        summaryText?: string;
    };
}

export function capWords(text: string, maxWords = 350): string {
    if (!text || typeof text !== 'string') return '';
    const words = text.trim().split(/\s+/);
    if (words.length <= maxWords) return text.trim();
    return words.slice(0, maxWords).join(' ') + '...';
}

export function validateDialogueTurns(rawTurns: unknown): DialogueTurn[] | null {
    if (!Array.isArray(rawTurns) || rawTurns.length === 0) return null;

    const valid: DialogueTurn[] = [];
    for (const item of rawTurns) {
        if (!item || typeof item !== 'object') continue;
        const speaker =
            (item as any).speaker === 'B' ? 'B' : (item as any).speaker === 'A' ? 'A' : null;
        const text = typeof (item as any).text === 'string' ? (item as any).text.trim() : '';
        if (!speaker || !text) continue;
        valid.push({ speaker, text });
    }

    if (valid.length === 0) return null;

    // Trim trailing turn if it lacks terminal punctuation (incomplete sentence)
    while (valid.length > 0 && !/[.!?]["')\]]*$/.test(valid[valid.length - 1].text)) {
        valid.pop();
    }

    return valid.length >= 2 ? valid : null;
}

export function buildFallbackDialogue(reqBody: PodcastRequest): DialogueTurn[] {
    if (reqBody.type === 'consensus' && reqBody.consensus) {
        const topic = reqBody.query || 'this research question';
        const score = Math.round(reqBody.consensus.consensusScore ?? 50);
        const summary = capWords(reqBody.consensus.summaryText || '', 120);
        return [
            {
                speaker: 'A',
                text: `Welcome back! Today we're breaking down the scientific consensus around ${topic}.`,
            },
            {
                speaker: 'B',
                text: `Looking across the literature, we're seeing roughly ${score}% agreement among the sampled studies.`,
            },
            {
                speaker: 'A',
                text: summary
                    ? `Here's the core takeaway: ${summary}`
                    : `That's a strong signal, though boundary conditions still matter.`,
            },
            {
                speaker: 'B',
                text: `Exactly. Researchers should still check study cohorts and methodology tiers before generalizing.`,
            },
        ];
    }

    const title = reqBody.paper?.title || 'this study';
    const year = reqBody.paper?.year ? ` from ${reqBody.paper.year}` : '';
    const leadAuthor = reqBody.paper?.authors?.[0] || 'the authors';
    const abstractSnippet = capWords(reqBody.paper?.abstract || '', 90);

    return [
        {
            speaker: 'A',
            text: `Hey everyone, today we're diving into "${title}"${year}, led by ${leadAuthor}.`,
        },
        {
            speaker: 'B',
            text: abstractSnippet
                ? `What stood out right away is the core finding: ${abstractSnippet}`
                : `It's an intriguing paper that tackles an important question in the field.`,
        },
        {
            speaker: 'A',
            text: `Right, and in the context of the broader literature, its stance is classified as ${reqBody.paper?.consensusStance || 'neutral'}.`,
        },
        {
            speaker: 'B',
            text: `Definitely worth keeping in your workspace matrix as we compare methodologies.`,
        },
    ];
}

async function generateGeminiDialogue(
    reqBody: PodcastRequest,
    apiKey: string,
    wordCap: number,
): Promise<{ turns: DialogueTurn[] | null; finishReason: string }> {
    const isConsensus = reqBody.type === 'consensus';
    const contextText = isConsensus
        ? `Query: ${reqBody.query || 'Scientific Topic'}. Consensus Score: ${reqBody.consensus?.consensusScore ?? 0}%. Summary: ${capWords(reqBody.consensus?.summaryText || '', wordCap)}`
        : `Title: ${reqBody.paper?.title || 'Untitled'}. Year: ${reqBody.paper?.year || 'N/A'}. Authors: ${(reqBody.paper?.authors || []).slice(0, 3).join(', ')}. Abstract: ${capWords(reqBody.paper?.abstract || '', wordCap)}`;

    const prompt = `Convert the following scientific material into a lively, natural two-host podcast dialogue between Host A and Host B. Use contractions and conversational back-and-forth.
Output compact, single-line JSON without formatting newlines or indentation to minimize token overhead.
Schema: {"turns":[{"speaker":"A","text":"..."},{"speaker":"B","text":"..."}]}
Example: {"turns":[{"speaker":"A","text":"Hey everyone, today we're looking at a fascinating new paper."},{"speaker":"B","text":"Right, and what caught my eye immediately was the sample size."}]}

Material:
${contextText}`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent`;
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
                responseMimeType: 'application/json',
                maxOutputTokens: 1536,
            },
        }),
    });

    if (!response.ok) {
        throw new Error(`Gemini HTTP ${response.status}`);
    }

    const data = (await response.json()) as any;
    const candidate = data?.candidates?.[0];
    const finishReason = candidate?.finishReason || 'STOP';
    const outputTokens = data?.usageMetadata?.candidatesTokenCount ?? 0;
    console.log(
        `[podcast-script] Gemini usage.output_tokens=${outputTokens}, finishReason=${finishReason}`,
    );

    if (finishReason === 'MAX_TOKENS') {
        return { turns: null, finishReason: 'MAX_TOKENS' };
    }

    const rawText = candidate?.content?.parts?.[0]?.text || '';
    try {
        const parsed = JSON.parse(rawText);
        return { turns: validateDialogueTurns(parsed?.turns), finishReason };
    } catch {
        return { turns: null, finishReason };
    }
}

export default async (req: Request, _context: Context) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: CORS_HEADERS });
    }

    const unauthorized = checkPasscode(req.headers);
    if (unauthorized) return unauthorized;

    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
    }

    try {
        const body = (await req.json().catch(() => ({}))) as PodcastRequest;
        if (!body.paper && !body.consensus) {
            return new Response(
                JSON.stringify({ error: 'paper or consensus payload is required' }),
                {
                    status: 400,
                    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
                },
            );
        }

        const hashInput = JSON.stringify({
            type: body.type || 'paper',
            id: body.paper?.id || body.query || '',
            title: body.paper?.title || '',
            score: body.consensus?.consensusScore ?? null,
        });
        const cacheKey = `podcast:${createHash('sha256').update(hashInput).digest('hex').slice(0, 20)}`;

        try {
            const cached = await cacheGet<DialogueTurn[]>(cacheKey);
            if (cached && cached.length > 0) {
                return new Response(JSON.stringify({ turns: cached, cached: true }), {
                    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
                });
            }
        } catch {
            // Continue without cache
        }

        const apiKey = getApiKey(req.headers, 'gemini');
        if (apiKey) {
            try {
                let attempt = await generateGeminiDialogue(body, apiKey, 350);
                if (attempt.finishReason === 'MAX_TOKENS') {
                    // Retry once with trimmed abstract (never cache MAX_TOKENS partial output)
                    attempt = await generateGeminiDialogue(body, apiKey, 180);
                }
                if (attempt.finishReason !== 'MAX_TOKENS' && attempt.turns) {
                    Promise.resolve(cacheSet(cacheKey, attempt.turns, 86400 * 30)).catch(() => {});
                    return new Response(JSON.stringify({ turns: attempt.turns, cached: false }), {
                        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
                    });
                }
            } catch (err) {
                console.warn('[podcast-script] Gemini generation failed, using fallback:', err);
            }
        }

        const fallbackTurns = buildFallbackDialogue(body);
        return new Response(
            JSON.stringify({ turns: fallbackTurns, cached: false, fallback: true }),
            {
                headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
            },
        );
    } catch (error: any) {
        return new Response(JSON.stringify({ error: error?.message || 'Internal server error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
        });
    }
};

export const config = {
    path: '/api/podcast-script',
};
