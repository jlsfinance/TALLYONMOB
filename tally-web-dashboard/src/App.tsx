import StaffInvitation from './StaffInvitation';
import AccountVerification from './components/shared/AccountVerification';
import VoucherFab from './components/VoucherFab';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { lazy, Suspense, useEffect } from 'react';
import toast, { Toaster } from 'react-hot-toast';
import { QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LicenseGateProvider } from './contexts/LicenseGateContext';
import { FYProvider } from './contexts/FYContext';
import ReadOnlyBanner from './components/ReadOnlyBanner';
import SubscriptionGate from './components/SubscriptionGate';
import { supabase } from './lib/supabase';
import { Capacitor } from '@capacitor/core';
import { initActivityTracker, destroyActivityTracker } from './lib/activityTracker';
import { ThemeProvider } from './contexts/ThemeContext';
import { SearchMetadata } from './components/common/SEO';
import AppLayout from './components/layout/AppLayout';
import { isAdminConsoleEnabled } from './lib/adminAccess';
import './App.css';
import './native-skeleton.css';
import { LanguageProvider } from './contexts/LanguageContext';
import { queryClient } from './lib/queryClient';
import { getPartyMobileNumbersDestination, PARTY_MOBILE_NUMBERS_NEXT, PARTY_MOBILE_NUMBERS_PATH } from './lib/partyMobileNumbersNavigation';

function stringifyLazyError(value: unknown): string {
    if (value instanceof Error) {
        return value.message;
    }

    try {
        return String(value);
    } catch (_) {
        try {
            return JSON.stringify(value);
        } catch (_) {
            return Object.prototype.toString.call(value);
        }
    }
}

function isRenderableComponent(candidate: unknown): boolean {
    if (typeof candidate === 'function') return true;

    if (typeof candidate === 'object' && candidate !== null) {
        const marker = (candidate as { $$typeof?: unknown }).$$typeof;
        return typeof marker === 'symbol';
    }

    return false;
}

function lazyPage<TModule extends { default: unknown }>(
    pageName: string,
    loader: () => Promise<TModule>
) {
    return lazy(async () => {
        try {
            const mod = await loader();
            if (!mod || !("default" in mod)) {
                throw new Error('Missing default export');
            }

            if (!isRenderableComponent(mod.default)) {
                throw new Error('Default export is not a valid React component');
            }

            return mod as any;
        } catch (error) {
            const detail = stringifyLazyError(error);
            throw new Error(`[LazyPage:${pageName}] ${detail}`);
        }
    });
}

const NativeIntroPage = lazyPage('NativeIntroPage', () => import('./pages/NativeIntroPage'));
const LoginPage = lazyPage('LoginPage', () => import('./pages/LoginPage'));
const SelectCompanyPage = lazyPage('SelectCompanyPage', () => import('./pages/SelectCompanyPage'));
const DashboardPage = lazyPage('DashboardPage', () => import('./pages/DashboardPage'));
const TallyDataViewerPage = lazyPage('TallyDataViewerPage', () => import('./pages/TallyDataViewerPage'));
const LiveKeepingsDashboard = lazyPage('LiveKeepingsDashboard', () => import('./pages/LiveKeepingsDashboard'));
const LedgersPage = lazyPage('LedgersPage', () => import('./pages/LedgersPage'));
const LedgerDetailPage = lazyPage('LedgerDetailPage', () => import('./pages/LedgerDetailPage'));
const PartyMobileNumbersPage = lazyPage('PartyMobileNumbersPage', () => import('./pages/PartyMobileNumbersPage'));
const SalesPage = lazyPage('SalesPage', () => import('./pages/SalesPage'));
const InvoiceDetailPage = lazyPage('InvoiceDetailPage', () => import('./pages/InvoiceDetailPage'));
const PurchasesPage = lazyPage('PurchasesPage', () => import('./pages/PurchasesPage'));
const PurchaseDetailPage = lazyPage('PurchaseDetailPage', () => import('./pages/PurchaseDetailPage'));
const VouchersPage = lazyPage('VouchersPage', () => import('./pages/VouchersPage'));
const VoucherDetailPage = lazyPage('VoucherDetailPage', () => import('./pages/VoucherDetailPage'));
const StockPage = lazyPage('StockPage', () => import('./pages/StockPage'));
const ReportsPage = lazyPage('ReportsPage', () => import('./pages/ReportsPage'));
const ReportViewPage = lazyPage('ReportViewPage', () => import('./pages/ReportViewPage'));
const StockSnapshotReport = lazyPage('StockSnapshotReport', () => import('./pages/StockSnapshotReport'));
const StockGroupReport = lazyPage('StockGroupReport', () => import('./pages/StockGroupReport'));
const SyncHistoryPage = lazyPage('SyncHistoryPage', () => import('./pages/SyncHistoryPage'));
const GSTReportsPage = lazyPage('GSTReportsPage', () => import('./pages/GSTReportsPage'));
const LedgerStatementPage = lazyPage('LedgerStatementPage', () => import('./pages/LedgerStatementPage'));
const AgingReportPage = lazyPage('AgingReportPage', () => import('./pages/AgingReportPage'));
const SalesDashboardPage = lazyPage('SalesDashboardPage', () => import('./pages/SalesDashboardPage'));
const InvoicePDFPage = lazyPage('InvoicePDFPage', () => import('./pages/InvoicePDFPage'));

