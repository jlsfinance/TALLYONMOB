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
        "text": "Syncora uses the connector so your accountant can reconcile one set of books in Tally. A mobile save alone does not confirm posting. Keep the company open in Tally and the connector connected while sending."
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
    "extraLinks": [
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
    "extraLinks": [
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
        {path.startsWith('/guides/') && <nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/guides">Guides</a> / {guide.title}</nav>}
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
            <h2 className="text-lg font-bold">{hindi ? '90 दिन मुफ्त आज़माएँ' : 'Start the 90-day free trial'}</h2>
            <p className="mt-1 text-sm text-[var(--on-surface-variant)]">{hindi ? 'इसके बाद प्लान ₹159 प्रति माह प्रति खाते से शुरू होते हैं। GST अलग से लगेगा।' : '90-day free trial, then ₹159/month, ₹599/6 months, ₹999/year + 18% GST per account. No card needed for the trial.'}</p>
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
          {!guide.extraLinks?.some(item => item.to.startsWith('/guides/')) && Object.entries(guides).filter(([url]) => url !== path && url.startsWith('/guides/')).slice(0, 3).map(([url, page]) => <Link key={url} to={url}>{page.title}</Link>)}
          <a href="/resources">All TallyPrime resources</a>
          <Link to="/pricing">Plans and trial</Link>
          <Link to="/contact">Request a demo or contact support</Link>
        </nav>
      </div>
    </PublicPageLayout>
  );
}
