import { ArrowRight, BookOpen, Download } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import PublicPageLayout from '../components/common/PublicPageLayout';
import { APP_INFO } from '../config/appInfo';
import { pageFaqs } from '../config/searchPages.mjs';

interface GuideSection {
  title: string;
  text: string;
}

interface GuideTable {
  caption: string;
  headers: string[];
  rows: string[][];
}

interface GuideEntry {
  title: string;
  description: string;
  sections: GuideSection[];
  table?: GuideTable;
  extraLinks?: Array<{ to: string; label: string }>;
}

const guides: Record<string, GuideEntry> = {
  '/product-overview': {
    title: 'How the Syncora Tally mobile app works',
    description: 'Syncora connects a TallyPrime or Tally.ERP 9 company to a dashboard for Android and the web. It is built for business owners and accountants who need to review Tally data away from the accounting PC.',
    sections: [
      { title: 'Where does my data come from?', text: 'Syncora Connector runs on the Windows PC that can reach TallyPrime or Tally.ERP 9. The connector syncs the selected company over read-only XML/ODBC to your Syncora account. Sign in on Android or in a web browser and open that company.' },
      { title: 'What can I check on my phone?', text: 'Open Day Book for multi-date vouchers, Parties for customer or supplier ledgers and aging, Stock for item summaries, and financial statements including Trial Balance, period-accurate Profit & Loss, and Balance Sheet.' },
      { title: 'Do I need TallyPrime on my phone?', text: 'The phone uses synced data through Syncora. TallyPrime and the Windows connector are needed on the accounting side to send new changes. Check the last successful sync to see how recent the dashboard data is.' },
      { title: 'Automatic WhatsApp bill PDFs and daily summary', text: 'When Sales, Receipt, Payment, or Credit Note vouchers sync, Syncora Connector can automatically send voucher PDFs on WhatsApp and deliver an 8 PM daily closing summary.' },
      { title: 'Which Tally versions are supported?', text: 'Syncora reads companies from TallyPrime and Tally.ERP 9 through the Windows connector, including local folders, LAN setups, and USB pen-drive data paths.' },
      { title: 'Can I send an entry back to Tally?', text: 'Viewing a report leaves your books unchanged. Sending a voucher or changing a party phone number can update Tally through the connector. Check the company and party first. Verify the entry in Tally before submitting it again.' },
      { title: 'What Syncora does not do', text: 'Syncora does not replace Tally and stays read-only against your local books by default. Statutory filing, GST portal uploads, and primary accounting entry remain in Tally.' },
    ],
    extraLinks: [
      { to: '/resources/first-tallyprime-sync-verification', label: 'Verify your first sync' },
      { to: '/resources/multi-company-tally-review-checklist', label: 'Check the right company is selected' },
    ],
  },
  '/guides/tally-sync-troubleshooting': {
    title: 'Troubleshoot TallyPrime Sync, Error 6000 & MAV in Syncora',
    description: 'Fix missing companies, Error Code 6000 connection failures, Memory Access Violation (MAV) crashes, USB path switches, and stale dashboard figures.',
    sections: [
      { title: '1. Check the open company and financial year', text: 'Compare the company loaded in TallyPrime with the active company in Syncora. Verify the financial year and Day Book date range first, because a date filter often hides valid entries.' },
      { title: '2. Fix Error Code 6000 & Tally ODBC Port 9000 connection issues', text: 'If Tally shows Error Code 6000 or Syncora Connector cannot reach Tally over localhost:9000, confirm TallyPrime is running on the same Windows PC with the company open. Open F1 Help -> Settings -> Connectivity and enable Tally ODBC Server on Port 9000 (make sure no conflicting process occupies port 9000).' },
      { title: '3. Resolve Memory Access Violation (MAV) crashes cleanly', text: 'If TallyPrime throws Memory Access Violation during heavy XML sync or startup, back up the numeric company folder first, press Ctrl+Alt+R (Repair Company Data) or Ctrl+Alt+V (Verify Data), exclude the Tally data directory in real-time antivirus, and re-run Sync Now in Syncora Connector.' },
      { title: '4. USB pen drive and multi-path company switching', text: 'When accountants open companies from a removable USB pen drive or switched local path, verify you run Syncora Connector+ and keep only the intended company open during sync so vouchers map to the right cloud company ID.' },
      { title: '5. Check the last connector run and compare a voucher', text: 'Check the latest sync status and timestamp in Syncora Connector, then match a single known voucher number, date, and amount between TallyPrime and Syncora to verify incremental sync is current.' },
      { title: '6. Share details with support (without credentials)', text: 'Include the connector version, company name, last successful sync timestamp, and exact error text. Never include passwords, OTPs, or access tokens in screenshots.' },
    ],
    extraLinks: [
      { to: '/resources/enable-tally-odbc-port-9000', label: 'How to enable Tally ODBC Port 9000' },
      { to: '/resources/tally-memory-access-violation-fix', label: 'Fix TallyPrime Memory Access Violation (MAV)' },
    ],
  },
  '/guides/tallyprime-setup': {
    title: 'Connect TallyPrime to Syncora',
    description: 'Set up the Syncora Windows Connector on the computer running TallyPrime, then open your synced company on Android or web.',
    sections: [
      { title: '1. Open the company in TallyPrime & enable Port 9000', text: 'On the Windows PC running TallyPrime or Tally.ERP 9, open the company you want to sync and ensure local Tally XML/ODBC access is enabled on Port 9000. Keep Tally open while a sync runs.' },
      { title: '2. Install & sign in to Syncora Windows Connector', text: 'Download and install Syncora Connector (v3.2.48), sign in with the same Syncora account you use on Android or web, and click Sync Now to sync masters, ledgers, stock items, and vouchers.' },
      { title: '3. Choose the synced company on Android or browser', text: 'Sign in on mobile or desktop browser, pick your company, and spot-check Day Book, Trial Balance, and a customer ledger against TallyPrime.' },
      { title: 'Keeping data fresh for owners and CAs', text: 'Keep background sync running or click Sync Now after daily voucher entry. Always check the "last synced" timestamp on your dashboard before sharing a balance.' },
    ],
    extraLinks: [
      { to: '/guides/tally-whatsapp-automation', label: 'Set up automatic WhatsApp bill PDFs' },
      { to: '/guides/tally-reports-on-mobile', label: 'View P&L, Balance Sheet & Trial Balance on mobile' },
    ],
  },
  '/guides/tally-ledger-on-mobile': {
    title: 'How to View Tally Party Ledgers on Mobile',
    description: 'Open Parties in Syncora, select the customer or supplier and choose the statement dates. Check the closing balance against Tally before sharing the ledger PDF.',
    table: {
      caption: 'Example of a customer ledger for April',
      headers: ['Date', 'Entry', 'Amount', 'Customer owes'],
      rows: [
        ['1 Apr', 'Opening debit balance', 'INR 5,000', 'INR 5,000'],
        ['8 Apr', 'Sales invoice', 'INR 12,000 debit', 'INR 17,000'],
        ['20 Apr', 'Receipt', 'INR 7,000 credit', 'INR 10,000'],
      ],
    },
    sections: [
      { title: 'Why does the PDF show a different opening balance?', text: 'In the example above, a statement starting on 10 April opens at INR 17,000 because it already includes the 8 April sale. The receipt reduces the balance to INR 10,000. Compare reports with the same start and end dates.' },
      { title: 'Find any customer or supplier party', text: 'Sign in, choose your company, and open Parties or Ledgers. Search by the exact Tally ledger name, mobile number, or GSTIN.' },
      { title: 'Choose an exact date range or financial year', text: 'Select the financial year or custom date range to inspect opening balance, debit/credit vouchers, and closing balance. Check the latest sync time before quoting figures for collection calls.' },
      { title: 'Download or WhatsApp a ledger statement PDF', text: 'Export a crisp PDF statement for any custom period, compare opening and closing totals with Tally, and send directly to the party.' },
      { title: 'Audit voucher-level details and aging', text: 'Tap any voucher inside a party ledger to inspect invoice line items, GST breakup, HSN codes, and FIFO bill aging.' },
    ],
    extraLinks: [
      { to: '/resources/tally-customer-supplier-ledger-lookup', label: 'Tell similar party names apart' },
      { to: '/resources/tally-ledger-pdf-date-range', label: 'Choose ledger PDF dates' },
      { to: '/resources/compare-tally-ledger-opening-closing-balance', label: 'Reconcile ledger balances' },
      { to: '/guides/tally-reports-on-mobile', label: 'Period-accurate P&L, Balance Sheet & Trial Balance' },
    ],
  },
  '/guides/tally-whatsapp-automation': {
    title: 'Tally WhatsApp Automation & Auto Bill PDFs',
    description: 'Automatically send Sales invoices, Receipts, Payments, and Credit Notes on WhatsApp from TallyPrime & Tally.ERP 9, plus daily 8 PM owner summaries.',
    sections: [
      { title: 'Automatic voucher PDFs on every sync', text: 'As soon as a new Sales, Receipt, Payment, or Credit Note voucher is entered in Tally and picked up by Syncora Connector, Syncora generates a formatted voucher PDF (with QR/IRN, GST, and item details) and sends it via WhatsApp.' },
      { title: 'Daily 8 PM closing business summary', text: 'Owners receive an automated evening WhatsApp digest covering day sales, receipts collected, purchases, payments made, cash/bank snapshot, and key outstandings without opening a laptop.' },
      { title: 'Simple QR pairing inside the Windows Connector', text: 'Pair your business WhatsApp inside the Syncora Connector using the built-in local QR notifier on Windows — party mobile numbers synced from Tally ledger masters are matched automatically.' },
      { title: 'Manual or reminder follow-ups from mobile', text: 'Trigger payment reminders and share customer ledger PDFs directly from your phone dashboard when following up on overdue bills.' },
    ],
    extraLinks: [
      { to: '/guides/tallyprime-setup', label: 'Install Windows Connector & pair WhatsApp' },
      { to: '/pricing', label: 'View plans (90-day trial included)' },
    ],
  },
  '/guides/tally-reports-on-mobile': {
    title: 'Tally P&L, Balance Sheet & Trial Balance on Mobile',
    description: 'Check period-accurate Profit & Loss, Balance Sheet, Trial Balance, full-range Day Book, party aging, and GST summaries from TallyPrime anywhere.',
    sections: [
      { title: 'Period-accurate financial statements for any FY', text: 'Unlike tools that only show today’s closing balance even when you select a past financial year, Syncora computes period movement from voucher ledger entries anchored cleanly to opening balances so FY 2024-25 and mid-year views stay accurate.' },
      { title: 'Complete Trial Balance & Group Drill-Down', text: 'Inspect opening balance, period debit/credit totals, and closing balance across primary groups and individual ledgers — essential for CA reviews, audits, and tax finalization.' },
      { title: 'Full-range Day Book with voucher filters', text: 'Browse single-day or multi-month Day Book entries on phone or desktop, filter by voucher type or search text, and verify debit/credit totals quickly.' },
      { title: 'Receivables/Payables aging and GST summaries', text: 'Track FIFO overdue customer bills, supplier payables, stock item valuations, and GST register summaries directly from the dashboard.' },
    ],
    extraLinks: [
      { to: '/for-accountants', label: 'Syncora workflow for CAs & accountants' },
      { to: '/guides/tally-ledger-on-mobile', label: 'Download party ledger PDFs' },
    ],
  },
  '/guides/tally-erp-9-on-mobile': {
    title: 'Tally.ERP 9 on Mobile App & Web Dashboard',
    description: 'Access legacy Tally.ERP 9 companies on Android and browser via lightweight read-only XML/ODBC sync — no forced Tally upgrade needed.',
    sections: [
      { title: 'Full Tally.ERP 9 compatibility alongside TallyPrime', text: 'Many businesses still rely on Tally.ERP 9 Release 6.x on office desktops. Syncora Connector speaks standard Tally XML over ODBC port 9000, syncing ERP 9 ledgers, stock, and vouchers reliably.' },
      { title: 'Upgrade-free mobile & web visibility', text: 'View your ERP 9 Day Book, party balances, GST invoices, and financial reports on Android and any modern web browser without migrating your local accounting license.' },
      { title: 'USB drive & multi-company ERP 9 support', text: 'Switch between multiple ERP 9 companies or removable drive folders safely while keeping separate cloud company identities cleanly mapped.' },
      { title: '90-day free trial with INR per-account pricing', text: 'Test your live Tally.ERP 9 company free for 90 days. Ongoing access starts at ₹159/month, ₹599/6 months, or ₹999/year per account.' },
    ],
    extraLinks: [
      { to: '/guides/tallyprime-setup', label: 'Windows connector setup steps' },
      { to: '/vs/livekeeping', label: 'Compare Syncora vs LiveKeeping' },
    ],
  },
  '/for-accountants': {
    title: 'Syncora for Chartered Accountants and Accounting Teams',
    description: 'Review client TallyPrime vouchers, Trial Balance, P&L, Balance Sheet, party balances, and multi-company exports on mobile and web.',
    sections: [
      { title: 'Review multiple client companies in one account', text: 'Install the Windows connector on each authorized client Tally PC and switch companies from one Syncora account without maintaining separate per-device licenses.' },
      { title: 'Verify period-accurate Trial Balance and financial reports', text: 'Open historical FY Trial Balance, Profit & Loss, Balance Sheet, and multi-month Day Book entries to spot mismatches before tax filings or client meetings.' },
      { title: 'Read-only assurance for client books', text: 'Syncing stays read-only over local XML/ODBC, ensuring remote staff and partners can review and export PDF statements without accidentally modifying vouchers in Tally.' },
      { title: 'Month-end audit & reconciliation checklist', text: 'Confirm the last sync timestamp, verify Trial Balance debits vs credits, inspect edited vouchers, and download customer/supplier ledger PDFs directly from any browser.' },
    ],
    extraLinks: [
      { to: '/guides/tally-reports-on-mobile', label: 'How Trial Balance, P&L & Balance Sheet work' },
      { to: '/pricing', label: 'See CA-friendly per-account pricing' },
    ],
  },
  '/vs/livekeeping': {
    title: 'Syncora vs LiveKeeping Alternative for Tally Mobile',
    description: 'Compare Syncora and LiveKeeping for viewing TallyPrime and Tally.ERP 9 data on mobile and web: per-account pricing, 90-day trial, auto WhatsApp PDFs, and read-only safety.',
    table: {
      caption: 'Syncora vs LiveKeeping — Feature & Pricing Comparison',
      headers: ['Capability', 'Syncora', 'LiveKeeping'],
      rows: [
        ['Billing model', 'Per account (₹159/mo, ₹599/6 mo, ₹999/yr + GST)', 'Annual / multi-year tiered plans'],
        ['Free trial', 'Full 90-day free trial (no card needed)', 'Short evaluation trial'],
        ['Supported platforms', 'Android app + full Web dashboard + Windows connector', 'Android, iOS & Web'],
        ['Tally books safety', 'Strictly read-only sync by default (XML/ODBC port 9000)', 'Two-way voucher entry & compliance suite'],
        ['WhatsApp automation', 'Included: auto bill PDFs + daily 8 PM owner summary', 'Plan-dependent SMS / email / WhatsApp modules'],
        ['Financial statements', 'Period-accurate Trial Balance, P&L, Balance Sheet & Day Book', 'Reports & dashboards included by tier'],
        ['Best suited for', 'Owners & CAs wanting fast, affordable mobile/web visibility', 'Teams needing mobile entry creation & GST filing'],
      ],
    },
    sections: [
      { title: 'The short answer', text: 'LiveKeeping (an IndiaMART company) is built as a full mobile data-entry and compliance suite. Syncora focuses on fast, dependable read-only Tally access on Android and browser, period-accurate financial reports, automatic WhatsApp bill PDFs, a full 90-day free trial, and transparent INR per-account pricing starting at ₹159/month.' },
      { title: 'When Syncora fits better', text: 'If you keep accounting entry inside TallyPrime/ERP 9 on your office PC and want owners, managers, or CAs to inspect vouchers, Trial Balance, P&L, ledgers, and send automatic WhatsApp PDFs across phones and browsers without high annual per-user fees, Syncora is the cleaner alternative.' },
      { title: 'Where LiveKeeping goes further', text: 'If you specifically need to create new Tally vouchers, generate e-Way bills, or file e-invoices from your phone directly, compare LiveKeeping’s higher-tier plans against your accounting workflow.' },
      { title: 'Test on your real company first', text: 'Start Syncora’s 90-day trial, install the Windows connector on one Tally PC, and compare a party ledger PDF, Trial Balance, and WhatsApp bill against LiveKeeping side by side before deciding.' },
    ],
    extraLinks: [
      { to: '/vs/bizanalyst', label: 'Compare Syncora vs Biz Analyst' },
      { to: '/guides/tally-whatsapp-automation', label: 'See Syncora WhatsApp automation' },
    ],
  },
  '/vs/bizanalyst': {
    title: 'Syncora vs Biz Analyst Alternative for Tally Mobile',
    description: 'Compare Syncora and Biz Analyst for TallyPrime & ERP 9: per-account vs per-device licensing, web browser access, WhatsApp automation, and 90-day trial.',
    table: {
      caption: 'Syncora vs Biz Analyst — Key Differences',
      headers: ['Capability', 'Syncora', 'Biz Analyst'],
      rows: [
        ['Pricing structure', 'Per account (₹159/mo, ₹599/6 mo, ₹999/yr + GST)', 'Per user / per device yearly plans'],
        ['Free trial', 'Full 90-day free trial', 'Standard trial period'],
        ['Web browser access', 'Full responsive web dashboard on desktop & mobile', 'Primarily mobile-centric experience'],
        ['Device switching', 'Instant cloud login across devices', 'Device-bound sync copy & login'],
        ['Auto WhatsApp PDFs', 'Built-in voucher PDFs + 8 PM daily summary', 'Follow-up & order workflows'],
        ['Best suited for', 'Owners, finance staff & CAs reviewing across mobile & PC', 'Field sales reps needing offline order entry & check-ins'],
      ],
    },
    sections: [
      { title: 'The short answer', text: 'Biz Analyst focuses on field sales teams with offline mobile copies, geo-tagged check-ins, and per-device yearly licenses. Syncora is built for owners, teams, and CAs who want cross-device mobile and web browser access priced per account (from ₹159/mo) with a full 90-day free trial.' },
      { title: 'Per-account vs per-device savings', text: 'Instead of buying extra seats every time an owner changes phones or logs in from a laptop browser, Syncora ties access to your account across Android and web.' },
      { title: 'Where Biz Analyst goes further', text: 'If your field sales team works without mobile data coverage and needs to punch sales orders offline with location check-ins, Biz Analyst is designed around that workflow.' },
      { title: 'Verify both side by side', text: 'Connect one Tally company using Syncora’s 90-day trial and check your sales totals, receivables aging, and ledger PDFs side by side before renewing.' },
    ],
    extraLinks: [
      { to: '/vs/livekeeping', label: 'Compare Syncora vs LiveKeeping' },
      { to: '/pricing', label: 'View Syncora INR pricing' },
    ],
  },
};

