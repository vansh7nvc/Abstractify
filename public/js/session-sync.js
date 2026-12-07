/**
 * Explicit Cloud Session Snapshot & Hydration Client (Phase 3)
 * Maps between local `sessions.js` objects and `/api/sessions` cloud snapshots.
 * Never performs silent background sync; only reports `synced: true` when HTTP 201 + `{ success: true }`.
 */

import { getSavedSessions, parseTags, saveSession } from './sessions.js';

/**
 * Converts a local session object into the `/api/sessions` POST payload (`schemaVersion: 1`).
 * Ensures a non-empty fallback `query` so PDF-only or title-only sessions pass server validation.
 *
 * @param {Object} localSession
 * @returns {Object}
 */
export function toCloudSessionPayload(localSession) {
    const src = localSession && typeof localSession === 'object' ? localSession : {};
    const id =
        typeof src.id === 'string' && src.id.trim().length > 0
            ? src.id.trim()
            : `session_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const title =
        typeof src.title === 'string' && src.title.trim().length > 0
            ? src.title.trim()
            : undefined;

    const query =
        (typeof src.query === 'string' && src.query.trim()) ||
        title ||
        'Untitled Research Session';

    const tags = parseTags(src.tags);
    const papers = Array.isArray(src.papers)
        ? src.papers
        : Array.isArray(src.searchResults)
          ? src.searchResults
          : [];
    const consensus =
        src.consensus !== undefined
            ? src.consensus
            : src.consensusData !== undefined
              ? src.consensusData
              : null;
    const matrix = Array.isArray(src.matrix)
        ? src.matrix
        : Array.isArray(src.matrixData)
          ? src.matrixData
          : [];

    const nowIso = new Date().toISOString();
    const createdAt =
        typeof src.createdAt === 'string' && src.createdAt.trim()
            ? src.createdAt.trim()
            : typeof src.date === 'string' && src.date.trim()
              ? src.date.trim()
              : nowIso;
    const updatedAt =
        typeof src.updatedAt === 'string' && src.updatedAt.trim() ? src.updatedAt.trim() : nowIso;

    const payload = {
        schemaVersion: 1,
        id,
        ...(title !== undefined ? { title } : {}),
        query,
        ...(tags.length > 0 ? { tags } : {}),
        papers,
        consensus,
        matrix,
        notes: typeof src.notes === 'string' ? src.notes : '',
        ...(src.extensions && typeof src.extensions === 'object' && !Array.isArray(src.extensions)
            ? { extensions: src.extensions }
            : {}),
        createdAt,
        updatedAt,
    };

    return payload;
}

/**
 * Converts a cloud `GET /api/sessions` or `POST /api/sessions` response record
 * into the local `sessions.js` session shape with `cloudSynced: true`.
 *
 * @param {Object} cloudSession
 * @returns {Object|null}
 */
export function fromCloudSessionPayload(cloudSession) {
    if (!cloudSession || typeof cloudSession !== 'object' || Array.isArray(cloudSession)) {
        return null;
    }

    const searchResults = Array.isArray(cloudSession.papers)
        ? cloudSession.papers
        : Array.isArray(cloudSession.searchResults)
          ? cloudSession.searchResults
          : [];
    const consensusData =
        cloudSession.consensus !== undefined
            ? cloudSession.consensus
            : cloudSession.consensusData !== undefined
              ? cloudSession.consensusData
              : null;
    const matrixData = Array.isArray(cloudSession.matrix)
        ? cloudSession.matrix
        : Array.isArray(cloudSession.matrixData)
          ? cloudSession.matrixData
          : [];

    const query = typeof cloudSession.query === 'string' ? cloudSession.query.trim() : '';
    const title =
        (typeof cloudSession.title === 'string' && cloudSession.title.trim()) ||
        query ||
        'Untitled Research Session';
    const tags = parseTags(cloudSession.tags);

    const createdAt =
        typeof cloudSession.createdAt === 'string' && cloudSession.createdAt.trim()
            ? cloudSession.createdAt
            : new Date().toISOString();
    const updatedAt =
        typeof cloudSession.updatedAt === 'string' && cloudSession.updatedAt.trim()
            ? cloudSession.updatedAt
            : createdAt;

    const consensusScore =
        consensusData && typeof consensusData.consensusScore === 'number'
            ? consensusData.consensusScore
            : null;

    return {
        schemaVersion: cloudSession.schemaVersion ?? 1,
        id: cloudSession.id,
        title,
        query,
        date: updatedAt,
        createdAt,
        updatedAt,
        tags,
        paperCount: searchResults.length,
        consensusScore,
        searchResults,
        consensusData,
        matrixData,
        notes: typeof cloudSession.notes === 'string' ? cloudSession.notes : '',
        ...(cloudSession.extensions &&
        typeof cloudSession.extensions === 'object' &&
        !Array.isArray(cloudSession.extensions)
            ? { extensions: cloudSession.extensions }
            : {}),
        cloudSynced: true,
    };
}

/**
 * Explicitly persists a session snapshot to `/api/sessions`.
 * Requires `res.status === 201 && data?.success === true` before returning `synced: true`.
 *
 * @param {Object} localSession
 * @param {Object} [options]
 * @param {Function} [options.fetchFn=fetch]
 * @param {Record<string, string>} [options.headers={}]
 * @param {string} [options.baseUrl='']
 * @returns {Promise<{ synced: boolean, session: Object, shareParam?: string, warning?: string }>}
 */
export async function saveCloudSnapshot(localSession, options = {}) {
    const {
        fetchFn = typeof fetch === 'function' ? fetch : null,
        headers = {},
        baseUrl = '',
    } = options;

    const payload = toCloudSessionPayload(localSession);

    if (typeof fetchFn !== 'function') {
        return {
            synced: false,
            warning: 'Cloud persistence unavailable; saved locally.',
            session: { ...localSession, id: payload.id, cloudSynced: false },
        };
    }

    try {
        const res = await fetchFn(`${baseUrl}/api/sessions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...headers,
            },
            body: JSON.stringify(payload),
        });

        const data = await res.json().catch(() => null);

        if (res.status === 201 && data?.success === true) {
            const hydrated = data.session
                ? fromCloudSessionPayload(data.session)
                : {
                      ...localSession,
                      id: payload.id,
                      schemaVersion: 1,
                      cloudSynced: true,
                      createdAt: payload.createdAt,
                      updatedAt: payload.updatedAt,
                  };
            return {
                synced: true,
                session: hydrated,
                shareParam: `?session=${encodeURIComponent(payload.id)}`,
            };
        }

        const warning =
            data?.warning ||
            data?.error ||
            data?.message ||
            'Cloud persistence unavailable; saved locally.';
        return {
            synced: false,
            warning,
            session: { ...localSession, id: payload.id, cloudSynced: false },
        };
    } catch {
        return {
            synced: false,
            warning: 'Cloud persistence unavailable; saved locally.',
            session: { ...localSession, id: payload.id, cloudSynced: false },
        };
    }
}

