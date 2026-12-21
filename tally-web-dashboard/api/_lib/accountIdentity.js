// A private Supabase login identifier is not a contact address. Only the admin
// API can mark an identity as WhatsApp-first. Always check its server link too.
export function whatsappAccount(user) {
    return !user?.is_anonymous && user?.app_metadata?.syncora_login === 'whatsapp' &&
        /^wa-[a-f0-9]{48}@login\.syncora\.invalid$/.test(user.email || '');
}

export function verifiedEmail(user) {
    return !!user?.email_confirmed_at && !user.is_anonymous && !!user.email &&
        !user.email.toLowerCase().endsWith('@login.syncora.invalid');
}
