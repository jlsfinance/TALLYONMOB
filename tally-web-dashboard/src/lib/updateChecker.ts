import { APP_INFO } from '@/config/appInfo';

export interface UpdateInfo {
    available: boolean;
    latestVersion: string;
    currentVersion: string;
    downloadUrl: string;
    releaseNotes: string;
    publishedAt: string;
}

export interface SyncedCompany {
    connector_version?: string | null;
    last_sync_at?: string | null;
}

const parts = (version: string) =>
    version.replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);

/** True when `version` is strictly older than `than` (numeric compare, "3.2.9" < "3.2.10"). */
export function isOlderVersion(version: string, than: string): boolean {
    const a = parts(version);
    const b = parts(than);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = a[i] || 0;
        const y = b[i] || 0;
        if (x !== y) return x < y;
    }
    return false;
}

/**
 * The connector stamps companies.connector_version on every finished sync, so the card
 * shows only to users whose last sync came from a build older than the current release.
 * A sync without a version means a connector older than the first one that reports it,
 * so it counts as older too. A user with no completed sync has nothing to upgrade.
 */
export async function checkForUpdate(companies: SyncedCompany[], signal?: AbortSignal): Promise<UpdateInfo | null> {
    const synced = (companies || []).filter(c => c.last_sync_at);
    // Pilot updates use a signed manifest checked by the enrolled Windows client.
    if (APP_INFO.oraclePilot) return null;
    if (synced.length === 0) return null;

    const unknown = '0.0.0';
    const versions = synced.map(c =>
        c.connector_version ? String(c.connector_version).replace(/^v/i, '') : unknown);
    const oldest = versions.reduce((min, v) => (isOlderVersion(v, min) ? v : min), versions[0]);
    const response = await fetch(APP_INFO.pcDownloadUrl + '?format=json', { signal });
    if (!response.ok) return null;
    const release = await response.json();
    if (typeof release.version !== 'string' ||
        !/^\d+(?:\.\d+){2,3}$/.test(release.version) ||
        !isOlderVersion(oldest, release.version)) return null;

    return {
        available: true,
        latestVersion: release.version,
        currentVersion: oldest === unknown ? 'an older connector' : `v${oldest}`,
        downloadUrl: APP_INFO.pcDownloadUrl,
        releaseNotes: '',
        publishedAt: typeof release.publishedAt === 'string' ? release.publishedAt : '',
    };
}