/**
 * Hydrates a shared session from `GET /api/sessions?id=...`, falling back to `localStorage`.
 *
 * @param {string} sessionId
 * @param {Object} [options]
 * @param {Function} [options.fetchFn=fetch]
 * @param {Record<string, string>} [options.headers={}]
 * @param {string} [options.baseUrl='']
 * @param {Storage|null} [options.storage]
 * @returns {Promise<{ source: 'cloud'|'local', session: Object }|null>}
 */
export async function hydrateSessionFromCloudOrLocal(sessionId, options = {}) {
    const id = typeof sessionId === 'string' ? sessionId.trim() : '';
    if (!id) return null;

    const {
        fetchFn = typeof fetch === 'function' ? fetch : null,
        headers = {},
        baseUrl = '',
        storage = typeof window !== 'undefined' ? window.localStorage : null,
    } = options;

    if (typeof fetchFn === 'function') {
        try {
            const res = await fetchFn(`${baseUrl}/api/sessions?id=${encodeURIComponent(id)}`, {
                method: 'GET',
                headers,
            });
            if (res && res.ok) {
                const data = await res.json().catch(() => null);
                if (data?.session) {
                    const mapped = fromCloudSessionPayload(data.session);
                    if (mapped) {
                        if (storage) {
                            saveSession(mapped, storage);
                        }
                        return { source: 'cloud', session: mapped };
                    }
                }
            }
        } catch {
            // Fall through to localStorage fallback
        }
    }

    const localMatch = getSavedSessions(storage).find((s) => s && s.id === id);
    if (localMatch) {
        return { source: 'local', session: localMatch };
    }

    return null;
}
