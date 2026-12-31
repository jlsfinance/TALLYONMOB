import { useLicenseGate } from '@/contexts/LicenseGateContext';
import { Link } from 'react-router-dom';

const tone: Record<string, string> = {
    active: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20',
    trial: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    expired: 'bg-red-500/10 text-red-600 border-red-500/20',
    suspended: 'bg-amber-500/10 text-amber-600 border-amber-500/20',
    blocked: 'bg-red-500/10 text-red-600 border-red-500/20',
    none: 'bg-slate-500/10 text-slate-500 border-slate-500/20',
};

export default function LicenseBadge({ compact = false }: { compact?: boolean }) {
    const { license, isLoading, licenseError } = useLicenseGate();
    if (isLoading) return null;
    if (licenseError) {
        return (
            <Link
                to="/subscription"
                title={licenseError}
                className={compact ? 'license-badge-compact license-badge-compact--suspended' : 'text-xs text-amber-600'}
            >
                {compact ? 'Pending' : 'Verification pending'}
            </Link>
        );
    }

    const expired = license.status === 'expired' || (license.status === 'active' && license.daysLeft <= 0 && !!license.expiryDate);
    const label = license.status === 'none' ? 'No license'
        : expired ? `${license.planName} · expired`
        : !license.expiryDate ? `${license.planName} · no expiry`
        : `${license.planName} · ${license.daysLeft}d left`;
    const title = license.expiryDate
        ? `${license.planName} (${license.status}) — expires ${new Date(license.expiryDate).toLocaleDateString('en-IN')}`
        : `${license.planName} (${license.status}) — no expiry date`;

    if (compact) {
        const statusKey = license.status === 'none' ? 'none'
            : expired || license.status === 'blocked' ? 'expired'
            : license.status === 'suspended' ? 'suspended'
            : license.status === 'trial' ? 'trial'
            : 'active';
        const short = license.status === 'none' ? 'Free'
            : expired ? 'Expired'
            : !license.expiryDate ? 'Active'
            : license.status === 'trial' ? `Trial · ${license.daysLeft}d`
            : `${license.daysLeft}d left`;
        return (
            <>
                <Link
                    to="/subscription"
                    title={`${title} · View plans`}
                    className={`license-badge-compact license-badge-compact--${statusKey}`}
                >
                    <span className="license-badge-compact__dot" aria-hidden="true" />
                    <span>{short}</span>
                </Link>
                {license.linkedSerials && (
                    <span style={{display:'block',marginTop:4,fontSize:10,lineHeight:'14px',color:'var(--text-muted)',overflowWrap:'anywhere',fontVariantNumeric:'tabular-nums'}}>
                        Tally Serial · {license.linkedSerials}
                    </span>
                )}
            </>
        );
    }

    return (
        <Link to="/subscription" title={`${title} · View plans`} className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-bold whitespace-nowrap ${tone[expired ? 'expired' : license.status] || tone.none}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {label}
        </Link>
    );
}