const Dashboard3DPage = lazyPage('Dashboard3DPage', () => import('./pages/Dashboard3DPage'));
const SyncoraLandingPage = lazyPage('SyncoraLandingPage', () => import('./pages/SyncoraLandingPage'));
const SyncoraGuidePage = lazyPage('SyncoraGuidePage', () => import('./pages/SyncoraGuidePage'));
const LandingPage3D = lazyPage('LandingPage3D', () => import('./pages/LandingPage3D'));
const LandingPage = lazyPage('LandingPage', () => import('./pages/LandingPage'));
const ProfitLossPage = lazyPage('ProfitLossPage', () => import('./pages/ProfitLossPage'));
const BalanceSheetPage = lazyPage('BalanceSheetPage', () => import('./pages/BalanceSheetPage'));
const TrialBalancePage = lazyPage('TrialBalancePage', () => import('./pages/TrialBalancePage'));
const AuthCallback = lazyPage('AuthCallback', () => import('./pages/AuthCallback'));
const ResetPassword = lazyPage('ResetPassword', () => import('./pages/ResetPassword'));
const LicensePage = lazyPage('LicensePage', () => import('./pages/LicensePage'));
const OnboardingPage = lazyPage('OnboardingPage', () => import('./pages/OnboardingPage'));
const AdminDashboardPage = lazyPage('AdminDashboardPage', () => import('./pages/AdminDashboardPage'));
const PrivacyPolicyPage = lazyPage('PrivacyPolicyPage', () => import('./pages/PrivacyPolicyPage'));
const TermsPage = lazyPage('TermsPage', () => import('./pages/TermsPage'));
const RefundPolicyPage = lazyPage('RefundPolicyPage', () => import('./pages/RefundPolicyPage'));
const SupportPage = lazyPage('SupportPage', () => import('./pages/SupportPage'));
const SyncHelpPage = lazyPage('SyncHelpPage', () => import('./pages/SyncHelpPage'));
const SecurityPage = lazyPage('SecurityPage', () => import('./pages/SecurityPage'));
const AccountDeletionPage = lazyPage('AccountDeletionPage', () => import('./pages/AccountDeletionPage'));
const TrustCenterPage = lazyPage('TrustCenterPage', () => import('./pages/TrustCenterPage'));
const SalesAnalyticsPage = lazyPage('SalesAnalyticsPage', () => import('./pages/SalesAnalyticsPage'));
const BankReconciliationPage = lazyPage('BankReconciliationPage', () => import('./pages/BankReconciliationPage'));
const AIEntryPage = lazyPage('AIEntryPage', () => import('./pages/AIEntryPage'));
const EditVoucherPage = lazyPage('EditVoucherPage', () => import('./pages/EditVoucherPage'));
const PaymentRemindersPage = lazyPage('PaymentRemindersPage', () => import('./pages/PaymentRemindersPage'));
const InactiveCustomersPage = lazyPage('InactiveCustomersPage', () => import('./pages/InactiveCustomersPage'));
const AIAssistantPage = lazyPage('AIAssistantPage', () => import('./pages/AIAssistantPage'));
const CreateVoucherPage = lazyPage('CreateVoucherPage', () => import('./pages/CreateVoucherPage'));
const CreatePartyPage = lazyPage('CreatePartyPage', () => import('./pages/CreatePartyPage'));
const CreateStockItemPage = lazyPage('CreateStockItemPage', () => import('./pages/CreateStockItemPage'));
const FieldVisitsPage = lazyPage('FieldVisitsPage', () => import('./pages/FieldVisitsPage'));
const EWayBillPage = lazyPage('EWayBillPage', () => import('./pages/EWayBillPage'));
const SalesTeamPage = lazyPage('SalesTeamPage', () => import('./pages/SalesTeamPage'));
const InvoiceTemplatePage = lazyPage('InvoiceTemplatePage', () => import('./pages/InvoiceTemplatePage'));
const PayrollPage = lazyPage('PayrollPage', () => import('./pages/PayrollPage'));
const DocumentScannerPage = lazyPage('DocumentScannerPage', () => import('./pages/DocumentScannerPage'));
const UserAnalyticsPage = lazyPage('UserAnalyticsPage', () => import('./pages/UserAnalyticsPage'));
const ContactUsPage = lazyPage('ContactUsPage', () => import('./pages/ContactUsPage'));
const AboutUsPage = lazyPage('AboutUsPage', () => import('./pages/AboutUsPage'));
const PricingPage = lazyPage('PricingPage', () => import('./pages/PricingPage'));
const TeamManagementPage = lazyPage('TeamManagementPage', () => import('./pages/TeamManagementPage'));
const BackupRestorePage = lazyPage('BackupRestorePage', () => import('./pages/BackupRestorePage'));
const InvoiceScannerPage = lazyPage('InvoiceScannerPage', () => import('./pages/InvoiceScannerPage'));
const PaymentLinksPage = lazyPage('PaymentLinksPage', () => import('./pages/PaymentLinksPage'));
const CustomerPortalPage = lazyPage('CustomerPortalPage', () => import('./pages/CustomerPortalPage'));
const PortalLinksPage = lazyPage('PortalLinksPage', () => import('./pages/PortalLinksPage'));
const ReportBuilderPage = lazyPage('ReportBuilderPage', () => import('./pages/ReportBuilderPage'));
const InvoiceViewPage = lazyPage('InvoiceViewPage', () => import('./pages/InvoiceViewPage'));
const LegalTemplatePage = lazyPage('LegalTemplatePage', () => import('./pages/LegalTemplatePage'));
const SettingsPage = lazyPage('SettingsPage', () => import('./pages/SettingsPage'));
const MappingMasterPage = lazyPage('MappingMasterPage', () => import('./pages/MappingMasterPage'));
const StockItemDetailPage = lazyPage('StockItemDetailPage', () => import('./pages/StockItemDetailPage'));
const BankAutomationPage = lazyPage('BankAutomationPage', () => import('./pages/BankAutomationPage'));
const AdminPanel = lazyPage('AdminPanel', () => import('./pages/AdminPanel'));
const AdminPanelPage = lazyPage('AdminPanelPage', () => import('./pages/AdminPanelPage'));
const ActivityLogsPage = lazyPage('ActivityLogsPage', () => import('./pages/ActivityLogsPage'));
const TallySyncPage = lazyPage('TallySyncPage', () => import('./pages/TallySyncPage'));
const IncrementalSyncPage = lazyPage('IncrementalSyncPage', () => import('./pages/IncrementalSyncPage'));
const EmailInvoicePage = lazyPage('EmailInvoicePage', () => import('./pages/EmailInvoicePage'));
const UPIPaymentPage = lazyPage('UPIPaymentPage', () => import('./pages/UPIPaymentPage'));
const RBACPage = lazyPage('RBACPage', () => import('./pages/RBACPage'));
const AuditLogPage = lazyPage('AuditLogPage', () => import('./pages/AuditLogPage'));
const DataBackupRestorePage = lazyPage('DataBackupRestorePage', () => import('./pages/DataBackupRestorePage'));
const PushNotificationsPage = lazyPage('PushNotificationsPage', () => import('./pages/PushNotificationsPage'));
const BiometricLoginPage = lazyPage('BiometricLoginPage', () => import('./pages/BiometricLoginPage'));
const DayBookPage = lazyPage('DayBookPage', () => import('./pages/DayBookPage'));
const SubscriptionPaymentResultPage = lazyPage('SubscriptionPaymentResultPage', () => import('./pages/SubscriptionPaymentResultPage'));
const SubscriptionPage = lazyPage('SubscriptionPage', () => import('./pages/SubscriptionPage'));
let mobileRouteChunksWarm = false;

