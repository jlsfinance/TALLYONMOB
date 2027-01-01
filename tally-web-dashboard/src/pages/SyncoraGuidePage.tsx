import CustomerReviews from '../components/common/CustomerReviews';
import { ArrowRight, BookOpen, Download } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import PublicPageLayout from '../components/common/PublicPageLayout';
import { APP_INFO } from '../config/appInfo';
import { pageFaqs, pricingLine } from '../config/searchPages.mjs';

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
  recommendation?: string;
  extraLinks?: Array<{ to: string; label: string }>;
}

const guides: Record<string, GuideEntry> = {
  '/guides/tally-on-mobile-reddit': {
    title: 'Tally on mobile: the questions Reddit asks, answered honestly',
    description: 'You can check Tally balances, stock and vouchers on a phone using Syncora while Tally runs on Windows. Syncora is an independent companion. These are our answers to common buying questions, paraphrased for this guide. They are not Reddit quotes, reviews or endorsements.',
    sections: [{
      title: 'When would we choose remote desktop instead?',
      text: 'If your accountant needs every desktop menu or a custom Tally add-on, test remote access to the office PC. For a collection call, we would first try a synced ledger. Compare one invoice, one receipt and the closing balance before deciding which workflow fits.',
    }],
    extraLinks: [
      {to:'/guides/tallyprime-setup',label:'Connect TallyPrime on Windows'},
      {to:'/guides/tally-erp-9-on-mobile',label:'Check Tally.ERP 9 compatibility'},
      {to:'/guides/tally-voucher-entry-on-mobile',label:'Enter and reconcile a voucher'},
    ],
  },
  "/guides/tally-voucher-entry-on-mobile": {
    "title": "Tally voucher entry on mobile",
    "description": "To enter a sales voucher in Tally from your mobile, open your company in Syncora, choose Sales, select the party and item, check GST and save. Send the voucher through the Windows connector, then match the amount and party in Tally’s Day Book.",
    "sections": [
      {
        "title": "Which voucher type should I choose?",
        "text": "Use Sales when you bill a customer, Purchase for a supplier bill and Receipt when money comes in. Check the types enabled for your company before you begin."
      },
      {
        "title": "How do I enter the details?",
        "text": "1. Choose the party ledger and voucher date. 2. For an item invoice, select the item and check quantity and rate. 3. Compare GST and the final total with the invoice. For a receipt, check the cash or bank ledger and amount. 4. Save after checking the company name."
      },
      {
        "title": "When does it reach Tally?",
        "text": "We recommend using the connector instead of keeping a parallel ledger. Your accountant can reconcile one set of books in Tally. A mobile save alone does not confirm posting. Keep the company open in Tally and the connector connected while sending."
      },
      {
        "title": "How do I check Day Book?",
        "text": "Open Day Book in Tally for the voucher date. Compare the type, party, reference and total. If the entry is missing, check the connector before sending again."
      },
      {
        "title": "How do I correct a mistake and check edit history?",
        "text": "Before posting, correct the details on the entry form. After posting, ask the authorised accountant to correct the original in Tally and sync again. Review Tally’s Edit Log where available and enabled. Keep the original reference for reconciliation."
      }
    ],
    "extraLinks": [
      { to: '/features/mobile-voucher-entry', label: 'Explore mobile voucher entry and sync status' },
      { "to": "/guides/tally-on-mobile-reddit", "label": "Tally on mobile and Reddit buyer questions" },
      {
        "to": "/guides/tally-day-book-on-mobile",
        "label": "How do I check Tally Day Book on mobile?"
      },
      {
        "to": "/guides/tally-gst-report-on-mobile",
        "label": "How do I check a Tally GST report on mobile?"
      }
    ]
  },
  "/guides/tally-day-book-on-mobile": {
    "title": "How do I check Tally Day Book on mobile?",
    "description": "Open Day Book in Syncora, choose the synced Tally company and select the voucher date. Filter by voucher type and search for the party. Open the matching entry to check its reference and amount against the invoice or receipt in your hand.",
    "sections": [
      {
        "title": "Which date should I check?",
        "text": "Start with the date printed on the voucher. If the accountant entered a backdated sale today, looking only at today’s transactions can hide it."
      },
      {
        "title": "How do I check the daily handover?",
        "text": "We recommend comparing sales and receipts separately. A credit sale increases billing without adding cash to the till."
      }
    ],
    "recommendation": "For a shift handover, compare the last sale and last receipt separately. A matching sales total can hide a missing receipt.",
    "extraLinks": [
      {
        "to": "/guides/tally-voucher-entry-on-mobile",
        "label": "Tally voucher entry on mobile"
      },
      {
        "to": "/guides/tally-ledger-on-mobile",
        "label": "How do I check a party balance in Tally on mobile?"
      }
    ]
  },
  "/guides/tally-ledger-on-mobile": {
    "title": "How do I check a party balance in Tally on mobile?",
    "description": "Open Party Ledgers in Syncora, select your Tally company and search for the customer or supplier by ledger name. Choose the period and read the closing balance, including its debit or credit sign. Check the last receipt or payment before quoting a figure.",
    "sections": [
      {
        "title": "Which balance should I quote?",
        "text": "Use the closing balance for the agreed date. We recommend reading it with the party’s recent transactions so an advance is visible before you discuss the next payment."
      }
    ],
    "recommendation": "When a customer disputes a balance, share the opening balance and the entries for the disputed period. A screenshot of the final number gives them little to reconcile.",
    "extraLinks": [
      {
        "to": "/guides/tally-outstanding-on-mobile",
        "label": "How do I see Tally outstanding reports on mobile?"
      },
      {
        "to": "/guides/tally-payment-reminder",
        "label": "How do I send a payment reminder from Tally?"
      }
    ]
  },
  "/guides/tally-outstanding-on-mobile": {
    "title": "How do I see Tally outstanding reports on mobile?",
    "description": "Open the outstanding report in Syncora for your synced Tally company. Choose receivables for amounts customers owe you or payables for amounts due to suppliers. Review the ageing breakdown and check each party’s recent payments before deciding which overdue bills need attention.",
    "sections": [
      {
        "title": "How should I prioritise collections?",
        "text": "Start with overdue receivables. We suggest checking the oldest unpaid bill before the largest balance because a large current invoice may still be within terms."
      },
      {
        "title": "How do I plan supplier payments?",
        "text": "Read payables separately. Compare due dates with available funds and confirm any recent bank transfer against the supplier ledger."
      }
    ],
    "recommendation": "We would start a collection call with the oldest undisputed invoice. A large total can include bills that are still within credit terms.",
    "extraLinks": [
      {
        "to": "/guides/tally-ledger-on-mobile",
        "label": "How do I check a party balance in Tally on mobile?"
      },
      {
        "to": "/guides/tally-payment-reminder",
        "label": "How do I send a payment reminder from Tally?"
      }
    ]
  },
  "/guides/tally-payment-reminder": {
    "title": "How do I send a payment reminder from Tally?",
    "description": "Check receivables in Syncora for the synced Tally company, select the customer and verify the unpaid amount against the latest receipt. Open Payment Reminders, confirm the contact and review the invoice reference, due date and balance before sending the reminder to your customer.",
    "sections": [
      {
        "title": "What should the reminder say?",
        "text": "We recommend naming the invoice and the remaining amount. For example, “Could you confirm the payment date for invoice [reference]? Our records show [balance] due on [date]. Please share the reference if already paid.”"
      },
      {
        "title": "When should I wait?",
        "text": "If a customer reports a transfer, check the bank entry and bill allocation with your accountant first."
      }
    ],
    "recommendation": "If a customer sends a payment screenshot, pause the reminder and reconcile the bank receipt first. A second request for a paid bill costs more trust than a short delay.",
    "extraLinks": [
      {
        "to": "/guides/tally-outstanding-on-mobile",
        "label": "How do I see Tally outstanding reports on mobile?"
      },
      {
        "to": "/guides/tally-ledger-on-mobile",
        "label": "How do I check a party balance in Tally on mobile?"
      }
    ]
  },
  "/guides/tally-stock-on-mobile": {
    "title": "How do I check Tally Stock Summary on mobile?",
    "description": "Open Stock Summary in Syncora for the synced Tally company. Find the item by its exact stock name and check the closing quantity and unit. Compare recent purchases and sales with the last completed sync before promising a delivery date to a customer.",
    "sections": [
      {
        "title": "Which quantity can I promise?",
        "text": "We treat stock in the books as a starting point. Check physical reservations with the warehouse if orders are set aside before dispatch."
      },
      {
        "title": "How should I investigate a mismatch?",
        "text": "Compare the same item, date and unit in Tally. Check whether the latest inward delivery has a purchase voucher."
      }
    ],
    "recommendation": "Use synced stock as a starting point for a promise. Confirm reservations and dispatches with the warehouse before agreeing to deliver the last units.",
    "extraLinks": [
      {
        "to": "/guides/tally-voucher-entry-on-mobile",
        "label": "Tally voucher entry on mobile"
      },
      {
        "to": "/guides/tally-day-book-on-mobile",
        "label": "How do I check Tally Day Book on mobile?"
      }
    ]
  },
  "/guides/tally-gst-report-on-mobile": {
    "title": "How do I check a Tally GST report on mobile?",
    "description": "Open GST Reports in Syncora for the synced Tally company and choose the tax period you want to review. Compare the tax figures with the corresponding records in Tally. If a total looks wrong, trace the underlying sales and purchase vouchers before filing.",
    "sections": [
      {
        "title": "What should I compare first?",
        "text": "Check the registration and period, then compare taxable value separately from GST. A matching invoice total can hide a difference in tax allocation."
      },
      {
        "title": "How should I handle adjustments?",
        "text": "We recommend checking credit notes and backdated corrections in Tally before signing off on a month. Sync again after corrections."
      }
    ],
    "recommendation": "We use mobile GST figures to spot differences. Before filing, compare the source vouchers and portal data with your accountant, especially after a credit note.",
    "extraLinks": [
      {
        "to": "/guides/tally-voucher-entry-on-mobile",
        "label": "Tally voucher entry on mobile"
      },
      {
        "to": "/guides/tally-day-book-on-mobile",
        "label": "How do I check Tally Day Book on mobile?"
      }
    ]
  },
  "/guides/tallyprime-setup": {
    "title": "How do I use TallyPrime on mobile?",
    "description": "Keep TallyPrime running on your Windows computer with the company open. Enable ODBC on port 9000, sign in to Syncora Connector and choose Sync Now. Sign in to Syncora on your phone with the same account and select the company to review reports.",
    "sections": [
      {
        "title": "How do I check the first sync?",
        "text": "Compare one familiar party ledger and a recent Day Book entry with TallyPrime. We recommend this check before sharing figures with a colleague."
      },
      {
        "title": "What stays on the computer?",
        "text": "TallyPrime runs on Windows. The phone displays the synced company through Syncora. Keep the connector available for updates."
      }
    ],
    "recommendation": "For the first sync, choose one familiar company and reconcile a recent voucher before connecting the others. A successful connection alone cannot tell you whether you selected the right books.",
    "extraLinks": [
      { "to": "/guides/tally-on-mobile-reddit", "label": "Tally on mobile and Reddit buyer questions" },
      {
        "to": "/guides/tally-ledger-on-mobile",
        "label": "How do I check a party balance in Tally on mobile?"
      },
      {
        "to": "/guides/tally-day-book-on-mobile",
        "label": "How do I check Tally Day Book on mobile?"
      }
    ]
  },
  "/guides/tally-erp-9-on-mobile": {
    "title": "How do I use Tally ERP 9 on mobile?",
    "description": "Open your company in Tally ERP 9 on Windows and connect it to Syncora using the Windows connector. Sync the company, then sign in on mobile with the same account. Select the correct financial year and compare a recent ledger entry with ERP 9.",
    "sections": [
      {
        "title": "Which company should I open?",
        "text": "Older ERP 9 installations can have several copies of the same company. We suggest checking the data path with your accountant before syncing an archived year."
      },
      {
        "title": "How do I verify the figures?",
        "text": "Compare the last voucher date and closing balance for a familiar supplier. A matching name alone can lead you to an older copy."
      }
    ],
    "recommendation": "If your immediate goal is checking balances, try the existing ERP 9 company first. Test write-back separately with a sample voucher before deciding whether you need a migration.",
    "extraLinks": [
      { "to": "/guides/tally-on-mobile-reddit", "label": "Tally on mobile and Reddit buyer questions" },
      {
        "to": "/guides/tally-ledger-on-mobile",
        "label": "How do I check a party balance in Tally on mobile?"
      },
      {
        "to": "/guides/tally-outstanding-on-mobile",
        "label": "How do I see Tally outstanding reports on mobile?"
      }
    ]
  },
  '/product-overview': {
    title: 'How the Syncora Tally mobile app works',
    description: 'Syncora connects a TallyPrime or Tally.ERP 9 company to a dashboard for Android and the web. It is built for business owners and accountants who need to review Tally data away from the accounting PC.',
    sections: [
      { title: 'Where does my data come from?', text: 'Syncora Connector runs on the Windows PC that can reach TallyPrime or Tally.ERP 9. The connector syncs the selected company over read-only XML/ODBC to your Syncora account. Sign in on Android or in a web browser and open that company.' },
      { title: 'What can I check on my phone?', text: 'Open Day Book for multi-date vouchers, Parties for customer or supplier ledgers and aging, Stock for item summaries, and financial statements including Trial Balance, period-accurate Profit & Loss, and Balance Sheet.' },
      { title: 'Do I need TallyPrime on my phone?', text: 'The phone uses synced data through Syncora. TallyPrime and the Windows connector are needed on the accounting side to send new changes. Check the last successful sync to see how recent the dashboard data is.' },
      { title: 'Tally to WhatsApp automation', text: 'Send new vouchers as WhatsApp PDFs. With party sending enabled, you receive a summary by party and voucher number plus copies of unsent PDFs.' },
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
    title: "Why is my Tally company missing or out of date on mobile?",
    description: "Open the correct company in Tally on Windows, confirm the financial year and check the connector’s last successful sync. If a voucher is missing, match its date and reference in Day Book first. We recommend checking the source before reinstalling anything.",
    sections: [
      { title: '1. Check the open company and financial year', text: 'Compare the company loaded in TallyPrime with the active company in Syncora. Verify the financial year and Day Book date range first, because a date filter often hides valid entries.' },
      { title: '2. Where does Error Code 6000 appear?', text: 'Save the exact message and note the action that triggered it. Pause sync and try opening the company in TallyPrime on the same PC. If opening fails, preserve a separate backup and contact Tally support with the release number and the full message. The code alone does not identify a port problem.' },
      { title: 'If only the connector cannot connect', text: 'Check the TallyPrime connectivity settings and compare the configured server port with the connector. Use 9000 only if that is the port Tally shows. Keep the connection local. Do not expose your accounting port to the internet.' },
      { title: 'If licence verification pauses sync', text: 'Check connectivity and use Refresh License Status before signing out. If the connector explicitly asks you to sign in again, use the account that owns the company. After verification, check the last completed sync and find the existing invoice before attempting to post it again.' },
      { title: '3. Identify when Memory Access Violation (MAV) appears', text: 'Record the exact action that triggered the error and the TallyPrime release. If the company fails to open without Syncora running, resolve that issue first. Keep a separate backup before repairs and use the TallyHelp instructions for that specific error.' },
      { title: '4. USB pen drive and multi-path company switching', text: 'When accountants open companies from a removable USB pen drive or switched local path, verify you run Syncora Connector+ and keep only the intended company open during sync so vouchers map to the right cloud company ID.' },
      { title: '5. Check the last connector run and compare a voucher', text: 'Check the latest sync status and timestamp in Syncora Connector, then match a single known voucher number, date, and amount between TallyPrime and Syncora to verify incremental sync is current.' },
      { title: '6. Share details with support (without credentials)', text: 'Include the connector version, company name, last successful sync timestamp, and exact error text. Never include passwords, OTPs, or access tokens in screenshots.' },
    ],
    extraLinks: [
      { to: '/guides/tallyprime-setup', label: "Set up TallyPrime on mobile" },
      { to: '/guides/tally-day-book-on-mobile', label: "Match a voucher in Day Book" },
      { to: '/resources/enable-tally-odbc-port-9000', label: 'How to enable Tally ODBC Port 9000' },
      { to: 'https://help.tallysolutions.com/memory-access-violation-errors/', label: 'TallyHelp guidance for MAV errors' },
      { to: '/resources/tally-memory-access-violation-fix', label: 'Fix TallyPrime Memory Access Violation (MAV)' },
    ],
  },
  '/guides/tally-whatsapp-automation': {
    title: "Tally to WhatsApp automation for invoices and receipts",
    description: "Send new voucher PDFs from TallyPrime or Tally.ERP 9 to the mobile number in each party ledger. Syncora gives you a WhatsApp summary showing which messages went out and which need attention. You also get a copy of each unsent PDF so you can follow up.",
    table: {
      caption: 'Example owner summary · 3 sent, 1 unsent',
      headers: ['Party', 'Voucher', 'WhatsApp status'],
      rows: [
        ['Sharma Store', 'Sales #101', '✅ Sent'],
        ['Gupta Agency', 'Receipt #42', '✅ Sent'],
        ['Verma Traders', 'Payment #18', '❌ No mobile number'],
        ['Jain Brothers', 'Credit Note #7', '✅ Sent'],
      ],
    },
    sections: [
      { title: 'Connect Tally and link WhatsApp', text: 'Install the Syncora Windows connector on the PC running Tally. Open your company and complete the first sync. In the connector, choose Open WhatsApp QR. On your phone, open WhatsApp, select Linked devices and scan the code.' },
      { title: 'Choose the vouchers to send', text: 'Verify the mobile numbers in your party ledgers. Under WhatsApp settings, select the voucher types you want to send and enable auto-send to parties. Test with a number you control. The connector processes new vouchers during incremental syncs, so it will not send your entire invoice history.' },
      { title: 'What does the party receive?', text: 'Sharma Store receives a Hindi message with the sales bill number, date, amount and the attached PDF. For example, “श्री गणेश ट्रेडर्स की तरफ से आपका बिल (Sales) #101 तैयार है और हमने PDF साथ में भेज दी है।”' },
      { title: 'What if a message fails?', text: 'In the example above, Verma Traders has no mobile number. You get the Payment #18 PDF on your linked WhatsApp, followed by the itemized summary. Correct the number in Tally and share the missed PDF manually. If a PDF cannot be created, you get a text alert instead.' },
    ],
    extraLinks: [
      { to: '/guides/tally-invoice-pdf-on-mobile', label: "Share one invoice manually" },
      { to: '/guides/tally-payment-reminder', label: "Follow up on unpaid invoices" },
      { to: '/guides/tallyprime-setup', label: 'Install Windows Connector & pair WhatsApp' },
      { to: '/pricing', label: 'View plans (90-day trial included)' },
    ],
  },
  '/guides/tally-reports-on-mobile': {
    title: "How do I check Tally profit and loss on mobile?",
    description: "Choose the synced company in Syncora, open Profit and Loss and set the same start and end dates as in Tally. Compare sales, purchases and expenses before relying on net profit. We recommend reconciling one completed period before using a current estimate.",
    sections: [
      { title: 'Period-accurate financial statements for any FY', text: 'Unlike tools that only show today’s closing balance even when you select a past financial year, Syncora computes period movement from voucher ledger entries anchored cleanly to opening balances so FY 2024-25 and mid-year views stay accurate.' },
      { title: 'Complete Trial Balance & Group Drill-Down', text: 'Inspect opening balance, period debit/credit totals, and closing balance across primary groups and individual ledgers — essential for CA reviews, audits, and tax finalization.' },
      { title: 'Full-range Day Book with voucher filters', text: 'Browse single-day or multi-month Day Book entries on phone or desktop, filter by voucher type or search text, and verify debit/credit totals quickly.' },
      { title: 'Receivables/Payables aging and GST summaries', text: 'Track FIFO overdue customer bills, supplier payables, stock item valuations, and GST register summaries directly from the dashboard.' },
    ],
    extraLinks: [
      { to: '/guides/tally-gst-report-on-mobile', label: "Reconcile the GST report" },
      { to: '/guides/tally-day-book-on-mobile', label: "Match a voucher in Day Book" },
      { to: '/for-accountants', label: 'Syncora workflow for CAs & accountants' },
      { to: '/guides/tally-ledger-on-mobile', label: 'Download party ledger PDFs' },
    ],
  },
  '/ca-partners': {
    title: 'CA partnership enquiries',
    description: 'Explore Syncora with your accounting practice before recommending it to a client.',
    sections: [
      {title:'Start with a sample company', text:'Open the demo, review a party ledger and compare a Trial Balance. For a client pilot, obtain permission first and agree who can view reports or send entries to Tally.'},
      {title:'Tell us about your practice', text:'Send your name, city, approximate number of clients and the workflows you want to test. Leave out client names, GST numbers and company backups.'},
      {title:'Referral and commission terms', text:'This is an enquiry, not enrolment. No commission is promised. Ask for written eligibility, payout and cancellation terms before making a referral.'},
    ],
    extraLinks: [
      {to:'/contact?topic=ca-partner',label:'Send a CA partnership enquiry'},
      {to:'/for-accountants',label:'Review the accountant workflow'},
    ],
  },
  '/for-salesmen': {
    title: 'Syncora for field sales teams',
    description: 'Check outstanding balances before a visit, take a draft order and export a visit report from your phone.',
    sections: [
      {title:'Before a collection',text:'Check the company and last sync time. Compare the latest receipt against the outstanding amount before asking a customer to pay.'},
      {title:'At the shop',text:'With voucher creation access, open Field visits. Enter the shop name and check in. You can include your location once at arrival and again at departure. Add quantities and rates, then check out.'},
      {title:'Before closing the tab',text:'Visit drafts stay in the browser tab. They do not sync to Tally or a manager automatically. With report export access, save a CSV before closing the tab. Any coordinates you recorded are included.'},
    ],
    extraLinks:[{to:'/guides/tally-outstanding-on-mobile',label:'Check a party balance'},{to:'/guides/tally-stock-on-mobile',label:'Check stock before taking an order'}],
  },
  '/for-accountants': {
    title: 'Syncora for Chartered Accountants and Accounting Teams',
    description: 'Review client TallyPrime vouchers, Trial Balance, P&L, Balance Sheet, party balances, and multi-company exports on mobile and web.',
    sections: [
      { title: 'Review multiple client companies in one account', text: 'Install the Windows connector on each authorized client Tally PC and switch companies from one Syncora account without maintaining separate per-device licenses.' },
      { title: 'Verify period-accurate Trial Balance and financial reports', text: 'Open historical FY Trial Balance, Profit & Loss, Balance Sheet, and multi-month Day Book entries to spot mismatches before tax filings or client meetings.' },
      { title: 'Check access for each client', text: 'Review the companies assigned to each user and who may submit changes to Tally. Viewing a synced ledger and sending a voucher back through the connector are separate actions.' },
      { title: 'Month-end audit & reconciliation checklist', text: 'Confirm the last sync timestamp, verify Trial Balance debits vs credits, inspect edited vouchers, and download customer/supplier ledger PDFs directly from any browser.' },
    ],
    extraLinks: [
      { to: '/guides/tally-reports-on-mobile', label: 'How Trial Balance, P&L & Balance Sheet work' },
      { to: '/ca-partners', label: 'CA partnership enquiries' },
      { to: '/pricing', label: 'See CA-friendly per-account pricing' },
    ],
  },
  '/guides/tally-invoice-pdf-on-mobile': {
    title: "How do I share a Tally invoice PDF on WhatsApp?",
    description: "Open the sales voucher in Syncora, preview the invoice PDF and check the buyer, tax and amount. Choose the fields to include, then share the PDF through WhatsApp. We recommend sending a ledger statement instead when a customer needs the total across several invoices.",
    sections: [
      {
        title: "1. Find the right sales voucher",
        text: "Select the company and open Sales. Match the party, invoice number, date and total against Tally. Invoice numbers can repeat across financial years. Open the matching invoice and wait for the item rows to appear."
      },
      {
        title: "2. Choose the fields on the PDF",
        text: "Open the settings icon in invoice preview. Choose the details to display and save your selection. Review the buyer name, quantities, discounts and total. If a value is wrong, check the original entry and the last completed sync before exporting."
      },
      {
        title: "3. Add a signature or company seal",
        text: "In Payment & Footer, keep the company name and signature visible. An authorised manager can draw a signature, upload a cropped photo or enable the automatic company seal. Preview the sales PDF before saving company settings. Reprints also use the saved settings."
      },
      {
        title: "4. Check the UPI QR code",
        text: "To include a payment QR, set the UPI ID for this company and enable the QR option in invoice settings. Download a sample and scan it to check the displayed payee and amount. You can close the payment screen without paying."
      },
      {
        title: "5. Download or send a copy",
        text: "Download saves a PDF. Share PDF opens the sharing options available on your device. To use WhatsApp, confirm the party number and check the attachment before sending. On a computer you can also attach the downloaded PDF yourself."
      },
      {
        title: "When a customer needs the full statement",
        text: "A single invoice shows one sale. For example, an ₹8,000 invoice followed by a ₹3,000 receipt still shows the ₹8,000 sale. For the remaining ₹5,000, share a ledger statement covering both dates, assuming there are no other entries or opening dues."
      }
    ],
    extraLinks: [
      { to: '/features/invoice-signature', label: 'Adjust a signature photo on a sales PDF' },
      { to: '/features/company-seal', label: 'Choose a company seal design' },
      { to: '/guides/tally-ledger-on-mobile', label: "Check the closing party balance" },
      { to: '/guides/tally-whatsapp-automation', label: "Set up automatic invoice delivery" },
      {
        to: "/resources/check-customer-ledger-pdf-before-sending",
        label: "Check a statement before sending"
      }
    ]
  },
  '/guides/tally-mobile-hindi': {
    title: "Tally को मोबाइल में कैसे चलाएँ?",
    description: "फोन पर TallyPrime इंस्टॉल करने की ज़रूरत नहीं है। Windows कंप्यूटर पर Tally में अपनी कंपनी खोलें। Syncora Connector में उसी कंपनी को सिंक करें। फोन पर उसी खाते से लॉगिन करके पार्टी का लेजर या स्टॉक देखें। ग्राहक को बकाया बताने से पहले आखिरी रसीद और सिंक का समय ज़रूर जाँचें।",
    sections: [
      {
        title: "पहली बार कंपनी कैसे जोड़ें",
        text: "जिस कंप्यूटर पर Tally चलता है, वहाँ अपनी कंपनी खोलें। Syncora का Windows Connector इंस्टॉल करें और साइन इन करें। सही कंपनी चुनकर पहला सिंक पूरा होने दें। फिर उसी खाते से Android ऐप या ब्राउज़र में साइन इन करके कंपनी चुनें।"
      },
      {
        title: "पहला सिंक सही हुआ या नहीं?",
        text: "कंप्यूटर पर Day Book में आखिरी बिक्री का नंबर, तारीख और रकम लिख लें। मोबाइल पर उसी वित्तीय वर्ष में वही तारीख खोलें। तीनों बातें मिलती हों तो पार्टी के खाते में आखिरी भुगतान भी जाँचें।"
      },
      {
        title: "ग्राहक का बकाया कैसे जाँचें",
        text: "Parties में ग्राहक का नाम खोजें। मिलते-जुलते नाम हों तो मोबाइल नंबर भी जाँचें। तारीख चुनकर पहले का बकाया, बिक्री और रिसीट देखें। मान लीजिए पहले ₹8,400 बाकी थे, फिर ₹30,000 की बिक्री हुई और ₹12,000 मिले। कोई और एंट्री नहीं है तो अब ₹26,400 लेने हैं।"
      },
      {
        title: "बिल या पूरा हिसाब कैसे भेजें",
        text: "एक बिल भेजने के लिए Sales में सही तारीख और बिल नंबर खोलें। PDF में आइटम और रकम जाँचें। WhatsApp पर भेजने से पहले ग्राहक का नंबर मिला लें। पूरे महीने का हिसाब भेजना हो तो पार्टी का लेजर खोलें, तारीखें चुनें और Share PDF दबाएँ।"
      },
      {
        title: "फोन पर पुराना डेटा दिखे तो",
        text: "पहले देखें कि पिछला सिंक कब पूरा हुआ था। कंप्यूटर पर सही कंपनी खुली है या नहीं, यह जाँचें। नया सिंक पूरा होने पर फोन में वही कंपनी और वित्तीय वर्ष दोबारा देखें।"
      }
    ],
    extraLinks: [
      { to: '/guides/tallyprime-setup', label: "कंप्यूटर पर TallyPrime सेट करें" },
      { to: '/hindi/sync-kaise-check-kare', label: "नया बिल मोबाइल पर नहीं दिख रहा?" },
      { to: '/hindi/bill-discount-gst', label: "बिल में छूट और GST मिलाएँ" },
      { to: '/hindi/pricing', label: "मोबाइल ऐप की कीमत देखें" },
      { to: '/hindi', label: "सभी हिंदी गाइड देखें" },
      { to: '/guides/tally-ledger-on-mobile', label: "पार्टी का अंतिम बैलेंस जाँचें" },
      {
        to: "/#try",
        label: "बिना लॉगिन डेमो देखें"
      }
    ]
  },
  '/vs/livekeeping': {
    title: "Syncora vs LiveKeeping for Tally on mobile",
    description: "Compare the reports, trial periods and sharing options that matter when an owner checks Tally away from the office.",
    table: {
      caption: "What to compare during a LiveKeeping and Syncora trial",
      headers: [
        "Workflow",
        "Syncora",
        "LiveKeeping"
      ],
      rows: [
        [
          "Free trial",
          "90 days",
          "7 days"
        ],
        [
          "Billing",
          "₹999/year per account + 18% GST",
          "₹2,400 / ₹3,750 / ₹5,250 per year, taxes extra"
        ],
        [
          "GST documents",
          "View synced IRNs and e-way bill details. Complete issuance on an authorised portal.",
          "Check e-invoice and e-way bill eligibility by plan."
        ],
        [
          "Reports",
          "Day Book, party ledgers, Trial Balance and Profit & Loss",
          "Advertises over 35 reports and dashboards"
        ],
        [
          "Customer follow-up",
          "Share an invoice or ledger PDF. Configure WhatsApp automation separately.",
          "Share ledgers on WhatsApp and send payment reminders"
        ]
      ]
    },
    sections: [
      {
        title: "Compare report access for the same role",
        text: "LiveKeeping lists over 35 reports and PDF sharing. In Syncora, try Day Book, a party ledger and Profit & Loss. Use a staff login on each service to check whether the user can share a permitted statement without seeing restricted reports."
      },
      {
        title: "Try a collection call",
        text: "Pick a sample account with an opening debit of ₹2,000, a sale of ₹6,000 and a receipt of ₹3,500. With no other entries the closing debit should be ₹4,500. Open the same period on each phone, check the receipt and export the ledger. Can you answer the customer without calling the office?"
      },
      {
        title: "Check which PDF the customer needs",
        text: "For a sales invoice, test the item rows, discount and payment QR in Syncora. If customers ask for an e-way bill or IRN, inspect the documents available on your LiveKeeping plan and compare a sample with the original. A UPI payment QR serves a different purpose."
      }
    ],
    extraLinks: [
      {
        to: "https://www.livekeeping.com/features/business-reports", label: "LiveKeeping report catalogue"
      },
      {
        to: "/tools/ledger-balance-check", label: "Check a sample closing balance"
      },
      {
        to: "https://www.livekeeping.com/",
        label: "LiveKeeping features and plans · prices checked 1 Jan 2027"
      },
      {
        to: "/resources/livekeeping-vs-biz-analyst-vs-syncora",
        label: "Compare all three apps"
      }
    ]
  },
  '/vs/bizanalyst': {
    title: "Syncora vs Biz Analyst for Tally on mobile",
    description: "Estimate the cost of a field team, then compare how a sales visit, receipt and follow-up work on each app.",
    table: {
      caption: "What to compare during a Biz Analyst and Syncora trial",
      headers: [
        "Workflow",
        "Syncora",
        "Biz Analyst"
      ],
      rows: [
        [
          "Free trial",
          "90 days",
          "7 days"
        ],
        [
          "Billing",
          "₹999/year per account + 18% GST",
          "₹3,300/year per device + 18% GST. Additional devices ₹3,000 each before tax."
        ],
        [
          "Sales visits",
          "Optional GPS check-in and check-out, draft orders and CSV reports in one browser tab. No central visit tracking or automatic order posting.",
          "Geo-tagged check-ins, sales orders and receipt entry"
        ],
        [
          "Customer follow-up",
          "Share an invoice or ledger PDF. Configure WhatsApp automation separately.",
          "Check coin charges for automated WhatsApp and SMS reminders"
        ]
      ]
    },
    sections: [
      {
        title: "What to check when reading Biz Analyst reviews",
        text: "Check whether a review covers the same plan and team size. Biz Analyst documents automatic outstanding reminders. In Syncora, distinguish sharing an invoice on WhatsApp from following up on an unpaid balance. Test a partial payment and check the amount still due before sending a reminder."
      },
      {
        title: "Price one real team",
        text: "Suppose two reps each use a phone and the owner uses a phone and a laptop. Ask both providers for a quote covering three people and those four devices. Include taxes, renewal cost and any company limits. Check the permissions available for each rep."
      },
      {
        title: "Follow one visit through to collection",
        text: "Choose a demo customer with ₹12,000 due. Check the balance, record a sample ₹5,000 receipt in a test company and verify the remaining ₹7,000 after sync. If a manager also needs proof of a visit, test the check-in report in Biz Analyst. For office review, open the same customer on the Syncora web dashboard."
      }
    ],
    extraLinks: [
      {
        to: "https://help.bizanalyst.in/biz-analyst-manual/features/automatic-payment-reminders", label: "Biz Analyst reminder instructions"
      },
      {
        to: "/pricing", label: "Check Syncora prices with GST"
      },
      {
        to: "https://bizanalyst.in/",
        label: "Biz Analyst features and plans · prices checked 1 Jan 2027"
      },
      {
        to: "/resources/livekeeping-vs-biz-analyst-vs-syncora",
        label: "Compare all three apps"
      }
    ]
  },
};

export default function SyncoraGuidePage() {
  const path = useLocation().pathname.replace(/\/+$/, '');
  const guide = guides[path];
  if (!guide) return null;
  const hindi = path === '/guides/tally-mobile-hindi';
  const faqs = pageFaqs[path] || [];

  return (
    <PublicPageLayout badge={hindi ? "Syncora हिंदी" : "Syncora guides"} title={guide.title} description={guide.description}
      canonicalPath={path} icon={BookOpen}>
      <div className="mx-auto max-w-3xl space-y-6">
        {path.startsWith('/guides/') && <nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/guides">Guides</a> / {guide.title}</nav>}
        {path === '/guides/tally-whatsapp-automation' &&
          <a href="/#whatsapp">Watch the Tally to WhatsApp demo →</a>}
        <a href="/live-demo">Open the sample company</a>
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
            {section.text.startsWith('1. ') ? (
              <ol className="mt-3 list-decimal pl-5 space-y-2 text-sm leading-7">
                {section.text.split(/(?:^| )\d+\. /).filter(Boolean).map(step => <li key={step}>{step}</li>)}
              </ol>
            ) : <p className="mt-2 text-sm leading-7 text-[var(--on-surface-variant)]">{section.text}</p>}
          </section>
        ))}

        <CustomerReviews page={path}/>
        {guide.recommendation && (
          <section className="border-l-2 border-[var(--primary)] pl-5">
            <h2 className="font-semibold">Syncora’s recommendation</h2>
            <p className="mt-2 leading-7">{guide.recommendation}</p>
          </section>
        )}

        {faqs.length > 0 && (
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
            <h2 className="text-xl font-bold">{hindi ? 'अक्सर पूछे जाने वाले सवाल' : 'Frequently asked questions'}</h2>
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
            <h2 className="text-lg font-bold">Start the 90-day free trial</h2>
            <p className="mt-1 text-sm text-[var(--on-surface-variant)]">{pricingLine}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/login" className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white">
              {hindi ? 'शुरू करें' : 'Get started'} <ArrowRight size={15} />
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
          {!guide.extraLinks?.some(item => item.to === "/#try") && <a href="/#try">Try the interactive demo</a>}
          <a href="/">Syncora home</a>
          <a href="/features">Explore Syncora features</a>
          <a href="/resources">All TallyPrime resources</a>
          <Link to="/pricing">Plans and trial</Link>
          <Link to="/contact">Request a demo or contact support</Link>
        </nav>
      </div>
    </PublicPageLayout>
  );
}
