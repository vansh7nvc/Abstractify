# AbstractiFy UI/UX Refresh, Endpoint Wiring & Extension/Canvas Alignment

* **Author:** Vansh7nvc
* **Date:** 2026-12-07

## Overview

This concept refreshes AbstractiFy's static frontend (`public/`) to reduce header and tab crowding, tighten the editorial typography scale and stale labels, and improve mobile and tablet responsiveness while keeping the zero-build setup (`package.json`) and existing DOM test IDs (`public/__tests__/`) intact. At the same time, it connects three existing backend functions (`netlify/functions/multi-query.ts`, `netlify/functions/retraction-check.ts`, and `netlify/functions/sessions.ts`) to the workspace UI and establishes a minimal event/URL boundary so the planned Exploratory Canvas (Issue #38) and Web Extension (Issue #15) can plug in later without rewriting core DOM bindings.

## Analysis

### 1. Core Contradictions & Inventive Resolutions

1. **Header/Tab De-Crowding vs. DOM Test ID Preservation**
   * *Conflict:* Collapsing the crowded sticky workspace header (`public/index.html` L204–260: brand, breadcrumb, search bar, and 7 action controls) and the 5-tab bar (`.workspace-tabs-nav` L284–312) into a mobile drawer risks duplicating IDs (`#export-bib-btn`, `#sessions-btn`, `#upload-pdf-btn`, `#shortcuts-btn`, `#theme-toggle`, `#settings-btn`) or breaking `public/__tests__/theme.test.js` and `shortcuts.test.js`.
   * *Resolution:* Keep a single canonical DOM node per tested ID inside one action container that switches between an inline toolbar on `lg:`+ viewports and a CSS/ARIA-toggled overflow drawer on smaller screens. For `.workspace-tabs-nav`, replace hidden-scrollbar `overflow-x: auto` with horizontal scroll-snap plus edge fade affordances (or a compact "More" overflow on `<768px`) and document all tab shortcuts in the help modal.

2. **Monolithic `app.js` + Dual Design Tokens vs. Zero-Build Maintainability**
   * *Conflict:* `public/app.js` is 2,328 lines inside a single `DOMContentLoaded` closure (`vitest.config.ts` excludes `app.js` from coverage), and `public/index.html` mixes Tailwind CDN hardcoded hex colors with `public/styles.css` `[data-theme="dark"]` `!important` overrides (plus `.dark .oa-badge` drift at L1325 and overlapping `#session-toast` / `#screenshot-toast` at L992, L998).
   * *Resolution:* Preserve the zero-build native ES module setup, but extract pure, dependency-injected modules under `public/js/` (`retraction-batch.js`, `multi-query-client.js`, `session-sync.js`, `workspace-bus.js`) so Vitest covers them under the 85% threshold. Map Tailwind CDN `theme.extend.colors` to CSS custom properties so dark-mode overrides require no `!important` rules, and merge toasts into one stacked container.

3. **Multi-Agent SSE (`multi-query.ts`) vs. Cost, Timeouts & `EventSource` Limits**
   * *Conflict:* `POST /api/agent/multi-query` runs up to 5 specialist agents plus 1 supervisor (6+ LLM calls) over a `POST` `ReadableStream` with no keepalive heartbeat and a `corsHeaders` bug (`Access-Control-Allow-Headers` at L14 omits `x-app-passcode` even though L108 enforces `checkPasscode`). Browser `EventSource` only supports `GET` and cannot send `POST` bodies or custom headers (`x-gemini-key`, `x-app-passcode`), and Netlify's 10s–26s function ceiling risks mid-stream timeouts.
   * *Resolution:* Gate multi-agent synthesis behind an explicit opt-in action ("Deep Multi-Agent Synthesis") rather than firing it on every search. Use a `fetch()` + `ReadableStream` + `AbortController` SSE parser with `requestAnimationFrame` DOM batching inside a fixed-height, collapsible trace strip under the Active Inquiry bar, and fall back gracefully on stream truncation or `orchestration:error`.