function warmCommonRouteChunks() {
    if (mobileRouteChunksWarm) return;
    mobileRouteChunksWarm = true;

    void Promise.allSettled([
        import('./pages/LiveKeepingsDashboard'),
        import('./pages/VouchersPage'),
        import('./pages/LedgersPage'),
        import('./pages/SalesPage'),
        ...(Capacitor.isNativePlatform() ? [import('./pages/NativeIntroPage')] : []),
        import('./pages/LoginPage'),
        import('./pages/ResetPassword'),
        import('./pages/SelectCompanyPage'),
        import('./pages/TallyDataViewerPage'),
        import('./pages/DashboardPage'),
    ]);
}

function RouteLoader() {
    if (import.meta.env.VITE_INTERACTIVE_LOGIN === 'true' &&
        ['/login', '/auth/login'].includes(window.location.pathname)) {
        return <div role="status" aria-label="Loading Syncora" className="fixed inset-0"
            style={{background:'linear-gradient(152deg,#1b2565,#131a4a,#0a3d4a)'}} />;
    }
    if (Capacitor.isNativePlatform()) return (
        <div className="native-route-skeleton" role="status" aria-label="Loading page">
            <div className="native-route-skeleton__header"><i /><span /><i /></div>
            <div className="native-route-skeleton__body"><div className="native-route-skeleton__heading"/><div className="native-route-skeleton__grid"><div/><div/><div/><div/></div><div className="native-route-skeleton__heading short"/>{[0, 1, 2, 3].map(i => <div className="native-route-skeleton__row" key={i}><i/><span/><b/></div>)}</div>
        </div>
    );
    return (
        <div className="fixed inset-0 flex items-center justify-center bg-[var(--background)]">
            <div className="flex flex-col items-center">
                <div className="w-8 h-8 border-2 border-[var(--border)] border-t-[var(--primary)] rounded-full animate-spin mb-4" />
                <p className="text-sm text-[var(--text-muted)]">Loading...</p>
            </div>
        </div>
    );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
    const { user, loading, selectedCompany, verifiedId } = useAuth() as any;
    const location = useLocation();
    const fromPartyMobileNumbers = location.pathname === PARTY_MOBILE_NUMBERS_PATH;
    const choosingCompanyForPartyNumbers = location.pathname === '/select-company'
        && getPartyMobileNumbersDestination(location.search);

    if (loading) return <RouteLoader />;
    if (!user) return <Navigate to={fromPartyMobileNumbers || choosingCompanyForPartyNumbers ? `/login${PARTY_MOBILE_NUMBERS_NEXT}` : '/login'} replace />;

    if (verifiedId !== user.id) return <AccountVerification key={user.id} id={user.id} />;

    if (!selectedCompany &&
        location.pathname !== '/select-company' &&
        location.pathname !== '/subscription' &&
        location.pathname !== '/onboarding' &&
        location.pathname !== '/admin' &&
        location.pathname !== '/') {
        return <Navigate to={fromPartyMobileNumbers ? `/select-company${PARTY_MOBILE_NUMBERS_NEXT}` : '/select-company'} replace />;
    }

    return <>{children}</>;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
    const { user, loading, adminLoading, isSuperAdmin, verifiedId } = useAuth() as any;

    if (loading) return <RouteLoader />;
    if (!user) return <Navigate to="/login" replace />;
    if (verifiedId !== user.id) return <AccountVerification key={user.id} id={user.id} />;
    if (adminLoading) return <RouteLoader />;
    if (!isAdminConsoleEnabled() || !isSuperAdmin) {
        return <Navigate to="/" replace />;
    }

    return <>{children}</>;
}