export default function SyncoraGuidePage() {
  const path = useLocation().pathname.replace(/\/+$/, '');
  const guide = guides[path];
  if (!guide) return null;
  const faqs = pageFaqs[path] || [];

  return (
    <PublicPageLayout badge="Syncora guides" title={guide.title} description={guide.description}
      canonicalPath={path} icon={BookOpen}>
      <div className="mx-auto max-w-3xl space-y-6">
        {guide.table && (
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 overflow-x-auto">
            <h2 className="text-xl font-bold mb-3">{guide.table.caption}</h2>
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  {guide.table.headers.map((header) => (
                    <th key={header} className="py-2.5 pr-4 font-semibold text-[var(--on-surface)]">{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {guide.table.rows.map((row) => (
                  <tr key={row[0]} className="border-b border-[var(--border)] last:border-0">
                    {row.map((cell, idx) => (
                      <td key={cell + idx} className={`py-2.5 pr-4 align-top ${idx === 0 ? 'font-medium text-[var(--on-surface)]' : 'text-[var(--on-surface-variant)]'}`}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {guide.sections.map((section) => (
          <section key={section.title} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
            <h2 className="text-xl font-bold">{section.title}</h2>
            <p className="mt-2 text-sm leading-7 text-[var(--on-surface-variant)]">{section.text}</p>
          </section>
        ))}

        {faqs.length > 0 && (
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
            <h2 className="text-xl font-bold">Frequently asked questions</h2>
            {faqs.map((faq) => (
              <div key={faq.question} className="border-t border-[var(--border)] pt-3 first:border-0 first:pt-0">
                <h3 className="text-sm font-semibold text-[var(--on-surface)]">{faq.question}</h3>
                <p className="mt-1 text-sm leading-6 text-[var(--on-surface-variant)]">{faq.answer}</p>
              </div>
            ))}
          </section>
        )}

        <section className="rounded-2xl border border-[var(--primary)]/30 bg-[var(--primary)]/5 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold">Start your 90-day free trial</h2>
            <p className="mt-1 text-sm text-[var(--on-surface-variant)]">Connect TallyPrime or Tally.ERP 9 in under 3 minutes. Plans start at ₹159/month per account.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/login" className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white">
              Get started <ArrowRight size={15} />
            </Link>
            <a href={APP_INFO.pcDownloadUrl} className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold">
              <Download size={15} /> Windows Connector
            </a>
          </div>
        </section>

        <nav className="flex flex-wrap gap-4 text-sm font-semibold text-[var(--primary)]" aria-label="Related Syncora resources">
          {guide.extraLinks?.map((item) => (
            <a key={item.to} href={item.to}>{item.label}</a>
          ))}
          {Object.entries(guides).filter(([url]) => url !== path).map(([url, page]) => <Link key={url} to={url}>{page.title}</Link>)}
          <a href="/resources">All TallyPrime resources</a>
          <Link to="/pricing">Plans and trial</Link>
          <Link to="/contact">Request a demo or contact support</Link>
        </nav>
      </div>
    </PublicPageLayout>
  );
}
