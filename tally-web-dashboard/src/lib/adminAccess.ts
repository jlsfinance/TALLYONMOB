import { sha256 } from 'js-sha256';

type MetadataRecord = Record<string, unknown> | null | undefined;

type UserLike = {
    email?: string | null;
    role?: string | null;
    app_metadata?: MetadataRecord;
    user_metadata?: MetadataRecord;
    metadata?: MetadataRecord;
} | null | undefined;

// The database must independently enforce this restriction through RLS.
const ADMIN_EMAIL_HASH = '96923fa5bb20ec021edad9da88e71d702a01f487e94b4c9b887b26def3f075d2';

export function isAdminConsoleEnabled(): boolean {
    return String(import.meta.env.VITE_ENABLE_ADMIN_CONSOLE || 'true').trim().toLowerCase() !== 'false';
}

export function hasAdminAccess(user: UserLike): boolean {
    return sha256(String(user?.email || '').trim().toLowerCase()) === ADMIN_EMAIL_HASH;
}

export function getAdminAccessMessage(user: UserLike): string {
    if (!isAdminConsoleEnabled()) {
        return 'Admin console is disabled in this environment.';
    }

    if (!user) {
        return 'Please sign in first.';
    }

    return 'This account is not allowlisted for admin access.';
}
