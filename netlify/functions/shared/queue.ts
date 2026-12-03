/**
 * Upstash QStash Async Task Queue Adapter
 * Issue #24: Publishes background synthesis/embedding tasks to QStash REST API
 * and verifies incoming Upstash-Signature JWT webhooks using HMAC-SHA256.
 */

import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

export type BackgroundTaskType = 'BATCH_CONSENSUS' | 'DEEP_LIT_REVIEW' | 'EMBED_PDF_CORPUS';

export interface BackgroundTaskPayload {
    taskId: string;
    type: BackgroundTaskType;
    data: Record<string, any>;
}

export interface PublishTaskOptions {
    token?: string;
    qstashBaseUrl?: string;
}

export interface VerifySignatureOptions {
    currentSigningKey?: string;
    nextSigningKey?: string;
    nowSeconds?: number;
}

function toBase64Url(buf: Buffer): string {
    return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Buffer {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

/**
 * Publishes an asynchronous task to Upstash QStash.
 */
export async function publishTask(
    destinationUrl: string,
    payload: Record<string, any>,
    delaySeconds?: number,
    options: PublishTaskOptions = {},
): Promise<string> {
    const token = (options.token ?? process.env.QSTASH_TOKEN ?? '').trim();
    if (!token) {
        throw new Error('QSTASH_TOKEN is not configured');
    }
    if (!destinationUrl || !destinationUrl.trim()) {
        throw new Error('destinationUrl is required');
    }

    const baseUrl = (
        options.qstashBaseUrl ??
        process.env.QSTASH_URL ??
        'https://qstash.upstash.io/v2/publish'
    ).replace(/\/+$/, '');

    const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
    };

    if (typeof delaySeconds === 'number' && delaySeconds > 0) {
        headers['Upstash-Delay'] = `${Math.floor(delaySeconds)}s`;
    }

    const response = await fetch(`${baseUrl}/${destinationUrl.trim()}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
    });

    if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`QStash publish failed (HTTP ${response.status}): ${errText}`);
    }

    const data = (await response.json()) as { messageId?: string };
    return data.messageId || '';
}

function verifyJwtWithKey(
    token: string,
    signingKey: string,
    rawBody: string,
    nowSeconds: number,
): boolean {
    const parts = token.split('.');
    if (parts.length !== 3) return false;

    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;

    const expectedSig = createHmac('sha256', signingKey).update(signingInput).digest();
    const actualSig = fromBase64Url(sigB64);

    if (expectedSig.length !== actualSig.length || !timingSafeEqual(expectedSig, actualSig)) {
        return false;
    }

    let claims: { exp?: number; nbf?: number; body?: string };
    try {
        claims = JSON.parse(fromBase64Url(payloadB64).toString('utf8'));
    } catch {
        return false;
    }

    if (typeof claims.exp === 'number' && nowSeconds > claims.exp) {
        return false;
    }
    if (typeof claims.nbf === 'number' && nowSeconds < claims.nbf) {
        return false;
    }

    if (claims.body !== undefined) {
        const bodyHash = toBase64Url(createHash('sha256').update(rawBody).digest());
        if (claims.body !== bodyHash) {
            return false;
        }
    }

    return true;
}

/**
 * Verifies an incoming Upstash-Signature JWT against current and next signing keys.
 */
export async function verifySignature(
    signature: string,
    body: string,
    options: VerifySignatureOptions = {},
): Promise<boolean> {
    if (!signature || typeof signature !== 'string') return false;

    const currentKey = (
        options.currentSigningKey ??
        process.env.QSTASH_CURRENT_SIGNING_KEY ??
        ''
    ).trim();
    const nextKey = (options.nextSigningKey ?? process.env.QSTASH_NEXT_SIGNING_KEY ?? '').trim();

    if (!currentKey && !nextKey) return false;

    const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);

    if (currentKey && verifyJwtWithKey(signature.trim(), currentKey, body, nowSeconds)) {
        return true;
    }
    if (nextKey && verifyJwtWithKey(signature.trim(), nextKey, body, nowSeconds)) {
        return true;
    }

    return false;
}
