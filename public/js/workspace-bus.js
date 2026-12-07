/**
 * Workspace Intake Bus & External Bridge (Phase 4)
 * Provides a minimal, dependency-free intake boundary for Exploratory Canvas (Issue #38)
 * and the Chrome Manifest v3 Web Extension (Issue #15) via URL query parameters,
 * DOM CustomEvents, and `window.AbstractifyBridge`.
 */

import { normalizeDoiClient } from './retraction-batch.js';

export const WORKSPACE_EVENTS = Object.freeze({
    SEARCH: 'abstractify:search',
    IMPORT_DOI: 'abstractify:import-doi',
    LOAD_SESSION: 'abstractify:load-session',
    STATE_CHANGE: 'abstractify:state-change',
});

const SENSITIVE_SNAPSHOT_KEYS = new Set([
    'apiKeys',
    'geminiKeyMode',
    'appPasscode',
    'passcode',
    'token',
    'authToken',
    'headers',
    'gemini',
    'groq',
]);

/**
 * Normalizes and deduplicates an array or comma-separated string of DOIs
 * case-insensitively, preserving first-seen normalized casing.
 *
 * @param {string|string[]|null|undefined} rawInput
 * @returns {string[]}
 */
export function normalizeDoiList(rawInput) {
    const rawItems = Array.isArray(rawInput)
        ? rawInput
        : typeof rawInput === 'string'
          ? [rawInput]
          : [];

    const seen = new Set();
    const out = [];

    for (const item of rawItems) {
        if (typeof item !== 'string') continue;
        const parts = item.split(',');
        for (const part of parts) {
            const normalized = normalizeDoiClient(part);
            if (!normalized) continue;
            const lower = normalized.toLowerCase();
            if (seen.has(lower)) continue;
            seen.add(lower);
            out.push(normalized);
        }
    }

    return out;
}

/**
 * Parses intake URL parameters (`?q=`, `?doi=`, `?session=`).
 * Supports multiple `?doi=` params and/or comma-separated DOIs, deduplicated case-insensitively.
 *
 * @param {string} [searchString='']
 * @returns {{ query: string | null, dois: string[], sessionId: string | null }}
 */
export function parseIntakeUrlParams(searchString = '') {
    if (typeof searchString !== 'string' || !searchString.trim()) {
        return { query: null, dois: [], sessionId: null };
    }

    const cleaned = searchString.trim().replace(/^\?/, '');
    const params = new URLSearchParams(cleaned);

    const rawSession = params.get('session');
    const sessionId = rawSession && rawSession.trim() ? rawSession.trim() : null;

    const rawQuery = params.get('q');
    const query = rawQuery && rawQuery.trim() ? rawQuery.trim() : null;

    const dois = normalizeDoiList(params.getAll('doi'));

    return { query, dois, sessionId };
}

const PROTO_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively clones plain data structures while stripping any credential/auth fields
 * and prototype-pollution keys.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
function sanitizeValue(value) {
    if (value === null || value === undefined) return value;
    if (typeof value !== 'object') return value;
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeValue(item));
    }

    const out = {};
    for (const key of Object.keys(value)) {
        if (SENSITIVE_SNAPSHOT_KEYS.has(key) || PROTO_POLLUTION_KEYS.has(key)) continue;
        out[key] = sanitizeValue(value[key]);
    }
    return out;
}

/**
 * Builds a sanitized, credential-free read-only snapshot from a provider callback.
 *
 * @param {Function|undefined} getSnapshot
 * @returns {Record<string, unknown>}
 */
export function createSanitizedSnapshot(getSnapshot) {
    let raw = {};
    if (typeof getSnapshot === 'function') {
        try {
            const result = getSnapshot();
            if (result && typeof result === 'object' && !Array.isArray(result)) {
                raw = result;
            }
        } catch {
            raw = {};
        }
    }
    const sanitized = sanitizeValue(raw);
    return sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized) ? sanitized : {};
}

function createCustomEvent(target, eventName, detail) {
    const EventCtor =
        (target && typeof target.CustomEvent === 'function' && target.CustomEvent) ||
        (typeof CustomEvent === 'function' ? CustomEvent : null);
    if (!EventCtor) return null;
    return new EventCtor(eventName, { detail });
}

/**
 * Dispatches `abstractify:state-change` on `target` with a sanitized snapshot.
 *
 * @param {EventTarget|null|undefined} target
 * @param {Record<string, unknown>} snapshot
 * @returns {boolean}
 */
export function emitWorkspaceStateChange(target, snapshot) {
    if (!target || typeof target.dispatchEvent !== 'function') return false;
    const sanitized = createSanitizedSnapshot(() => snapshot);
    const evt = createCustomEvent(target, WORKSPACE_EVENTS.STATE_CHANGE, sanitized);
    if (!evt) return false;
    return target.dispatchEvent(evt);
}

/**
 * Initializes the workspace intake bus: registers `CustomEvent` listeners,
 * attaches `target.AbstractifyBridge`, and executes initial URL-parameter intake once.
 *
 * Priority order for URL-parameter intake:
 * 1. `sessionId` (`?session=`)
 * 2. `query` (`?q=`)
 * 3. `dois` (`?doi=`)
 *
 * @param {Object} [options]
 * @param {EventTarget & Record<string, any>} [options.target=window]
 * @param {string} [options.searchString]
 * @param {Object} [options.handlers]
 * @param {Function} [options.handlers.onSearch]
 * @param {Function} [options.handlers.onImportDoi]
 * @param {Function} [options.handlers.onLoadSession]
 * @param {Function} [options.getSnapshot]
 * @returns {{ cleanup: () => void, handleIntakeParams: (searchStr?: string) => { query: string | null, dois: string[], sessionId: string | null } }}
 */
