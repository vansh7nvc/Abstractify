/**
 * Research Geography Map (Leaflet + OpenAlex Geolocation)
 * Issue #06: Queries OpenAlex institutional geolocation metadata and plots
 * interactive circle markers sized by publication count on a Leaflet map.
 */

export function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function countryCodeToFlag(countryCode) {
    if (!countryCode || typeof countryCode !== 'string') return '🌐';
    const code = countryCode.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return '🌐';
    return String.fromCodePoint(
        0x1f1e6 + (code.charCodeAt(0) - 65),
        0x1f1e6 + (code.charCodeAt(1) - 65),
    );
}

export function computeMarkerRadius(paperCount) {
    const count = Math.max(1, Number(paperCount) || 1);
    return Math.min(24, Math.max(6, count * 4));
}

export function aggregateInstitutionsFromWorks(works) {
    if (!Array.isArray(works)) return [];
    const byKey = new Map();

    for (const work of works) {
        const authorships = Array.isArray(work?.authorships) ? work.authorships : [];
        const seenInstForWork = new Set();
        const workTitle = work?.display_name || work?.title || 'Untitled';
        const workDoi = work?.doi ? String(work.doi).replace(/^https?:\/\/doi\.org\//i, '') : null;

        for (const auth of authorships) {
            const authorName = auth?.author?.display_name || auth?.raw_author_name || '';
            const institutions = Array.isArray(auth?.institutions) ? auth.institutions : [];

            for (const inst of institutions) {
                const name = inst?.display_name;
                const lat = Number(inst?.geo?.latitude);
                const lng = Number(inst?.geo?.longitude);
                if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

                const key = `${name.toLowerCase()}|${lat.toFixed(2)}|${lng.toFixed(2)}`;
                let entry = byKey.get(key);
                if (!entry) {
                    entry = {
                        name,
                        countryCode: inst?.country_code || '',
                        latitude: lat,
                        longitude: lng,
                        paperCount: 0,
                        authors: new Set(),
                        papers: [],
                    };
                    byKey.set(key, entry);
                }

                if (!seenInstForWork.has(key)) {
                    entry.paperCount += 1;
                    seenInstForWork.add(key);
                    if (entry.papers.length < 5) {
                        entry.papers.push({ title: workTitle, doi: workDoi });
                    }
                }

                if (authorName && entry.authors.size < 6) {
                    entry.authors.add(authorName);
                }
            }
        }
    }

    return Array.from(byKey.values())
        .map((e) => ({
            ...e,
            authors: Array.from(e.authors),
        }))
        .sort((a, b) => b.paperCount - a.paperCount);
}

export async function fetchOpenAlexInstitutions(query, fetchFn = fetch) {
    if (!query || !query.trim()) return [];
    const url =
        `https://api.openalex.org/works?search=${encodeURIComponent(query.trim())}` +
        `&per_page=25&select=id,display_name,doi,publication_year,authorships`;

    try {
        const res = await fetchFn(url);
        if (!res.ok) return [];
        const data = await res.json();
        return aggregateInstitutionsFromWorks(data?.results || []);
    } catch {
        return [];
    }
}

export function buildInstitutionPopupHtml(inst) {
    const flag = countryCodeToFlag(inst.countryCode);
    const authorsList =
        Array.isArray(inst.authors) && inst.authors.length > 0
            ? `<div class="text-[11px] text-slate-300 mt-1"><strong>Authors:</strong> ${escapeHtml(inst.authors.slice(0, 3).join(', '))}</div>`
            : '';
    const papersList =
        Array.isArray(inst.papers) && inst.papers.length > 0
            ? `<ul class="mt-1.5 space-y-1 text-[11px]">${inst.papers
                  .slice(0, 3)
                  .map((p) => {
                      const title = escapeHtml(p.title);
                      return p.doi
                          ? `<li><a href="https://doi.org/${encodeURIComponent(p.doi)}" target="_blank" rel="noopener" class="text-sky-400 hover:underline">${title}</a></li>`
                          : `<li>${title}</li>`;
                  })
                  .join('')}</ul>`
            : '';

    return `
        <div class="research-map-popup" style="min-width:200px;max-width:280px;">
            <div style="font-weight:700;font-size:13px;">${flag} ${escapeHtml(inst.name)}</div>
            <div style="font-size:11px;margin-top:2px;opacity:0.85;">${inst.paperCount} active publication${inst.paperCount === 1 ? '' : 's'}</div>
            ${authorsList}
            ${papersList}
        </div>
    `;
}

export function attachMapResizeObserver(containerEl, map, options = {}) {
    if (!containerEl || !map || typeof ResizeObserver === 'undefined') {
        return () => {};
    }

    const debounceMs = Number.isFinite(options.debounceMs) ? options.debounceMs : 80;
    let timer = null;
    let lastWidth = 0;
    let lastHeight = 0;

    const triggerInvalidate = () => {
        if (typeof map.invalidateSize === 'function') {
            map.invalidateSize();
        }
    };

    const observer = new ResizeObserver((entries) => {
        const entry = entries && entries[0];
        const rect = entry?.contentRect || containerEl.getBoundingClientRect?.() || { width: 0, height: 0 };
        const width = Math.round(rect.width || 0);
        const height = Math.round(rect.height || 0);
        if (width <= 0 || height <= 0) return;
        if (width === lastWidth && height === lastHeight) return;
        lastWidth = width;
        lastHeight = height;

        if (debounceMs <= 0) {
            triggerInvalidate();
            return;
        }
        if (timer) clearTimeout(timer);
        timer = setTimeout(triggerInvalidate, debounceMs);
    });

    observer.observe(containerEl);

    return () => {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        observer.disconnect();
    };
}

export function renderResearchMap(containerEl, institutions, existingState = null, leafletLib = null) {
    const L = leafletLib || (typeof window !== 'undefined' ? window.L : null);
    if (!containerEl || !L) return existingState;

    let state = existingState;
    if (!state || !state.map) {
        containerEl.innerHTML = '';
        const map = L.map(containerEl, {
            center: [20, 0],
            zoom: 2,
            worldCopyJump: true,
        });
        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; OpenStreetMap &copy; CARTO',
            subdomains: 'abcd',
            maxZoom: 18,
        }).addTo(map);
        const layerGroup = L.layerGroup().addTo(map);
        const resizeObserverCleanup = attachMapResizeObserver(containerEl, map);
        state = { map, layerGroup, resizeObserverCleanup };
    } else {
        state.layerGroup.clearLayers();
        state.map.setView([20, 0], 2);
        if (!state.resizeObserverCleanup) {
            state.resizeObserverCleanup = attachMapResizeObserver(containerEl, state.map);
        }
    }

    for (const inst of institutions) {
        const marker = L.circleMarker([inst.latitude, inst.longitude], {
            radius: computeMarkerRadius(inst.paperCount),
            color: '#38bdf8',
            fillColor: '#0284c7',
            fillOpacity: 0.72,
            weight: 1.5,
        });
        marker.bindPopup(buildInstitutionPopupHtml(inst));
        marker.addTo(state.layerGroup);
    }

    return state;
}
