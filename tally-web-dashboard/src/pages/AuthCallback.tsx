import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { PARTY_MOBILE_NUMBERS_NEXT, PARTY_MOBILE_NUMBERS_OAUTH_KEY, PARTY_MOBILE_NUMBERS_PATH } from '@/lib/partyMobileNumbersNavigation';

export default function AuthCallback() {
    const navigate = useNavigate();

    useEffect(() => {
        let cancelled = false;
        const returnToPartyNumbers = sessionStorage.getItem(PARTY_MOBILE_NUMBERS_OAUTH_KEY) === '1';
        const loginPath = returnToPartyNumbers ? `/login${PARTY_MOBILE_NUMBERS_NEXT}` : '/login';
        const handleCallback = async () => {
            try {
                // Get the session from the URL hash
                const { data: { user }, error } = await supabase.auth.getUser();
                if (cancelled) return;
                sessionStorage.removeItem(PARTY_MOBILE_NUMBERS_OAUTH_KEY);

                if (error) {
                    console.error('Auth callback error:', error);
                    navigate(loginPath);
                    return;
                }

                if (user) {
                    navigate(returnToPartyNumbers ? PARTY_MOBILE_NUMBERS_PATH : '/', { replace: returnToPartyNumbers });
                } else {
                    // No session, redirect to login
                    navigate(loginPath);
                }
            } catch (error) {
                if (cancelled) return;
                sessionStorage.removeItem(PARTY_MOBILE_NUMBERS_OAUTH_KEY);
                console.error('Auth callback error:', error);
                navigate(loginPath);
            }
        };

        handleCallback();
        return () => { cancelled = true; };
    }, [navigate]);

    return (
        <div className="min-h-screen bg-[var(--surface)] flex items-center justify-center">
            <div className="text-center">
                <div className="w-16 h-16 border-4 border-[var(--primary)] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                <p className="text-[var(--on-surface)] font-medium">Authenticating...</p>
                <p className="text-[var(--text-muted)] text-sm mt-2">Please wait while we verify your identity.</p>
            </div>
        </div>
    );
}
