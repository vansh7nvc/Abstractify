import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    isR2Configured,
    uploadArtifact,
    getDownloadUrl,
    deleteArtifact,
} from '../shared/storage.js';

describe('Cloudflare R2 Persistent Storage (Issue #34)', () => {
    const originalEnv = process.env;
    const testConfig = {
        accountId: 'acc123',
        accessKeyId: 'key123',
        secretAccessKey: 'secret456',
        bucketName: 'abstractify-user-papers',
    };

    beforeEach(() => {
        vi.clearAllMocks();
        process.env = { ...originalEnv };
    });

    afterEach(() => {
        process.env = originalEnv;
        vi.restoreAllMocks();
    });

    it('isR2Configured checks required credentials', () => {
        delete process.env.R2_ACCOUNT_ID;
        delete process.env.R2_ACCESS_KEY_ID;
        delete process.env.R2_SECRET_ACCESS_KEY;
        expect(isR2Configured()).toBe(false);
        expect(isR2Configured(testConfig)).toBe(true);
    });

    it('uploadArtifact signs PUT request and returns object key', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
            ok: true,
            status: 200,
        } as any);

        const key = await uploadArtifact(
            '/papers/sess1/doc.pdf',
            Buffer.from('%PDF-1.4 test'),
            'application/pdf',
            testConfig,
        );

        expect(key).toBe('papers/sess1/doc.pdf');
        expect(fetchSpy).toHaveBeenCalledWith(
            'https://acc123.r2.cloudflarestorage.com/abstractify-user-papers/papers/sess1/doc.pdf',
            expect.objectContaining({
                method: 'PUT',
                headers: expect.objectContaining({
                    'Content-Type': 'application/pdf',
                    Authorization: expect.stringContaining('AWS4-HMAC-SHA256'),
                }),
            }),
        );
    });

    it('getDownloadUrl generates AWS SigV4 pre-signed GET URL', async () => {
        const url = await getDownloadUrl('papers/sess1/doc.pdf', 1800, testConfig);
        const parsed = new URL(url);
        expect(parsed.hostname).toBe('acc123.r2.cloudflarestorage.com');
        expect(parsed.pathname).toBe('/abstractify-user-papers/papers/sess1/doc.pdf');
        expect(parsed.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256');
        expect(parsed.searchParams.get('X-Amz-Expires')).toBe('1800');
        expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/);
    });

    it('deleteArtifact handles 204/404 and throws on server error', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({ ok: false, status: 204 } as any);
        await expect(deleteArtifact('papers/sess1/doc.pdf', testConfig)).resolves.toBeUndefined();

        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
            ok: false,
            status: 500,
            text: async () => 'Internal Error',
        } as any);
        await expect(deleteArtifact('papers/sess1/doc.pdf', testConfig)).rejects.toThrow(
            'HTTP 500',
        );
    });

    it('throws descriptive error when R2 credentials are missing', async () => {
        delete process.env.R2_ACCOUNT_ID;
        await expect(uploadArtifact('a.pdf', Buffer.from('x'), 'application/pdf')).rejects.toThrow(
            'not configured',
        );
        await expect(getDownloadUrl('a.pdf')).rejects.toThrow('not configured');
        await expect(deleteArtifact('a.pdf')).rejects.toThrow('not configured');
    });
});