export function initWorkspaceBus(options = {}) {
    const {
        target = typeof window !== 'undefined' ? window : null,
        searchString,
        handlers = {},
        getSnapshot,
    } = options;

    const onSearchHandler = typeof handlers.onSearch === 'function' ? handlers.onSearch : null;
    const onImportDoiHandler =
        typeof handlers.onImportDoi === 'function' ? handlers.onImportDoi : null;
    const onLoadSessionHandler =
        typeof handlers.onLoadSession === 'function' ? handlers.onLoadSession : null;

    const handleSearchEvent = (event) => {
        const detail = event && event.detail && typeof event.detail === 'object' ? event.detail : {};
        const query = typeof detail.query === 'string' ? detail.query.trim() : '';
        if (!query || !onSearchHandler) return;
        onSearchHandler(query, detail);
    };

    const handleImportDoiEvent = (event) => {
        const detail = event && event.detail && typeof event.detail === 'object' ? event.detail : {};
        const rawList = [];
        if (Array.isArray(detail.dois)) rawList.push(...detail.dois);
        else if (typeof detail.dois === 'string') rawList.push(detail.dois);
        if (typeof detail.doi === 'string') rawList.push(detail.doi);

        const dois = normalizeDoiList(rawList);
        if (dois.length === 0 || !onImportDoiHandler) return;
        onImportDoiHandler(dois, detail);
    };

    const handleLoadSessionEvent = (event) => {
        const detail = event && event.detail && typeof event.detail === 'object' ? event.detail : {};
        if (!onLoadSessionHandler) return;

        const rawId =
            typeof detail.sessionId === 'string' && detail.sessionId.trim()
                ? detail.sessionId.trim()
                : typeof detail.session === 'string' && detail.session.trim()
                  ? detail.session.trim()
                  : null;

        if (rawId) {
            onLoadSessionHandler(rawId, detail);
            return;
        }

        if (detail.session && typeof detail.session === 'object' && !Array.isArray(detail.session)) {
            onLoadSessionHandler(detail.session, detail);
        }
    };

    if (target && typeof target.addEventListener === 'function') {
        target.addEventListener(WORKSPACE_EVENTS.SEARCH, handleSearchEvent);
        target.addEventListener(WORKSPACE_EVENTS.IMPORT_DOI, handleImportDoiEvent);
        target.addEventListener(WORKSPACE_EVENTS.LOAD_SESSION, handleLoadSessionEvent);
    }

    const safeGetSnapshot = () => createSanitizedSnapshot(getSnapshot);

    const dispatchCustomEvent = (eventName, detail) => {
        if (!target || typeof target.dispatchEvent !== 'function') return false;
        const evt = createCustomEvent(target, eventName, detail);
        if (!evt) return false;
        return target.dispatchEvent(evt);
    };

    const bridge = Object.freeze({
        dispatchSearch(query, extraDetail = {}) {
            const detail = {
                ...(extraDetail && typeof extraDetail === 'object' ? extraDetail : {}),
                query: typeof query === 'string' ? query : '',
            };
            return dispatchCustomEvent(WORKSPACE_EVENTS.SEARCH, detail);
        },
        dispatchImportDoi(doiOrDois, extraDetail = {}) {
            const dois = normalizeDoiList(doiOrDois);
            const detail = {
                ...(extraDetail && typeof extraDetail === 'object' ? extraDetail : {}),
                dois,
                ...(dois.length === 1 ? { doi: dois[0] } : {}),
            };
            return dispatchCustomEvent(WORKSPACE_EVENTS.IMPORT_DOI, detail);
        },
        dispatchLoadSession(sessionIdOrSession, extraDetail = {}) {
            const base = extraDetail && typeof extraDetail === 'object' ? { ...extraDetail } : {};
            if (typeof sessionIdOrSession === 'string') {
                base.sessionId = sessionIdOrSession;
            } else if (sessionIdOrSession && typeof sessionIdOrSession === 'object') {
                base.session = sessionIdOrSession;
            }
            return dispatchCustomEvent(WORKSPACE_EVENTS.LOAD_SESSION, base);
        },
        getSnapshot: safeGetSnapshot,
    });

    if (target && typeof target === 'object') {
        target.AbstractifyBridge = bridge;
    }

    const handleIntakeParams = (searchStr = '') => {
        const parsed = parseIntakeUrlParams(searchStr);
        if (parsed.sessionId) {
            if (onLoadSessionHandler) {
                onLoadSessionHandler(parsed.sessionId, { source: 'url' });
            }
        } else if (parsed.query) {
            if (onSearchHandler) {
                onSearchHandler(parsed.query, { source: 'url', autoSwitch: true });
            }
        } else if (parsed.dois.length > 0) {
            if (onImportDoiHandler) {
                onImportDoiHandler(parsed.dois, { source: 'url' });
            }
        }
        return parsed;
    };

    const initialSearch =
        searchString !== undefined
            ? searchString
            : (target && target.location && typeof target.location.search === 'string'
                  ? target.location.search
                  : '');

    handleIntakeParams(initialSearch);

    const cleanup = () => {
        if (target && typeof target.removeEventListener === 'function') {
            target.removeEventListener(WORKSPACE_EVENTS.SEARCH, handleSearchEvent);
            target.removeEventListener(WORKSPACE_EVENTS.IMPORT_DOI, handleImportDoiEvent);
            target.removeEventListener(WORKSPACE_EVENTS.LOAD_SESSION, handleLoadSessionEvent);
        }
        if (target && typeof target === 'object' && target.AbstractifyBridge === bridge) {
            delete target.AbstractifyBridge;
        }
    };

    return {
        cleanup,
        handleIntakeParams,
    };
}
