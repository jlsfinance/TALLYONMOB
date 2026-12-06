const repository = 'jlsfinance/TALLYONMOB';
const releasesUrl = 'https://api.github.com/repos/' + repository + '/releases?per_page=30';
const publicReleases = 'https://github.com/' + repository + '/releases';

function releaseInfo(version, publishedAt = '') {
    return {
        version,
        downloadUrl: publicReleases + '/download/v' + version + '/SyncoraConnector-Setup-' + version + '.exe',
        publishedAt,
    };
}

function compareVersions(left, right) {
    const a = left.split('.').map(Number);
    const b = right.split('.').map(Number);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const difference = (a[i] || 0) - (b[i] || 0);
        if (difference) return difference;
    }
    return 0;
}

export function selectWindowsRelease(releases) {
    let latest = null;
    for (const release of releases) {
        const version = /^v(\d{1,8}(?:\.\d{1,8}){2,3})$/.exec(release.tag_name || '')?.[1];
        if (release.draft || release.prerelease || !version) continue;

        const candidate = releaseInfo(version, release.published_at);
        const assetName = 'SyncoraConnector-Setup-' + version + '.exe';
        const asset = release.assets?.find(item => item.name === assetName && item.state === 'uploaded' &&
            item.size > 0 && item.browser_download_url === candidate.downloadUrl);
        if (asset && (!latest || compareVersions(version, latest.version) > 0)) latest = candidate;
    }
    return latest;
}

// Keep the previous public installer usable when GitHub is briefly unreachable.
const fallback = releaseInfo('3.2.46');

export default async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        return res.status(405).end();
    }

    let latest = null;
    try {
        const response = await fetch(releasesUrl, {
            headers: {
                Accept: 'application/vnd.github+json',
                'User-Agent': 'Syncora-Windows-Download',
            },
            signal: AbortSignal.timeout(3500),
        });
        if (response.ok) {
            const releases = await response.json();
            if (Array.isArray(releases)) latest = selectWindowsRelease(releases);
        }
    } catch {
        // The previous stable release remains available.
    }

    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=' + (latest ? '300' : '60'));
    const release = latest && compareVersions(latest.version, fallback.version) >= 0 ? latest : fallback;
    if (req.query?.format === 'json') {
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (req.method === 'HEAD') return res.status(200).end();
        return res.status(200).json(release);
    }

    res.setHeader('Location', release.downloadUrl);
    return res.status(307).end();
}
