import { ArrowRight, BookOpen, Download } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import PublicPageLayout from '../components/common/PublicPageLayout';
import { signupPath } from '../config/publicSales.mjs';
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
      { title: '3. Identify when Memory Access Violation (MAV) appears', text: 'Record the exact action that triggered the error and the TallyPrime release. If the company fails to open without Syncora running, resolve that issue first. Keep a separate backup before repairs and use the TallyHelp instructions for that specific error.' },
      { title: '4. USB pen drive and multi-path company switching', text: 'When accountants open companies from a removable USB pen drive or switched local path, verify you run Syncora Connector+ and keep only the intended company open during sync so vouchers map to the right cloud company ID.' },
      { title: '5. Check the last connector run and compare a voucher', text: 'Check the latest sync status and timestamp in Syncora Connector, then match a single known voucher number, date, and amount between TallyPrime and Syncora to verify incremental sync is current.' },
      { title: '6. Share details with support (without credentials)', text: 'Include the connector version, company name, last successful sync timestamp, and exact error text. Never include passwords, OTPs, or access tokens in screenshots.' },
    ],
    extraLinks: [
      { to: '/resources/enable-tally-odbc-port-9000', label: 'How to enable Tally ODBC Port 9000' },
      { to: 'https://help.tallysolutions.com/memory-access-violation-errors/', label: 'TallyHelp guidance for MAV errors' },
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
      { title: 'Trace a balance to its entries', text: 'Open a sale to check the item lines, then match the receipt date and amount against the same ledger. Look for returns or credit notes before chasing a difference.' },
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
      { title: 'Choose which PDFs to send', text: 'In the Windows connector, check the WhatsApp connection, enabled voucher types and recipients. An owner copy goes to the linked number. For customer delivery, enable party sending and verify the mobile number on the matching ledger.' },
      { title: 'Daily 8 PM closing business summary', text: 'When scheduled, owners receive an automated evening WhatsApp digest covering day sales, receipts collected, purchases, payments made, cash/bank snapshot, and key outstandings without opening a laptop.' },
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
      { title: 'Check access for each client', text: 'Review the companies assigned to each user and who may submit changes to Tally. Viewing a synced ledger and sending a voucher back through the connector are separate actions.' },
      { title: 'Month-end audit & reconciliation checklist', text: 'Confirm the last sync timestamp, verify Trial Balance debits vs credits, inspect edited vouchers, and download customer/supplier ledger PDFs directly from any browser.' },
    ],
    extraLinks: [
      { to: '/guides/tally-reports-on-mobile', label: 'How Trial Balance, P&L & Balance Sheet work' },
      { to: '/pricing', label: 'See CA-friendly per-account pricing' },
    ],
  },
  '/guides/tally-invoice-pdf-on-mobile': {
    title: "How to share a Tally invoice PDF on WhatsApp",
    description: "Use Syncora on Android or the web to send a single invoice, with an optional UPI QR code. Start with a sample bill to check the layout.",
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
        title: "3. Check the UPI QR code",
        text: "To include a payment QR, set the UPI ID for this company and enable the QR option in invoice settings. Download a sample and scan it to check the displayed payee and amount. You can close the payment screen without paying."
      },
      {
        title: "4. Download or send a copy",
        text: "Download saves a PDF. Share PDF opens the sharing options available on your device. To use WhatsApp, confirm the party number and check the attachment before sending. On a computer you can also attach the downloaded PDF yourself."
      },
      {
        title: "When a customer needs the full statement",
        text: "A single invoice shows one sale. For example, an ₹8,000 invoice followed by a ₹3,000 receipt still shows the ₹8,000 sale. For the remaining ₹5,000, share a ledger statement covering both dates, assuming there are no other entries or opening dues."
      }
    ],
    extraLinks: [
      {
        to: "/resources/check-customer-ledger-pdf-before-sending",
        label: "Check a statement before sending"
      }
    ]
  },
  '/guides/tally-outstanding-on-mobile': {
    title: "How much does your customer still owe?",
    description: "A customer may have paid since you shared the last invoice. Check the latest synced ledger before calling about an outstanding balance.",
    table: {
      caption: "Mehta Textiles · sample customer ledger",
      headers: [
        "Date",
        "Entry",
        "Balance due"
      ],
      rows: [
        [
          "1 Apr",
          "Opening debit ₹8,400",
          "₹8,400"
        ],
        [
          "3 Apr",
          "Sale #104 for ₹30,000",
          "₹38,400"
        ],
        [
          "8 Apr",
          "Receipt of ₹12,000",
          "₹26,400"
        ],
        [
          "9 Apr",
          "Credit note of ₹1,400",
          "₹25,000"
        ]
      ]
    },
    sections: [
      {
        title: "Start with the right customer",
        text: "Open Parties in the selected company. Search for the ledger name and confirm the phone number or location if names are similar. Check the last completed sync and choose the period that includes the receipt."
      },
      {
        title: "Reconcile the running balance",
        text: "In the example, a statement ending on 8 April shows ₹26,400 due. On 9 April the credit note reduces it to ₹25,000. A report starting on 3 April should still carry the earlier ₹8,400 opening debit."
      },
      {
        title: "Check which invoice the payment covers",
        text: "Open the receipt to compare its date and reference. A total customer balance can include advances, returns and earlier bills. Confirm bill allocations and agreed due dates in Tally before calling a particular invoice overdue."
      },
      {
        title: "Send the right document",
        text: "Use Share PDF on the party ledger for a statement covering all entries. To resend only the sale, open invoice #104. Check the recipient and end date before sending either document."
      }
    ],
    extraLinks: [
      {
        to: "/#try",
        label: "Try the interactive demo"
      },
      {
        to: "/resources/review-customer-dues-after-sync",
        label: "Verify a recent receipt"
      },
      {
        to: "/resources/tally-credit-note-ledger-check",
        label: "Trace a credit note"
      }
    ]
  },
  '/guides/tally-stock-on-mobile': {
    title: "How to check Tally stock before taking an order",
    description: "A buyer asks for 125 metres of cotton fabric. Before promising delivery, check which item, unit and stock location the buyer needs.",
    table: {
      caption: "Cotton fabric · sample quantity check",
      headers: [
        "Step",
        "Movement",
        "Quantity"
      ],
      rows: [
        [
          "Opening stock",
          "Start of day",
          "260 m"
        ],
        [
          "Purchase #52",
          "Add 80 m",
          "340 m"
        ],
        [
          "Proposed order",
          "Subtract 125 m",
          "215 m left"
        ]
      ]
    },
    sections: [
      {
        title: "Find the exact stock item",
        text: "Open Stock in the correct company and search for the item name. Compare the size, grade and unit. A roll and a metre are different units. Confirm any conversion in Tally before adding quantities."
      },
      {
        title: "Check the latest movement",
        text: "Compare the last successful sync with the time of the latest purchase or sale. If purchase #52 has not synced yet, the phone may still show 260 metres. Verify the voucher and company in Tally before relying on the new figure."
      },
      {
        title: "Account for existing commitments",
        text: "If 60 metres of the 340 are already promised, only 280 metres are free for another customer. After a new 125 metre order you would have 155 metres uncommitted. Check reservations separately."
      },
      {
        title: "Confirm the dispatch location",
        text: "Total stock across the company may include material stored elsewhere. Confirm what is available in the dispatch godown and check any batch requirements before agreeing to deliver."
      }
    ],
    extraLinks: [
      {
        to: "/#try",
        label: "Try the interactive demo"
      },
      {
        to: "/resources/check-syncora-stock-on-phone",
        label: "Review a stock quantity"
      },
      {
        to: "/resources/track-stock-item-name-matches",
        label: "Compare similar item names"
      }
    ]
  },
  '/guides/tally-mobile-hindi': {
    title: "मोबाइल पर Tally का डेटा कैसे देखें?",
    description: "दुकान से बाहर हैं और ग्राहक ने पिछला हिसाब माँगा है? Syncora में आप फोन से पार्टी का लेजर देख सकते हैं और बिल की PDF भेज सकते हैं। Tally आपके Windows कंप्यूटर पर चलता रहता है।",
    sections: [
      {
        title: "पहली बार कंपनी कैसे जोड़ें",
        text: "जिस कंप्यूटर पर Tally चलता है, वहाँ अपनी कंपनी खोलें। Syncora का Windows Connector इंस्टॉल करें और साइन इन करें। सही कंपनी चुनकर पहला सिंक पूरा होने दें। फिर उसी खाते से Android ऐप या ब्राउज़र में साइन इन करके कंपनी चुनें।"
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
          "Per account, from ₹159 a month plus GST",
          "Three plans. Check the reports included in each tier."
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
        to: "https://www.livekeeping.com/",
        label: "LiveKeeping features and plans · checked 15 Dec 2026"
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
          "Per account, from ₹159 a month plus GST",
          "Business plan priced per device"
        ],
        [
          "Sales visits",
          "Review synced balances, stock and invoices from Android or web",
          "Geo-tagged check-ins, sales orders and receipt entry"
        ],
        [
          "Customer follow-up",
          "Share an invoice or ledger PDF. Configure WhatsApp automation separately.",
          "Automated invoice sharing and outstanding reminders"
        ]
      ]
    },
    sections: [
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
        to: "https://bizanalyst.in/",
        label: "Biz Analyst features and plans · checked 15 Dec 2026"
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
            <p className="mt-2 text-sm leading-7 text-[var(--on-surface-variant)]">{section.text}</p>
          </section>
        ))}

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
            <h2 className="text-lg font-bold">{hindi ? '90 दिन मुफ्त आज़माएँ' : 'Start your 90-day free trial'}</h2>
            <p className="mt-1 text-sm text-[var(--on-surface-variant)]">{hindi ? 'इसके बाद प्लान ₹159 प्रति माह प्रति खाते से शुरू होते हैं। GST अलग से लगेगा।' : 'Connect TallyPrime or Tally.ERP 9. Plans start at ₹159 a month per account plus GST.'}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to={signupPath} className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white">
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
          {Object.entries(guides).filter(([url]) => url !== path).map(([url, page]) => <Link key={url} to={url}>{page.title}</Link>)}
          <a href="/resources">All TallyPrime resources</a>
          <Link to="/pricing">Plans and trial</Link>
          <Link to="/contact">Request a demo or contact support</Link>
        </nav>
      </div>
    </PublicPageLayout>
  );
}