function PermissionRoute({ permission, children }: { permission: string; children: React.ReactNode }) {
    const { loading, permissionsLoading, can } = useAuth() as any;
    const navigate = useNavigate();

    if (loading || permissionsLoading) return <RouteLoader />;
    if (typeof can === 'function' && !can(permission)) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                </div>
                <h2 className="text-lg font-bold text-[var(--on-surface)]">Access Denied</h2>
                <p className="text-sm text-[var(--text-muted)] max-w-md">
                    Your current role does not have permission ({permission}) for this company. Contact your company owner or administrator.
                </p>
                <button
                    type="button"
                    onClick={() => navigate(-1)}
                    className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-sm font-semibold"
                >
                    Go Back
                </button>
            </div>
        );
    }

    return <>{children}</>;
}

function HomeRedirect() {
    const { user, loading, selectedCompany } = useAuth() as any;

    if (loading) return <RouteLoader />;

    if (user) {
        if (!selectedCompany) return <Navigate to="/select-company" replace />;
        return <Navigate to="/dashboard" replace />;
    }

    if (Capacitor.isNativePlatform()) {
        return localStorage.getItem('syncora.native.intro.v1') === 'done'
            ? <Navigate to="/login" replace /> : <NativeIntroPage />;
    }
    return <SyncoraLandingPage />;
}

