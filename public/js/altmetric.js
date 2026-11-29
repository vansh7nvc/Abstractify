/**
 * Altmetric Attention Badges & Social Impact Score
 * Issue #07: Fetches Altmetric attention metrics for DOIs, renders score
 * pills with hover breakdown tooltips, and supports sorting by Buzz Score.
 */

const ALTMETRIC_CACHE_PREFIX = 'altmetric_doi_';

export async function fetchAltmetricScore(doi, fetchFn = fetch) {
    if (!doi || typeof doi !== 'string' || !doi.trim()) return null;
    const cleanDoi = doi.trim();
    const cacheKey = ALTMETRIC_CACHE_PREFIX + cleanDoi.toLowerCase();

    try {
        const cached = sessionStorage.getItem(cacheKey);
        if (cached) return JSON.parse(cached);
    } catch {
        // Ignore sessionStorage errors
    }

    try {
        const res = await fetchFn(`https://api.altmetric.com/v1/doi/${encodeURIComponent(cleanDoi)}`);
        if (!res.ok) return null;
        const data = await res.json();
        const score = Number(data?.score) || 0;
        if (score <= 0) return null;

        const normalized = {
            score: Math.round(score * 10) / 10,
            newsCount: Number(data?.cited_by_msm_count) || 0,
            tweetsCount: Number(data?.cited_by_tweeters_count) || 0,
            wikipediaCount: Number(data?.cited_by_wikipedia_count) || 0,
            postsCount: Number(data?.cited_by_posts_count) || 0,
            detailsUrl: data?.details_url || null,
        };
        try {
            sessionStorage.setItem(cacheKey, JSON.stringify(normalized));
        } catch {
            // Ignore quota errors
        }
        return normalized;
    } catch {
        return null;
    }
}

export function formatAltmetricTooltip(metrics) {
    if (!metrics) return '';
    return [
        `Altmetric Buzz Score: ${metrics.score}`,
        `News Outlets: ${metrics.newsCount}`,
        `Tweets/X Posts: ${metrics.tweetsCount}`,
        `Wikipedia References: ${metrics.wikipediaCount}`,
        `Total Posts: ${metrics.postsCount}`,
    ].join(' | ');
}

export function applyAltmetricToCard(paper, card, metrics) {
    if (!paper || !card || !metrics || !(metrics.score > 0)) return;
    paper.altmetricScore = metrics.score;

    const metaContainer = card.querySelector('.paper-meta-pills');
    if (!metaContainer || metaContainer.querySelector('.altmetric-badge')) return;

    const dot = document.createElement('span');
    dot.className = 'text-secondary-muted';
    dot.textContent = '•';

    const badge = document.createElement('span');
    badge.className = 'altmetric-badge';
    badge.title = formatAltmetricTooltip(metrics);
    badge.innerHTML = `<span class="altmetric-donut" aria-hidden="true"></span><span>Buzz ${Math.round(metrics.score)}</span>`;

    metaContainer.appendChild(dot);
    metaContainer.appendChild(badge);
}

export async function verifyPaperAltmetric(paper, card, fetchFn = fetch) {
    if (!paper || !paper.doi || !card) return null;
    const metrics = await fetchAltmetricScore(paper.doi, fetchFn);
    if (metrics) {
        applyAltmetricToCard(paper, card, metrics);
    }
    return metrics;
}

export function sortPapersByCriteria(papers, criteria) {
    if (!Array.isArray(papers)) return [];
    const copy = [...papers];
    if (criteria === 'altmetric') {
        return copy.sort((a, b) => (b.altmetricScore || 0) - (a.altmetricScore || 0));
    }
    if (criteria === 'citations') {
        return copy.sort((a, b) => (b.citations || 0) - (a.citations || 0));
    }
    if (criteria === 'year') {
        return copy.sort((a, b) => (b.year || 0) - (a.year || 0));
    }
    return copy;
}
