/**
 * Cloudflare R2 Persistent PDF & Export Artifact Storage
 * Issue #34: S3-compatible object storage client using AWS Signature V4
 * over standard fetch + node:crypto (zero external SDK dependencies).
 */

import { createHash, createHmac } from 'node:crypto';

export interface R2Config {
    accountId: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucketName: string;
}

export function getR2Config(overrides: Partial<R2Config> = {}): R2Config | null {
    const accountId = (overrides.accountId ?? process.env.R2_ACCOUNT_ID ?? '').trim();
    const accessKeyId = (overrides.accessKeyId ?? process.env.R2_ACCESS_KEY_ID ?? '').trim();
    const secretAccessKey = (
        overrides.secretAccessKey ??
        process.env.R2_SECRET_ACCESS_KEY ??
        ''
    ).trim();
    const bucketName = (
        overrides.bucketName ??
        process.env.R2_BUCKET_NAME ??
        'abstractify-user-papers'
    ).trim();

    if (!accountId || !accessKeyId || !secretAccessKey) {
        return null;
    }

    return { accountId, accessKeyId, secretAccessKey, bucketName };
}

export function isR2Configured(overrides: Partial<R2Config> = {}): boolean {
    return getR2Config(overrides) !== null;
}

function sha256Hex(data: Buffer | string): string {
    return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
    return createHmac('sha256', key).update(data).digest();
}

function getSigningKey(secretAccessKey: string, dateStamp: string): Buffer {
    const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, 'auto');
    const kService = hmacSha256(kRegion, 's3');
    return hmacSha256(kService, 'aws4_request');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
    const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
    return {
        amzDate: iso,
        dateStamp: iso.slice(0, 8),
    };
}

function encodeS3Key(key: string): string {
    return key
        .replace(/^\/+/, '')
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
}

async function signedR2Request(
    method: 'PUT' | 'DELETE',
    key: string,
    body: Buffer | string,
    contentType: string | null,
    config: R2Config,
): Promise<Response> {
    const host = `${config.accountId}.r2.cloudflarestorage.com`;
    const canonicalUri = `/${encodeURIComponent(config.bucketName)}/${encodeS3Key(key)}`;
    const { amzDate, dateStamp } = formatAmzDate(new Date());
    const payloadHash = sha256Hex(body);

    const headersMap: Record<string, string> = {
        host,
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
    };
    if (contentType) {
        headersMap['content-type'] = contentType;
    }

    const sortedKeys = Object.keys(headersMap).sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersMap[k]}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
        method,
        canonicalUri,
        '',
        canonicalHeaders,
        signedHeaders,
        payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
    const stringToSign = [
        'AWS4-HMAC-SHA256',
        amzDate,
        credentialScope,
        sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = getSigningKey(config.secretAccessKey, dateStamp);
    const signature = hmacSha256(signingKey, stringToSign).toString('hex');

    const authorization =
        `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const fetchHeaders: Record<string, string> = {
        Authorization: authorization,
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
    };
    if (contentType) {
        fetchHeaders['Content-Type'] = contentType;
    }

    return fetch(`https://${host}${canonicalUri}`, {
        method,
        headers: fetchHeaders,
        body: method === 'PUT' ? new Uint8Array(Buffer.from(body)) : undefined,
    });
}

/**
 * Uploads an artifact buffer to Cloudflare R2 and returns the stored object key.
 */
export async function uploadArtifact(
    key: string,
    buffer: Buffer,
    contentType: string,
    overrides: Partial<R2Config> = {},
): Promise<string> {
    const config = getR2Config(overrides);
    if (!config) {
        throw new Error('Cloudflare R2 credentials are not configured');
    }

    const cleanKey = key.replace(/^\/+/, '');
    const res = await signedR2Request('PUT', cleanKey, buffer, contentType, config);
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`R2 upload failed (HTTP ${res.status}): ${text}`);
    }
    return cleanKey;
}

/**
 * Generates an AWS SigV4 pre-signed GET URL for an R2 object.
 */
export async function getDownloadUrl(
    key: string,
    expiresIn = 3600,
    overrides: Partial<R2Config> = {},
): Promise<string> {
    const config = getR2Config(overrides);
    if (!config) {
        throw new Error('Cloudflare R2 credentials are not configured');
    }

    const host = `${config.accountId}.r2.cloudflarestorage.com`;
    const canonicalUri = `/${encodeURIComponent(config.bucketName)}/${encodeS3Key(key)}`;
    const { amzDate, dateStamp } = formatAmzDate(new Date());
    const credentialScope = `${dateStamp}/auto/s3/aws4_request`;

    const queryParams: Record<string, string> = {
        'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
        'X-Amz-Credential': `${config.accessKeyId}/${credentialScope}`,
        'X-Amz-Date': amzDate,
        'X-Amz-Expires': String(Math.max(1, Math.min(604800, Math.floor(expiresIn)))),
        'X-Amz-SignedHeaders': 'host',
    };

    const canonicalQuery = Object.keys(queryParams)
        .sort()
        .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(queryParams[k])}`)
        .join('&');

    const canonicalRequest = [
        'GET',
        canonicalUri,
        canonicalQuery,
        `host:${host}\n`,
        'host',
        'UNSIGNED-PAYLOAD',
    ].join('\n');

    const stringToSign = [
        'AWS4-HMAC-SHA256',
        amzDate,
        credentialScope,
        sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = getSigningKey(config.secretAccessKey, dateStamp);
    const signature = hmacSha256(signingKey, stringToSign).toString('hex');

    return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/**
 * Deletes an artifact from Cloudflare R2.
 */
export async function deleteArtifact(
    key: string,
    overrides: Partial<R2Config> = {},
): Promise<void> {
    const config = getR2Config(overrides);
    if (!config) {
        throw new Error('Cloudflare R2 credentials are not configured');
    }

    const res = await signedR2Request('DELETE', key, '', null, config);
    if (!res.ok && res.status !== 204 && res.status !== 404) {
        const text = await res.text().catch(() => '');
        throw new Error(`R2 delete failed (HTTP ${res.status}): ${text}`);
    }
}