function SplashReadySignal({ ready }: { ready: boolean }) {
    useEffect(() => {
        if (ready) {
            window.dispatchEvent(new Event('syncora-app-ready'));
        }
    }, [ready]);
    return null;
}

function AppContent() {
    const navigate = useNavigate();
    const { user, loading: authLoading, selectedCompany } = useAuth() as any;

    // Initialize activity tracker when user + company are available
    useEffect(() => {
        if (user?.id && selectedCompany?.id) {
            initActivityTracker(user.id, selectedCompany.id);
            return () => destroyActivityTracker();
        }
    }, [user?.id, selectedCompany?.id]);

    useEffect(() => {
        warmCommonRouteChunks();

        if (!Capacitor.isNativePlatform()) return;

        let listener: { remove?: () => Promise<void> } | null = null;

        const setupAppListener = async () => {
            const { App: CapApp } = await import('@capacitor/app');

            const handledCodes = new Set<string>();
            const handleUrl = async (rawUrl: string) => {
                let url: URL;
                try { url = new URL(rawUrl); } catch { return; }
                if (url.protocol !== 'com.syncoraa.app:') return;
                if (url.hostname !== 'auth' || url.pathname !== '/callback') {
                    const params = new URLSearchParams(url.hash.slice(1));
                    const access_token = params.get('access_token');
                    const refresh_token = params.get('refresh_token');
                    if (access_token && refresh_token) {
                        const { error } = await supabase.auth.setSession({ access_token, refresh_token });
                        if (!error) navigate('/dashboard');
                    }
                    return;
                }
                if (url.searchParams.has('error') || new URLSearchParams(url.hash.slice(1)).has('error')) {
                    toast.error('Google login was cancelled or could not be completed. Please try again.');
                    navigate('/login', { replace: true });
                    return;
                }
                const code = url.searchParams.get('code');
                if (!code || handledCodes.has(code)) return;
                handledCodes.add(code);
                try {
                    const { error } = await supabase.auth.exchangeCodeForSession(code);
                    if (error) throw error;
                    navigate('/', { replace: true });
                } catch (error) {
                    console.error('Google sign-in could not be completed:', error);
                    toast.error('Google login could not be completed. Please try again.');
                    navigate('/login', { replace: true });
                }
            };
            listener = await CapApp.addListener('appUrlOpen', ({ url }: { url: string }) => { void handleUrl(url); });
            const launch = await CapApp.getLaunchUrl();
            if (launch?.url) await handleUrl(launch.url);
        };

        setupAppListener();

        return () => {
            listener?.remove?.().catch(() => { });
        };
    }, [navigate]);

    return (
        <Suspense fallback={<RouteLoader />}>
            <SplashReadySignal ready={!authLoading} />
            <Routes>
                <Route path="/staff-invite" element={<StaffInvitation />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/auth/login" element={<LoginPage />} />
                <Route path="/auth/callback" element={<AuthCallback />} />
                <Route path="/auth/reset-password" element={<ResetPassword />} />
                <Route path="/license" element={<LicensePage />} />
                <Route path="/onboarding" element={<ProtectedRoute><OnboardingPage /></ProtectedRoute>} />
                <Route path="/admin" element={<AdminRoute><AdminDashboardPage /></AdminRoute>} />
                <Route path="/admin-panel" element={<AdminRoute><AdminPanel /></AdminRoute>} />
                <Route path="/saas-admin" element={<AdminRoute><AdminPanelPage /></AdminRoute>} />
                <Route path="/subscription/payment-result" element={<SubscriptionPaymentResultPage />} />
                <Route path="/subscription" element={<ProtectedRoute><SubscriptionPage /></ProtectedRoute>} />

                <Route path="/select-mode" element={<Navigate to="/dashboard" replace />} />
                <Route path="/select-company" element={<ProtectedRoute><SelectCompanyPage /></ProtectedRoute>} />
                <Route path="/billing-launch" element={<Navigate to="/dashboard" replace />} />

                <Route path="/" element={<HomeRedirect />} />
                <Route path="/syncora" element={<SyncoraLandingPage />} />
                <Route path="/product-overview" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-sync-troubleshooting" element={<SyncoraGuidePage />} />
                <Route path="/guides/tallyprime-setup" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-voucher-entry-on-mobile" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-on-mobile-reddit" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-day-book-on-mobile" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-payment-reminder" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-gst-report-on-mobile" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-ledger-on-mobile" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-outstanding-on-mobile" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-stock-on-mobile" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-mobile-hindi" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-invoice-pdf-on-mobile" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-whatsapp-automation" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-reports-on-mobile" element={<SyncoraGuidePage />} />
                <Route path="/guides/tally-erp-9-on-mobile" element={<SyncoraGuidePage />} />
                <Route path="/ca-partners" element={<SyncoraGuidePage />} />
                <Route path="/for-salesmen" element={<SyncoraGuidePage />} />
                <Route path="/for-accountants" element={<SyncoraGuidePage />} />
                <Route path="/vs/livekeeping" element={<SyncoraGuidePage />} />
                <Route path="/vs/bizanalyst" element={<SyncoraGuidePage />} />
                <Route path="/privacy" element={<PrivacyPolicyPage />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route path="/refund" element={<RefundPolicyPage />} />
                <Route path="/support" element={<SupportPage />} />
                <Route path="/security" element={<SecurityPage />} />
                <Route path="/account-deletion" element={<AccountDeletionPage />} />
                <Route path="/trust-center" element={<TrustCenterPage />} />
                <Route path="/contact" element={<ContactUsPage />} />
                <Route path="/about" element={<AboutUsPage />} />
                <Route path="/pricing" element={<PricingPage />} />
                <Route path="/legal/:slug" element={<LegalTemplatePage />} />

                <Route path="/portal/view" element={<CustomerPortalPage />} />
                <Route path="/portal/invoice/:id" element={<InvoiceViewPage />} />
                <Route path="/view-invoice/:id" element={<InvoiceViewPage />} />
                <Route path="/p/:id" element={<InvoiceViewPage />} />

                <Route
                    path="/*"
                    element={
                        <ProtectedRoute>
                            <AppLayout>
                                <SubscriptionGate>
                                <ReadOnlyBanner />
                                <Routes>
                                    <Route path="/dashboard" element={<LiveKeepingsDashboard quickCreate={<VoucherFab />} />} />
                                    <Route path="/sync-help" element={<SyncHelpPage />} />
                                    <Route path="/legacy-dashboard" element={<DashboardPage />} />
                                    <Route path="/tally-dashboard" element={<TallyDataViewerPage />} />
                                    <Route path="/billing" element={<Navigate to="/dashboard" replace />} />
                                    <Route path="/" element={<Navigate to="/dashboard" replace />} />
                                    <Route path="/dashboard-3d" element={<Dashboard3DPage />} />
                                    <Route path="/ledgers" element={<LedgersPage />} />
                                    <Route path="/ledgers/:id" element={<LedgerDetailPage />} />
                                    <Route path={PARTY_MOBILE_NUMBERS_PATH} element={<PermissionRoute permission="Ledgers:View"><PartyMobileNumbersPage /></PermissionRoute>} />
                                    <Route path="/vouchers" element={<VouchersPage />} />
                                    <Route path="/vouchers/:voucherId" element={<VoucherDetailPage />} />
                                    <Route path="/sales" element={<SalesPage />} />
                                    <Route path="/create-invoice" element={<PermissionRoute permission="Vouchers:Create"><CreateVoucherPage /></PermissionRoute>} />
                                    <Route path="/edit-invoice/:id" element={<PermissionRoute permission="Vouchers:Edit"><EditVoucherPage /></PermissionRoute>} />
                                    <Route path="/sales/:id" element={<InvoiceDetailPage />} />
                                    <Route path="/purchases" element={<PurchasesPage />} />
                                    <Route path="/purchases/:id" element={<PurchaseDetailPage />} />
                                    <Route path="/stock" element={<StockPage />} />
                                    <Route path="/reports" element={<ReportsPage />} />
                        <Route path="/reports/view/:key" element={<ReportViewPage />} />
                                    <Route path="/reports/stock/:kind" element={<StockSnapshotReport />} />
                                    <Route path="/reports/stock-summary/:dimension" element={<StockGroupReport />} />
                                    <Route path="/stock/:id" element={<StockItemDetailPage />} />
                                    <Route path="/sync-history" element={<SyncHistoryPage />} />
                                    <Route path="/gst-reports" element={<GSTReportsPage />} />
                                    <Route path="/ledger-statement/:id" element={<LedgerStatementPage />} />
                                    <Route path="/aging-report" element={<AgingReportPage />} />
                                    <Route path="/sales-dashboard" element={<SalesDashboardPage />} />
                                    <Route path="/invoice/:id" element={<InvoicePDFPage />} />
                                    <Route path="/profit-loss" element={<ProfitLossPage />} />
                                    <Route path="/balance-sheet" element={<BalanceSheetPage />} />
                                    <Route path="/trial-balance" element={<TrialBalancePage />} />
                                    <Route path="/business-health" element={<Navigate to="/" replace />} />
                                    <Route path="/business-insights" element={<Navigate to="/" replace />} />
                                    <Route path="/sales-analytics" element={<SalesAnalyticsPage />} />
                                    <Route path="/bank-reconciliation" element={<BankReconciliationPage />} />
                                    <Route path="/ai-entry" element={<AIEntryPage />} />
                                    <Route path="/payment-reminders" element={<PaymentRemindersPage />} />
                                    <Route path="/inactive-customers" element={<InactiveCustomersPage />} />
                                    <Route path="/ai-assistant" element={<AIAssistantPage />} />
                                    <Route path="/create-voucher" element={<PermissionRoute permission="Vouchers:Create"><CreateVoucherPage /></PermissionRoute>} />
                                    <Route path="/create-party" element={<ProtectedRoute><CreatePartyPage /></ProtectedRoute>} />
                                    <Route path="/create-item" element={<ProtectedRoute><CreateStockItemPage /></ProtectedRoute>} />
                                    <Route path="/field-visits" element={<FieldVisitsPage />} />
                                    <Route path="/eway-bill" element={<EWayBillPage />} />
                                    <Route path="/sales-team" element={<SalesTeamPage />} />
                                    <Route path="/invoice-templates" element={<InvoiceTemplatePage />} />
                                    <Route path="/custom-dashboard" element={<Navigate to="/" replace />} />
                                    <Route path="/petty-cash" element={<Navigate to="/" replace />} />
                                    <Route path="/payroll" element={<PayrollPage />} />
                                    <Route path="/whatsapp-invoices" element={<Navigate to="/" replace />} />
                                    <Route path="/document-scanner" element={<DocumentScannerPage />} />
                                    <Route path="/user-analytics" element={<AdminRoute><UserAnalyticsPage /></AdminRoute>} />
                                    <Route path="/team-management" element={<TeamManagementPage />} />
                                    <Route path="/backup-restore" element={<PermissionRoute permission="Settings:Edit"><BackupRestorePage /></PermissionRoute>} />
                                    <Route path="/invoice-scanner" element={<InvoiceScannerPage />} />
                                    <Route path="/payment-links" element={<PaymentLinksPage />} />
                                    <Route path="/recurring-invoices" element={<Navigate to="/" replace />} />
                                    <Route path="/portal-links" element={<PortalLinksPage />} />
                                    <Route path="/report-builder" element={<ReportBuilderPage />} />
                                    <Route path="/clients/:clientId/bank-automation" element={<BankAutomationPage />} />
                                    <Route path="/clients/:clientId/invoice-import" element={<Navigate to="/" replace />} />
                                    <Route path="/clients/:clientId/gst" element={<Navigate to="/" replace />} />
                                    <Route path="/settings" element={<SettingsPage />} />
                                    <Route path="/mapping-master" element={<MappingMasterPage />} />
                                    <Route path="/activity-logs" element={<ActivityLogsPage />} />
                                    <Route path="/budget-vs-actual" element={<Navigate to="/" replace />} />
                                    <Route path="/tally-sync" element={<TallySyncPage />} />
                                    <Route path="/incremental-sync" element={<IncrementalSyncPage />} />
                                    <Route path="/tds-tcs" element={<Navigate to="/" replace />} />
                                    <Route path="/approval-workflow" element={<Navigate to="/" replace />} />
                                    <Route path="/inventory-valuation" element={<Navigate to="/" replace />} />
                                    <Route path="/email-invoice" element={<EmailInvoicePage />} />
                                    <Route path="/upi-payments" element={<UPIPaymentPage />} />
                                    <Route path="/rbac" element={<AdminRoute><RBACPage /></AdminRoute>} />
                                    <Route path="/audit-log" element={<AuditLogPage />} />
                                    <Route path="/data-backup" element={<Navigate to="/" replace />} />
                                    <Route path="/push-notifications" element={<Navigate to="/" replace />} />
                                    <Route path="/biometric-login" element={<Navigate to="/" replace />} />
                                    <Route path="/day-book" element={<DayBookPage />} />
                                </Routes>
                                </SubscriptionGate>
                            </AppLayout>
                        </ProtectedRoute>
                    }
                />
            </Routes>
        </Suspense>
    );
}

function App() {
    return (
        <QueryClientProvider client={queryClient}>
            <ThemeProvider>
                <LanguageProvider>
                    <Router future={{ v7_relativeSplatPath: true, v7_startTransition: true }}>
                        <SearchMetadata />
                        <AuthProvider>

                        <FYProvider>
                            <LicenseGateProvider>
                            <Toaster
                                position="top-center"
                                toastOptions={{
                                    style: {
                                        background: 'var(--surface)',
                                        color: 'var(--on-surface)',
                                        border: '1px solid var(--border)',
                                        borderRadius: '10px',
                                        boxShadow: 'var(--shadow-lg)',
                                        fontSize: '14px',
                                        fontWeight: 500,
                                    },
                                    success: {
                                        iconTheme: {
                                            primary: '#16A34A',
                                            secondary: '#fff',
                                        },
                                    },
                                    error: {
                                        iconTheme: {
                                            primary: '#DC2626',
                                            secondary: '#fff',
                                        },
                                    },
                                }}
                            />
                            <AppContent />
                            </LicenseGateProvider>
                        </FYProvider>
                        </AuthProvider>
                    </Router>
                </LanguageProvider>
            </ThemeProvider>
        </QueryClientProvider>
    );
}

export default App;












