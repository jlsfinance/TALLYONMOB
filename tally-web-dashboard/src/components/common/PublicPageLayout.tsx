import type { ReactNode } from 'react';
import { ExternalLink, ShieldCheck, type LucideIcon } from 'lucide-react';
import { getSearchPage } from '../../config/searchPages.mjs';
import SEO from './SEO';
import SafeLink from './SafeLink';
import SyncoraBrand from './SyncoraBrand';
import { APP_INFO, getPublicUrl } from '../../config/appInfo';
import './PublicPageLayout.css';

interface PublicPageLayoutProps {
    badge: string;
    title: string;
    description: string;
    canonicalPath: string;
    icon: LucideIcon;
    children: ReactNode;
    actions?: ReactNode;
}

const quickLinks = [
    { label: 'Product overview', to: '/product-overview' },
    { label: 'Pricing', to: '/pricing' },
    { label: 'Setup guide', to: '/guides/tallyprime-setup' },
    { label: 'WhatsApp automation', to: '/guides/tally-whatsapp-automation' },
    { label: 'Tally reports', to: '/guides/tally-reports-on-mobile' },
    { label: 'vs LiveKeeping', to: '/vs/livekeeping' },
    { label: 'vs Biz Analyst', to: '/vs/bizanalyst' },
    { label: 'For accountants', to: '/for-accountants' },
    { label: 'Trust Center', to: APP_INFO.trustCenterPath },
    { label: 'Privacy', to: APP_INFO.privacyPath },
    { label: 'Terms', to: APP_INFO.termsPath },
    { label: 'Support', to: APP_INFO.supportPath },
    { label: 'Contact', to: '/contact' },
];

export default function PublicPageLayout({
    badge,
    title,
    description,
    canonicalPath,
    icon: Icon,
    children,
    actions,
}: PublicPageLayoutProps) {
    const metadata = getSearchPage(canonicalPath);
    const links = canonicalPath.startsWith('/guides/')
        ? quickLinks.filter(link => !link.to.startsWith('/guides/')) : quickLinks;
    return (
        <div className="pf-page">
            <SEO
                title={metadata?.title || `${title} | ${APP_INFO.name}`}
                description={metadata?.description || description}
                canonical={getPublicUrl(canonicalPath)}
            />

            <header className="pf-header">
                <SafeLink to="/" className="pf-brand">
                    <SyncoraBrand theme="light" subtitle="TALLY ON MOBILE" iconSize={36} wordmarkHeight={17} />
                </SafeLink>
                <nav aria-label="Main navigation" className="pf-links">
                    <a href="/live-demo">Demo</a><a href="/download">Download</a>
                    <a href="/pricing">Pricing</a><a href="/support">Support</a><a href="/login">Sign in</a>
                </nav>
            </header>

            <div className="pf-main">
                <section className="pf-hero">
                    <div>
                        <span className="pf-kicker">
                            <Icon size={15} />
                            {badge}
                        </span>
                        <h1>{title}</h1>
                        <p>{description}</p>
                        {actions && <div className="pf-actions">{actions}</div>}
                    </div>
                    <div className="pf-hero-icon" aria-hidden="true">
                        <Icon size={38} />
                    </div>
                </section>

                <div className="pf-grid">
                    <main className="pf-column">{children}</main>

                    <aside className="pf-aside">
                        <div className="pf-card">
                            <p className="pf-aside-title">Need help fast?</p>
                            <a href={`mailto:${APP_INFO.supportEmail}`} className="pf-link-row">
                                <span>{APP_INFO.supportEmail}</span>
                                <ExternalLink size={14} />
                            </a>
                            <a href={`tel:${APP_INFO.supportPhone.replace(/\s+/g, '')}`} className="pf-link-row">
                                <span>{APP_INFO.supportPhone}</span>
                                <ExternalLink size={14} />
                            </a>
                            <p className="pf-meta">Support hours · {APP_INFO.supportHours}</p>
                        </div>

                        <div className="pf-card">
                            <p className="pf-aside-title">App identity</p>
                            <div className="pf-meta">
                                <small>Package</small>
                                <b>{APP_INFO.packageName}</b>
                            </div>
                            <div className="pf-meta">
                                <small>Policy refreshed</small>
                                <b>{APP_INFO.lastUpdated}</b>
                            </div>
                            <div className="pf-meta">
                                <ShieldCheck size={14} />
                                <b>{APP_INFO.name}</b>
                                Android app
                            </div>
                        </div>
                    </aside>
                </div>
            </div>

            <footer className="pf-footer">
                <p>
                    {APP_INFO.name} trust pages cover privacy, refunds, support, security posture, and account deletion handling.
                </p>
                <nav aria-label="Trust pages">
                    {links.map((link) => (
                        <SafeLink key={`${link.to}-footer`} to={link.to}>
                            {link.label}
                        </SafeLink>
                    ))}
                </nav>
            </footer>
        </div>
    );
}