4. **Retraction Batching (`retraction-check.ts`) vs. N+1 Calls, 25-DOI Cap & Layout Shift**
   * *Conflict:* `public/app.js` (`verifyPaperRetraction`, L618–642) currently fires one `GET /api/doi-check?doi=...` request per paper card, and `applyMatrixData` (L1107–1113) labels papers green **Verified** even when no DOI exists or the check fails. Meanwhile, `POST /api/retraction-check` caps requests at 25 DOIs and fires all uncached Crossref lookups concurrently, returning `type: 'unknown'` on upstream failure.
   * *Resolution:* Replace per-card `doi-check` calls with a single chunked `POST /api/retraction-check` batcher (chunks of <=25 DOIs, visible cards first), pre-allocate fixed badge slots to avoid layout shift, throttle Crossref misses in `retraction-check.ts`, and render four explicit states (`Retracted`, `Corrected`, `Checked (No Notices)`, `Unchecked / No DOI`).

5. **Cloud Session Sync (`sessions.ts`) vs. `localStorage` Schema, Auth & Discovery**
   * *Conflict:* `public/js/sessions.js` stores up to 10 sessions in `localStorage` (`{ id, title, query, date, tags, paperCount, consensusScore, searchResults, consensusData, matrixData }`), while `netlify/functions/sessions.ts` (`ResearchSession` in `redis.ts` L64–73) stores `{ id, query, papers, consensus, matrix, notes, createdAt, updatedAt }` with a 30-day TTL, no `checkPasscode()`, no user scoping, no `GET /api/sessions` list route, and returns HTTP `200` with `{ warning }` instead of `503` when Redis is unconfigured.
   * *Resolution:* Keep `localStorage` as the immediate local index and offline fallback, add `schemaVersion: 1` + optional `title`/`tags`/`extensions` fields to `ResearchSession`, add `checkPasscode()` + standardized CORS headers, treat cloud persistence as explicit shareable snapshots (`?session=<id>` hydration) rather than silent global auto-sync, and verify `res.status === 201` / `data.success` before marking a session "Cloud Synced".

### 2. Typography, Stale Copy & Layout Fixes Identified

* **Inverted heading hierarchy & micro-labels:** `#workspace-title` (`<h1>`, L268) is `text-2xl md:text-3xl` while Tab 1's `<h2>` (`Scientific Synthesis`, L331) is `text-3xl`; `body` is `14.5px` while interactive labels drop to `10px`–`11px`. Standardize a monotonic `rem`/`clamp()` scale with `>=12px` interactive controls.
* **Feature naming & stale copy:** Replace ambiguous jargon ("Upload Folio", "Folio Ingestion Engine", "Dialectical Boundary Resolution", "Global Repository Ingestion") with plain terms ("Upload PDF", "Why Studies Disagree", "Paper Search Results"); fix `© MMXXIV` (L194, L733), `Welcome to Abstractify` casing (L386), `Semantic Scholar and OpenAlex` (L387, L604) to reflect the 12-source search, `Semantic Scholar Graph` in the recommend modal (L970), and the `colspan="5"` mismatch on a 6-column matrix table (`app.js:473`).
* **Canvas & hidden-tab sizing:** Replace fixed `h-[580px]` (`index.html:697`) and `setTimeout(..., 100)` resize workarounds (`app.js:173`) with `min-h`/`dvh` sizing and a `ResizeObserver` hook for `vis-network`, `leaflet`, and `pdf.js`.

### 3. Ideal Final Result

