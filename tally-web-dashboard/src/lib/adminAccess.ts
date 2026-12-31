type UserLike = { id?: string | null } | null | undefined;

export function isAdminConsoleEnabled(): boolean {
    return String(import.meta.env.VITE_ENABLE_ADMIN_CONSOLE || 'true').trim().toLowerCase() !== 'false';
}

export function getAdminAccessMessage(user: UserLike): string {
    if (!isAdminConsoleEnabled()) {
        return 'Admin console is disabled in this environment.';
    }

    if (!user) {
        return 'Please sign in first.';
    }

    return 'This account does not have platform admin access.';
}
