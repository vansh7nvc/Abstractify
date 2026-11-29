/**
 * Research Trend Timeline (Chart.js + OpenAlex API)
 * Issue #17: Queries OpenAlex group_by=publication_year and renders an
 * interactive line chart with optional topic comparison overlay.
 */

export function parseOpenAlexYearGroups(groupBy, minYear = 1995) {
    if (!Array.isArray(groupBy)) return [];
    const maxYear = new Date().getFullYear() + 1;
    return groupBy
        .map((entry) => ({
            year: parseInt(String(entry?.key || ''), 10),
            count: Number(entry?.count) || 0,
        }))
        .filter((d) => !isNaN(d.year) && d.year >= minYear && d.year <= maxYear)
        .sort((a, b) => a.year - b.year);
}

export async function fetchPublicationTrends(query, fetchFn = fetch) {
    if (!query || !query.trim()) return [];
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query.trim())}&group_by=publication_year`;

    try {
        const res = await fetchFn(url);
        if (!res.ok) return [];
        const data = await res.json();
        return parseOpenAlexYearGroups(data?.group_by || []);
    } catch {
        return [];
    }
}

export function buildTrendChartConfig(
    primaryLabel,
    primaryData,
    compareLabel = null,
    compareData = null,
    isDark = false,
) {
    const yearSet = new Set(primaryData.map((d) => d.year));
    if (Array.isArray(compareData)) {
        compareData.forEach((d) => yearSet.add(d.year));
    }
    const labels = Array.from(yearSet).sort((a, b) => a - b);

    const primaryMap = new Map(primaryData.map((d) => [d.year, d.count]));
    const datasets = [
        {
            label: primaryLabel || 'Primary Topic',
            data: labels.map((y) => primaryMap.get(y) || 0),
            borderColor: isDark ? '#38bdf8' : '#002147',
            backgroundColor: isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(0, 33, 71, 0.12)',
            fill: true,
            tension: 0.35,
            pointRadius: 3,
            pointHoverRadius: 5,
        },
    ];

    if (compareLabel && Array.isArray(compareData) && compareData.length > 0) {
        const compareMap = new Map(compareData.map((d) => [d.year, d.count]));
        datasets.push({
            label: compareLabel,
            data: labels.map((y) => compareMap.get(y) || 0),
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.1)',
            fill: false,
            borderDash: [5, 4],
            tension: 0.35,
            pointRadius: 3,
        });
    }

    const gridColor = isDark ? 'rgba(148, 163, 184, 0.15)' : 'rgba(100, 116, 139, 0.15)';
    const textColor = isDark ? '#cbd5e1' : '#475569';

    return {
        type: 'line',
        data: { labels: labels.map(String), datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { labels: { color: textColor } },
                tooltip: {
                    callbacks: {
                        label: (ctx) =>
                            `${ctx.dataset.label}: Year ${ctx.label}: ${Number(ctx.parsed.y).toLocaleString()} papers published`,
                    },
                },
            },
            scales: {
                x: {
                    ticks: { color: textColor },
                    grid: { color: gridColor },
                },
                y: {
                    beginAtZero: true,
                    ticks: { color: textColor },
                    grid: { color: gridColor },
                },
            },
        },
    };
}

export function renderTrendTimeline(
    canvasEl,
    primaryLabel,
    primaryData,
    compareLabel = null,
    compareData = null,
    existingChart = null,
    ChartLib = null,
) {
    const ChartCtor = ChartLib || (typeof window !== 'undefined' ? window.Chart : null);
    if (!canvasEl || !ChartCtor) return existingChart;

    if (existingChart && typeof existingChart.destroy === 'function') {
        existingChart.destroy();
    }

    const isDark =
        typeof document !== 'undefined' &&
        document.documentElement.classList.contains('dark');
    const config = buildTrendChartConfig(primaryLabel, primaryData, compareLabel, compareData, isDark);
    const ctx = typeof canvasEl.getContext === 'function' ? canvasEl.getContext('2d') : canvasEl;
    return new ChartCtor(ctx, config);
}
