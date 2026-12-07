import { BookOpen } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import PublicPageLayout from '../components/common/PublicPageLayout';
import { APP_INFO } from '../config/appInfo';

const guides = {
  '/product-overview': {
    title: 'What is Syncora?',
    description: 'Syncora connects a TallyPrime company to a dashboard for Android and the web. It is built for business owners and accountants who need to review Tally data away from the accounting PC.',
    sections: [
      ['Where does my data come from?', 'Syncora Connector runs on the Windows PC that can reach TallyPrime. The connector syncs the selected company to your Syncora account. Sign in on Android or in a web browser and open that company.'],
      ['What can I check on my phone?', 'Open Day Book for vouchers by date, Parties for customer or supplier ledgers and balances, and Stock for item information. You can choose a date range and export a party ledger as a PDF.'],
      ['Do I need TallyPrime on my phone?', 'The phone uses synced data through Syncora. TallyPrime and the Windows connector are needed on the accounting side to send new changes. Check the last successful sync to see how recent the dashboard data is.'],
      ['How do I try Syncora?', 'New accounts can start with a 90-day trial. See the pricing page for current plans, follow the TallyPrime setup guide for the first sync, or contact Syncora for a demo.'],
    ],
  },
  '/guides/tally-sync-troubleshooting': {
    title: 'Troubleshoot TallyPrime Sync in Syncora',
    description: 'Check why a company is missing, a new voucher is absent or the Syncora dashboard still shows older figures.',
    sections: [
      ['Check the company and date', 'Compare the company selected in TallyPrime with the company open in Syncora. Check the date range and financial year. In the Day Book, look for the exact voucher type and number.'],
      ['Check the last connector run', 'On the Windows PC, open the company in TallyPrime and check the most recent result in Syncora Connector. If a run is in progress, wait for it to finish. If it failed, note the error and the time of the attempt.'],
      ['Compare a voucher after a successful sync', 'Open the same company in Syncora and compare the voucher date, number and amount with TallyPrime. This helps distinguish a date filter issue from a missing or stale record.'],
      ['Share the details with support', 'Include the connector version, the company name, the last successful sync time and the error text. For a missing voucher, include its type and number. Leave passwords, access tokens and unrelated customer details out of screenshots.'],
    ],
  },
  '/guides/tallyprime-setup': {
    title: 'Connect TallyPrime to Syncora',
    description: 'Set up the Windows connector on the computer running TallyPrime, then open the synced company on your phone or in a browser.',
    sections: [
      ['1. Open the company in TallyPrime', 'Use the Windows PC that runs TallyPrime. Open the company you want to sync and check that the local Tally connection is enabled. Keep Tally open while the connector reads the company.'],
      ['2. Sign in to the Windows connector', 'Download and install Syncora Connector. Sign in with the same Syncora account you use in the mobile app or web dashboard. Run Sync Now and check whether the company sync completed.'],
      ['3. Choose the synced company', 'Sign in on your phone or browser. Select the company and open the Day Book or Vouchers to check a recent entry against TallyPrime.'],
      ['If the company does not appear', 'Check the open company in Tally, the account used in the connector and the most recent sync status. If the sync failed, capture the error shown by the connector before contacting support.'],
    ],
  },
  '/guides/tally-ledger-on-mobile': {
    title: 'How to View Tally Party Ledgers on Mobile',
    description: 'Find customer and supplier transactions from a synced Tally company using Syncora on mobile or web.',
    sections: [
      ['Find the party', 'Sign in, select your synced company, and open Parties or Ledgers. Search by the customer or supplier name as it appears in Tally.'],
      ['Choose the reporting period', 'Select the financial year or date range and review the debit and credit entries. Check the latest sync before relying on the figures for a payment or follow-up.'],
      ['Download a ledger statement', 'Use the ledger PDF export and choose the dates you want. Compare any unverified or unexpected opening and closing balance with the original ledger in Tally before sharing it.'],
      ['Check a particular entry', 'Look up the voucher date, type and number in both Syncora and Tally. If an entry was just edited in Tally, check the next connector sync before comparing it again.'],
    ],
  },
  '/for-accountants': {
    title: 'Syncora for Chartered Accountants and Accounting Teams',
    description: 'Review synced Tally vouchers, party balances, day book entries and reports on mobile and web.',
    sections: [
      ['Review a client’s company', 'Set up the Windows connector on the client’s Tally computer with their permission. Select the connected company and financial year before reviewing vouchers or ledgers.'],
      ['Use the latest sync for review', 'Check the last successful sync, then use voucher numbers and dates to compare entries with Tally. For month-end review, resolve differences against the original books before sharing statements.'],
      ['Try Syncora with a client', 'New accounts can start with a 90-day trial. Contact Syncora for a short demo of company setup, ledger review and the Windows connector.'],
    ],
  },
  '/vs/livekeeping': {
    title: 'Syncora vs LiveKeeping for Tally on Mobile',
    description: 'Compare Syncora and LiveKeeping for viewing TallyPrime and Tally ERP 9 data on mobile and web: what each product does, where it goes further, and how to choose.',
    sections: [
      ['The short answer', 'Both products connect to the Tally computer and show the synced company on a phone. LiveKeeping is the larger suite: it adds entry creation, e-invoicing, e-Way bills, payment reminders and backup, and it is run by an IndiaMART company. Syncora is a narrower product built around reviewing a synced company from Android or a browser, with party ledgers, vouchers, reports, ledger PDFs and optional WhatsApp alerts.'],
      ['What Syncora covers', 'Connect TallyPrime or Tally ERP 9 with the Windows connector, select the company in the app, and review the day book, vouchers, party ledgers, outstandings, stock and financial reports. Sync stays read-only, so your books are never edited by the app, and new accounts start with a 90-day trial.'],
      ['Where LiveKeeping goes further', 'LiveKeeping also handles compliance work such as GST e-invoices and e-Way bills, entry creation from the phone, automated SMS or email reminders and scheduled data backup. If those are the reason you are buying, compare their current plans directly on livekeeping.com, since pricing and features change.'],
      ['How to choose', 'If your team needs entry creation and GST filing from the phone, a full accounting suite fits better. If you mainly need to check vouchers, ledgers, outstandings and reports while away from the accounting PC, a read-only tool like Syncora keeps the setup simpler. Many businesses run Syncora next to Tally rather than replacing anything.'],
      ['Try both, then decide', 'Both products publish trial periods: check the current terms on each site. Start a Syncora trial, run the Windows connector against one company, and compare the ledger and voucher screens you use daily before paying for either.'],
      ['Setup and day-to-day effort', 'Both products need a Windows connector installed on the computer that runs Tally, and both read the company you open there. Syncora keeps setup to one connector and a sign-in; LiveKeeping adds optional compliance and reminder modules you can leave switched off until you need them.'],
      ['Pricing and how each one bills', 'Syncora publishes monthly, six-month and yearly plans for an account, and new accounts get a 90-day trial. LiveKeeping publishes yearly and three-year plans with feature tiers from read-only access upwards, so the price depends on which modules you need. Confirm both on the day you buy, since plans change.'],
      ['Data handling', 'Neither product replaces Tally: your books stay in Tally and the synced copy is what the phone reads. Syncora syncs read-only, so no entry can be created or edited from the app. LiveKeeping allows entry creation, which suits teams that want to post transactions away from the accounting PC.'],
      ['Support', 'Both companies offer email and phone support during business hours; Syncora also lists its support hours and contact details on the support page. Keep the connector version and the last successful sync time ready when you raise a ticket, since that is what both teams ask for first.'],
    ],
  },
  '/vs/bizanalyst': {
    title: 'Syncora vs Biz Analyst for Tally on Mobile',
    description: 'Compare Syncora and Biz Analyst for TallyPrime and Tally ERP 9 on mobile: offline data, per-device pricing, entry creation and read-only reporting.',
    sections: [
      ['The short answer', 'Both products sync a Tally company so a phone or browser can show the same vouchers, ledgers and reports. Biz Analyst stores the synced copy on the device and is priced per device, with sales-team features such as check-in, order entry and reminders. Syncora is a web-based dashboard for Android and the browser, priced per account, with read-only sync and a 90-day trial.'],
      ['What Syncora covers', 'Sign in on Android or any browser, select your synced company, then review the day book, vouchers, party ledgers, outstandings, stock and financial statements. Ledgers export as PDF, and optional WhatsApp alerts can send voucher PDFs and a daily summary. Data stays read-only.'],
      ['Where Biz Analyst goes further', 'Biz Analyst has a longer feature list for field sales teams: offline access to the synced data, creating sales and purchase orders from the phone, geo-tagged customer visits, and per-user permissions for sales staff. Check bizanalyst.com for current plans and device pricing.'],
      ['How to choose', 'Choose per device when each salesperson needs their own offline copy and entry tools. Choose per account when the people who need access work from different devices and mainly review data. Also compare how each product handles multiple companies and how often it syncs.'],
      ['Try both, then decide', 'Install both trials on the same company and compare a customer ledger, a sales voucher and last month\'s sales report side by side. The product that matches your daily screen matters more than the longest feature list.'],
      ['Setup and day-to-day effort', 'Both need a connector on the Windows PC running Tally. Biz Analyst then copies the company to each phone, so every device holds its own copy and needs its own login. Syncora keeps one synced copy in the cloud and the phone reads it, so adding a device is just another sign-in.'],
      ['Pricing and how each one bills', 'Biz Analyst prices per device per year, with multi-year discounts and additional devices sold separately. Syncora prices per account with monthly, six-month and yearly plans, and new accounts get a 90-day trial. Check both sites on the day you buy.'],
      ['Data handling', 'Your Tally books stay untouched in both products. Biz Analyst is built for offline use, so the synced data lives on the phone. Syncora syncs read-only to the cloud and reads it from the app or browser, which means the data follows the login rather than the handset.'],
      ['Which one fits which team', 'A field sales team that needs order entry, check-ins and a copy of the data without a network is the case Biz Analyst is designed for. An owner or accountant who reviews vouchers, ledgers and reports across devices is the case Syncora is designed for.'],
    ],
  },
};

export default function SyncoraGuidePage() {
  const path = useLocation().pathname.replace(/\/+$/, '');
  const guide = guides[path as keyof typeof guides];
  if (!guide) return null;

  return (
    <PublicPageLayout badge="Syncora guides" title={guide.title} description={guide.description}
      canonicalPath={path} icon={BookOpen}>
      <div className="mx-auto max-w-3xl space-y-6">
        {guide.sections.map(([title, text]) => (
          <section key={title} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
            <h2 className="text-xl font-bold">{title}</h2>
            <p className="mt-2 text-sm leading-7 text-[var(--on-surface-variant)]">{text}</p>
          </section>
        ))}
        <nav className="flex flex-wrap gap-4 text-sm font-semibold text-[var(--primary)]" aria-label="Related Syncora resources">
          {path === '/guides/tallyprime-setup' && <a href={APP_INFO.pcDownloadUrl}>Download the Windows connector</a>}
          {Object.entries(guides).filter(([url]) => url !== path).map(([url, page]) => <Link key={url} to={url}>{page.title}</Link>)}
          <Link to="/pricing">Plans and trial</Link>
          <Link to="/contact">Request a demo or contact support</Link>
        </nav>
      </div>
    </PublicPageLayout>
  );
}
