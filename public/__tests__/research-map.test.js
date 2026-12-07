import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    countryCodeToFlag,
    computeMarkerRadius,
    aggregateInstitutionsFromWorks,
    fetchOpenAlexInstitutions,
    buildInstitutionPopupHtml,
    renderResearchMap,
    attachMapResizeObserver,
} from '../js/research-map.js';

describe('Research Geography Map (Issue #06)', () => {
    it('countryCodeToFlag converts ISO codes to flag emojis and falls back cleanly', () => {
        expect(countryCodeToFlag('US')).toBe('🇺🇸');
        expect(countryCodeToFlag('gb')).toBe('🇬🇧');
        expect(countryCodeToFlag('')).toBe('🌐');
        expect(countryCodeToFlag('INVALID')).toBe('🌐');
    });

    it('computeMarkerRadius scales with paper count within [6, 24]', () => {
        expect(computeMarkerRadius(1)).toBe(6);
        expect(computeMarkerRadius(3)).toBe(12);
        expect(computeMarkerRadius(20)).toBe(24);
    });

    it('aggregateInstitutionsFromWorks groups institutions, counts papers, and collects authors', () => {
        const works = [
            {
                display_name: 'Paper A',
                doi: 'https://doi.org/10.1000/a',
                authorships: [
                    {
                        author: { display_name: 'Alice' },
                        institutions: [
                            {
                                display_name: 'Stanford University',
                                country_code: 'US',
                                geo: { latitude: 37.4275, longitude: -122.1697 },
                            },
                        ],
                    },
                    {
                        author: { display_name: 'Bob' },
                        institutions: [
                            {
                                display_name: 'Stanford University',
                                country_code: 'US',
                                geo: { latitude: 37.4275, longitude: -122.1697 },
                            },
                        ],
                    },
                ],
            },
            {
                display_name: 'Paper B',
                authorships: [
                    {
                        author: { display_name: 'Carol' },
                        institutions: [
                            {
                                display_name: 'Stanford University',
                                country_code: 'US',
                                geo: { latitude: 37.4275, longitude: -122.1697 },
                            },
                            {
                                display_name: 'University of Oxford',
                                country_code: 'GB',
                                geo: { latitude: 51.7548, longitude: -1.2544 },
                            },
                        ],
                    },
                ],
            },
        ];

        const insts = aggregateInstitutionsFromWorks(works);
        expect(insts).toHaveLength(2);
        expect(insts[0].name).toBe('Stanford University');
        expect(insts[0].paperCount).toBe(2);
        expect(insts[0].authors).toEqual(['Alice', 'Bob', 'Carol']);
        expect(insts[1].name).toBe('University of Oxford');
        expect(insts[1].paperCount).toBe(1);
    });

    it('fetchOpenAlexInstitutions queries OpenAlex and handles errors', async () => {
        expect(await fetchOpenAlexInstitutions('  ')).toEqual([]);

        const mockFetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                results: [
                    {
                        display_name: 'Test Paper',
                        authorships: [
                            {
                                author: { display_name: 'Dr. X' },
                                institutions: [
                                    {
                                        display_name: 'MIT',
                                        country_code: 'US',
                                        geo: { latitude: 42.3601, longitude: -71.0942 },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            }),
        });
        const insts = await fetchOpenAlexInstitutions('transformers', mockFetch);
        expect(insts).toHaveLength(1);
        expect(insts[0].name).toBe('MIT');

        const errFetch = vi.fn().mockRejectedValueOnce(new Error('Network fail'));
        expect(await fetchOpenAlexInstitutions('transformers', errFetch)).toEqual([]);
    });

    it('buildInstitutionPopupHtml escapes HTML and renders institution details', () => {
        const html = buildInstitutionPopupHtml({
            name: 'MIT <Lab>',
            countryCode: 'US',
            paperCount: 3,
            authors: ['Alice', 'Bob'],
            papers: [{ title: 'Attention <Paper>', doi: '10.1000/1' }],
        });
        expect(html).toContain('MIT &lt;Lab&gt;');
        expect(html).toContain('3 active publications');
        expect(html).toContain('https://doi.org/10.1000%2F1');
    });

    it('renderResearchMap initializes Leaflet map and resets markers on subsequent searches', () => {
        document.body.innerHTML = '<div id="research-map-container"></div>';
        const container = document.getElementById('research-map-container');

        const markerMock = { bindPopup: vi.fn().mockReturnThis(), addTo: vi.fn().mockReturnThis() };
        const layerGroupMock = { addTo: vi.fn().mockReturnThis(), clearLayers: vi.fn() };
        const mapMock = { setView: vi.fn() };
        const fakeL = {
            map: vi.fn(() => mapMock),
            tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
            layerGroup: vi.fn(() => layerGroupMock),
            circleMarker: vi.fn(() => markerMock),
        };

        const state1 = renderResearchMap(
            container,
            [
                {
                    name: 'MIT',
                    countryCode: 'US',
                    latitude: 42.36,
                    longitude: -71.09,
                    paperCount: 2,
                    authors: ['Alice'],
                    papers: [],
                },
            ],
            null,
            fakeL,
        );

        expect(fakeL.map).toHaveBeenCalledTimes(1);
        expect(fakeL.circleMarker).toHaveBeenCalledTimes(1);
        expect(markerMock.bindPopup).toHaveBeenCalledTimes(1);

        renderResearchMap(container, [], state1, fakeL);
        expect(layerGroupMock.clearLayers).toHaveBeenCalledTimes(1);
        expect(mapMock.setView).toHaveBeenCalledWith([20, 0], 2);
    });

    const originalResizeObserver = globalThis.ResizeObserver;

    afterEach(() => {
        globalThis.ResizeObserver = originalResizeObserver;
    });

    it('attachMapResizeObserver calls map.invalidateSize on non-zero resize and disconnects cleanly', () => {
        let observerCallback = null;
        const observeSpy = vi.fn();
        const disconnectSpy = vi.fn();

        globalThis.ResizeObserver = class MockResizeObserver {
            constructor(cb) {
                observerCallback = cb;
            }
            observe = observeSpy;
            disconnect = disconnectSpy;
        };

        const container = document.createElement('div');
        const mapMock = { invalidateSize: vi.fn() };
        const cleanup = attachMapResizeObserver(container, mapMock, { debounceMs: 0 });

        expect(observeSpy).toHaveBeenCalledWith(container);

        // Zero dimensions should be ignored
        observerCallback([{ contentRect: { width: 0, height: 0 } }]);
        expect(mapMock.invalidateSize).not.toHaveBeenCalled();

        // Non-zero dimensions trigger invalidateSize
        observerCallback([{ contentRect: { width: 640, height: 360 } }]);
        expect(mapMock.invalidateSize).toHaveBeenCalledTimes(1);

        // Duplicate dimensions do not re-trigger
        observerCallback([{ contentRect: { width: 640, height: 360 } }]);
        expect(mapMock.invalidateSize).toHaveBeenCalledTimes(1);

        cleanup();
        expect(disconnectSpy).toHaveBeenCalledTimes(1);
    });
});
