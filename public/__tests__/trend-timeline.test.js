import { describe, it, expect, vi } from 'vitest';
import {
    parseOpenAlexYearGroups,
    fetchPublicationTrends,
    buildTrendChartConfig,
    renderTrendTimeline,
} from '../js/trend-timeline.js';

describe('Research Trend Timeline (Issue #17)', () => {
    it('parseOpenAlexYearGroups filters invalid years and sorts chronologically', () => {
        const parsed = parseOpenAlexYearGroups([
            { key: '2024', count: 1420 },
            { key: '1850', count: 2 },
            { key: '2020', count: 890 },
            { key: 'invalid', count: 5 },
        ]);
        expect(parsed).toEqual([
            { year: 2020, count: 890 },
            { year: 2024, count: 1420 },
        ]);
    });

    it('fetchPublicationTrends queries OpenAlex group_by=publication_year and handles errors', async () => {
        expect(await fetchPublicationTrends('  ')).toEqual([]);

        const mockFetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                group_by: [
                    { key: '2023', count: 500 },
                    { key: '2022', count: 320 },
                ],
            }),
        });
        const trends = await fetchPublicationTrends('transformer', mockFetch);
        expect(trends).toEqual([
            { year: 2022, count: 320 },
            { year: 2023, count: 500 },
        ]);

        expect(
            await fetchPublicationTrends('err', vi.fn().mockRejectedValueOnce(new Error('Down'))),
        ).toEqual([]);
    });

    it('buildTrendChartConfig builds single and comparison topic datasets', () => {
        const cfg = buildTrendChartConfig(
            'CRISPR',
            [
                { year: 2022, count: 100 },
                { year: 2023, count: 150 },
            ],
            'Prime Editing',
            [{ year: 2023, count: 60 }],
            true,
        );
        expect(cfg.type).toBe('line');
        expect(cfg.data.labels).toEqual(['2022', '2023']);
        expect(cfg.data.datasets).toHaveLength(2);
        expect(cfg.data.datasets[1].data).toEqual([0, 60]);
    });

    it('renderTrendTimeline destroys previous chart and initializes Chart.js', () => {
        const oldChart = { destroy: vi.fn() };
        const fakeChartInstance = { id: 'chart-2' };
        const FakeChart = vi.fn(function () {
            return fakeChartInstance;
        });
        const canvas = { getContext: vi.fn(() => ({})) };

        const next = renderTrendTimeline(
            canvas,
            'AI',
            [{ year: 2024, count: 900 }],
            null,
            null,
            oldChart,
            FakeChart,
        );

        expect(oldChart.destroy).toHaveBeenCalledTimes(1);
        expect(FakeChart).toHaveBeenCalledTimes(1);
        expect(next).toBe(fakeChartInstance);
    });
});