A single-DOM-ID, responsive workspace where header actions and tabs adapt cleanly across desktop, tablet, and `375px` mobile viewports with zero horizontal overflow or layout shift; retraction, multi-agent SSE, and cloud session endpoints degrade cleanly when unconfigured or offline; and a tiny `CustomEvent` + URL-parameter bridge (`?q=`, `?doi=`, `?session=`) supports Issue #38 and Issue #15 without bloating `app.js`.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * Consolidate the workspace header into a Primary Toolbar + responsive overflow drawer while keeping every existing `public/__tests__/` DOM ID unique and intact.
  * Tighten the editorial typography scale (`Playfair Display`, `Plus Jakarta Sans`, `JetBrains Mono`), unify CSS variables with Tailwind CDN, stack toasts, and replace stale jargon/dates/table colspans.
  * Fix mobile/tablet responsiveness (zero horizontal overflow at `375px` and `768px`) and add `ResizeObserver` support for hidden tab canvases (`vis-network`, `leaflet`, `pdf.js`).
  * Standardize CORS headers (`x-app-passcode`, `x-gemini-key`, `Authorization`) across `multi-query.ts`, `retraction-check.ts`, and `sessions.ts`.
  * Wire batched `/api/retraction-check`, opt-in `fetch()` SSE `/api/agent/multi-query` thought traces, and schema-aligned `/api/sessions` cloud snapshots via testable ES modules in `public/js/`.
  * Expose a minimal `CustomEvent` + URL parameter intake (`?q=`, `?doi=`, `?session=`) for Issue #38 and Issue #15.
* **Out-of-Scope Non-Goals:**
  * Introducing a frontend bundler, build step, TypeScript compilation for `public/`, or UI framework (React/Vue/Svelte).
  * Building the full Cascading Miller Columns UI (Issue #38) or Chrome Manifest v3 extension package (Issue #15) inside this workstream.
  * Adding multi-user accounts/OAuth or migrating away from `localStorage` as the primary local session list.

## Alternatives Weighed

1. **Pure HTML/CSS polish only vs. combined UI + 3 backend integrations + extension/canvas hooks** (raised by `egm-zoom-out` & `egm-implementation-readiness`):
   * *Trade-off:* Combining everything in one PR risks mixing layout regressions with async state bugs.
   * *Decision to weigh with user:* Keep the full scope in the roadmap, but execute it in 4 sequential, independently verifiable phases (Backend contracts -> Layout/Typography refactor -> Endpoint wiring -> Bridge hooks) rather than one monolithic edit.
2. **Duplicating buttons for mobile drawer vs. CSS/ARIA repositioning of single DOM nodes** (raised by `egm-structural` & `egm-inventive-catalyst`):
   * *Rejected:* Cloning `#theme-toggle`, `#sessions-btn`, etc. into a mobile drawer breaks `document.getElementById` and `public/__tests__/`. Keep one DOM node per ID.
3. **Auto-firing `multi-query.ts` on every search vs. explicit opt-in trigger** (raised by `egm-design`):
   * *Rejected:* Auto-firing 6+ LLM calls per search burns Gemini quotas and risks Netlify 10s–26s function timeouts. Gate behind an explicit "Deep Multi-Agent Synthesis" control.
4. **Native `EventSource` vs. `fetch()` `ReadableStream` SSE parser** (raised by `egm-codebase-details`, `egm-design`, `egm-implementation-readiness`):
   * *Rejected:* `EventSource` only supports `GET` and cannot pass `POST` bodies or `x-gemini-key` / `x-app-passcode` headers; `multi-query.ts` rejects `GET` with `405`.

## Key Decisions & Staging for Next Steps

* **Pending user decisions (from Goldfish critique):**
  1. Whether to split execution into sequential PRs (Phase 1+2 UI/CSS polish first, Phase 3 backend wiring second) vs. shipping all phases together.
  2. Whether `multi-query.ts` should be strictly opt-in ("Deep Multi-Agent Synthesis" button) to protect Gemini quota and avoid Netlify function timeouts.
  3. Whether `/api/sessions` should act as explicit shareable cloud snapshots (`?session=<id>` + `checkPasscode`) rather than silent background sync for all local sessions.
  4. Whether to include minimal `CustomEvent` + URL-param hooks now or defer Issue #38 / #15 hooks until those issues are actively built.
