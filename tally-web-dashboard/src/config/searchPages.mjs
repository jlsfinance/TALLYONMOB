export const siteOrigin = 'https://tallyonmob.com';
export const socialImage = siteOrigin + '/syncora-social.png';

export const searchPages = {
  '/': [
    "Tally on Mobile & Web | TallyPrime Mobile App by Syncora",
    "Use TallyPrime or Tally.ERP 9 on Android and web. Check dues, track stock and share invoices on WhatsApp. Watch the Hindi demo or try Syncora free for 90 days.",
  ],
  '/guides/tally-outstanding-on-mobile': [
    "Tally Outstanding on Mobile | Customer Dues & Receipts",
    "Check pending payments in Tally on mobile. Match sales, receipts and credit notes to a party ledger before following up with a customer in Syncora.",
  ],
  '/guides/tally-stock-on-mobile': [
    "Tally Stock on Mobile | Check Item Quantity & Orders",
    "Check Tally stock on your phone with Syncora. Match the item and unit, review recent movements and estimate how much stock would remain after an order.",
  ],
  '/guides/tally-mobile-hindi': [
    "मोबाइल पर Tally कैसे चलाएँ? | Syncora हिंदी गाइड",
    "TallyPrime या Tally.ERP 9 का डेटा फोन पर देखें। Windows Connector से कंपनी जोड़ना, पार्टी का बकाया जाँचना और WhatsApp पर बिल की PDF भेजना सीखें।",
  ],
  '/product-overview': [
    'Tally Mobile App Features for Android & Web | Syncora',
    'Explore the Syncora Tally mobile app. See how to connect your Windows PC, check vouchers and stock, review ledgers and share invoices from Android or the web.',
  ],
  '/guides/tally-sync-troubleshooting': [
    'Fix TallyPrime Sync, Error 6000 & MAV | Syncora Guide',
    'Fix missing TallyPrime companies, Error Code 6000, Memory Access Violation crashes, ODBC port 9000 issues, USB path switches, and stale data.',
  ],
  '/guides/tally-invoice-pdf-on-mobile': [
    "How to Share a Tally Invoice PDF on WhatsApp | Syncora",
    "Open a sales voucher on mobile, choose invoice fields, add a UPI QR code and download or share the PDF on WhatsApp. Learn how to check the recipient.",
  ],
  '/pricing': [
    "Tally Mobile App Price | ₹159 per Month + GST | Syncora",
    "Try Syncora free for 90 days. Compare Tally mobile app plans for Android and web at ₹159 monthly, ₹599 for six months or ₹999 yearly per account, plus GST.",
  ],
  '/guides/tallyprime-setup': [
    'How to Set Up TallyPrime on Mobile | Syncora',
    'Access TallyPrime on mobile with Syncora. Set up the Windows connector, enable ODBC on port 9000 and select your company to view synced data on your phone.',
  ],
  '/guides/tally-ledger-on-mobile': [
    "Tally Ledger on Mobile | Check Balances & Share PDFs",
    "Find a customer or supplier in Syncora, check opening and closing balances for a financial year, and share a Tally ledger PDF with the right date range.",
  ],
  '/guides/tally-whatsapp-automation': [
    'Tally WhatsApp Automation & Auto Bill PDFs | Syncora',
    'Automatically send Sales, Receipt, Payment & Credit Note PDFs on WhatsApp from TallyPrime & ERP 9 plus daily 8 PM business summaries with Syncora.',
  ],
  '/guides/tally-reports-on-mobile': [
    'Tally P&L, Balance Sheet & Trial Balance on Mobile',
    'Check period-accurate Profit & Loss, Balance Sheet, Trial Balance, full-range Day Book, party aging & GST summaries from TallyPrime on phone or web.',
  ],
  '/guides/tally-erp-9-on-mobile': [
    'Tally ERP 9 on Mobile App & Web Dashboard | Syncora',
    'Access Tally.ERP 9 vouchers, party ledgers, stock & financial reports on Android and web via read-only Windows sync with a 90-day free trial.',
  ],
  '/for-accountants': [
    'Syncora for CAs & Accountants | Tally on Mobile',
    'Review client TallyPrime vouchers, Trial Balance, P&L, Balance Sheet and party balances across companies from any phone or browser.',
  ],
  '/vs/livekeeping': [
    "Syncora vs LiveKeeping | Tally Mobile App Comparison",
    "Compare Syncora and LiveKeeping for Tally on mobile. Check free trials, billing, reports, WhatsApp sharing and what to test with a sample ledger.",
  ],
  '/vs/bizanalyst': [
    "Syncora vs Biz Analyst | Tally Mobile App Comparison",
    "Compare Syncora and Biz Analyst for sales teams. Review account and device pricing, field visits, receipts, payment reminders and trial periods.",
  ],
  '/about': [
    'About Syncora | Tally on Mobile & Web',
    'Learn how the Syncora Windows connector makes selected Tally company data available to your team on mobile and web.',
  ],
  '/support': [
    'Syncora Support | Tally Connector & Account Help',
    'Get help connecting TallyPrime, troubleshooting sync and resolving account or billing issues in Syncora.',
  ],
  '/contact': [
    'Contact Syncora | Product Demo & Support',
    'Contact Syncora for a demo, help with the Windows connector, or questions about your account.',
  ],
  '/privacy': [
    'Syncora Privacy Policy',
    'Learn how Syncora handles account, Tally and business data, and how to request account deletion.',
  ],
  '/terms': [
    'Syncora Terms of Service',
    'Read the terms for using the Syncora website, mobile app and Windows connector.',
  ],
  '/refund': [
    'Syncora Refund & Cancellation Policy',
    'Read how Syncora handles subscription cancellations, refund requests and billing disputes.',
  ],
  '/security': [
    'Syncora Security & Responsible Disclosure',
    'Read about Syncora account protections and how to report a security concern.',
  ],
  '/trust-center': [
    'Syncora Trust Center',
    'Find Syncora policies for privacy, security, billing, support and account deletion.',
  ],
  '/account-deletion': [
    'Delete Your Syncora Account',
    'Learn how to request deletion of your Syncora account and associated data.',
  ],
};

export function getSearchPage(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  const canonicalPath = path === '/syncora' ? '/' : path;
  if (!Object.hasOwn(searchPages, canonicalPath)) return null;
  const [title, description] = searchPages[canonicalPath];
  return { title, description, canonical: new URL(canonicalPath, siteOrigin).href };
}

export const homepageFaqs = [
  {
    question: 'What is Syncora and how does it work with TallyPrime?',
    answer: 'Syncora is an independent Tally mobile app and web dashboard. Its Windows connector copies data from your selected TallyPrime or Tally.ERP 9 company to Syncora. You can review sales, stock and party balances on Android or in a browser.',
  },
  {
    question: 'Can I check Tally balances when the office PC is off?',
    answer: 'With internet access you can view the last data synced to Syncora. For fresh figures, turn on the accounting PC, open the company in Tally and run the connector. Check the last successful sync before quoting a balance.',
  },
  {
    question: 'Can I convert a bank statement or invoice PDF into Tally entries?',
    answer: 'Open TaxOne (Syncora AI+) to upload your PDF or invoice photo. Review dates, ledger names and amounts against the original document before importing the entries into Tally. Opening TaxOne from here does not upload your company data.',
  },
  {
    question: 'Can I add a UPI QR code to a Tally sales invoice?',
    answer: 'Yes. A billing manager can add the company UPI ID in Company Payment Settings. Open a sales invoice, choose PDF fields and turn on Show UPI QR to include the invoice amount in the code.',
  },
  {
    question: 'How do I access Tally on my mobile phone?',
    answer: 'Install the Syncora Windows connector on your Tally computer, open the company and run the first sync. Sign in with the same account on Android or in a browser to view your dashboard.',
  },
  {
    question: 'Does Syncora work with both TallyPrime and Tally.ERP 9?',
    answer: 'Yes. Syncora works alongside both TallyPrime and Tally.ERP 9, including single-user and multi-user setups.',
  },
  {
    question: 'Does viewing a report change my Tally books?',
    answer: 'No. Viewing synced reports and ledgers does not edit Tally. Separate actions, such as sending a voucher or updating a party phone number, can write back through the Windows connector.',
  },
  {
    question: 'Can Syncora send automatic WhatsApp bill PDFs and daily reports?',
    answer: 'Yes. Configure WhatsApp delivery in the Windows connector to send voucher PDFs to selected recipients and daily business summaries to the owner.',
  },
  {
    question: 'Does Syncora support Tally data stored on a USB pen drive?',
    answer: 'Yes. Syncora tracks the active company folder open in Tally and handles USB pen drive data paths safely so vouchers stay accurate when folders switch.',
  },
  {
    question: 'How much does Syncora cost and is there a free trial?',
    answer: 'New Syncora accounts receive a full 90-day free trial, with paid plans starting at ₹159 for 30 days, ₹599 for 6 months, and ₹999 per year (plus 18% GST) per account.',
  },
];

export const pageFaqs = {
  '/guides/tally-outstanding-on-mobile': [
    {
      question: "Why do my invoice amount and customer balance differ?",
      answer: "The invoice records one sale. The ledger also includes the opening balance, earlier transactions, receipts and adjustments.",
    },
    {
      question: "What if the customer has just paid?",
      answer: "Confirm the payment in your own records, check the latest sync and look for a matching receipt before sending a reminder.",
    },
  ],
  '/guides/tally-stock-on-mobile': [
    {
      question: "Does checking an order in the demo reserve stock?",
      answer: "No. The sample only subtracts the proposed quantity from the example stock. It does not send an order to Tally.",
    },
    {
      question: "Why might the quantity on my phone be different?",
      answer: "Compare the exact company, stock item, unit, location and time of the last sync. Check for a recent return, transfer or backdated voucher.",
    },
  ],
  '/guides/tally-mobile-hindi': [
    {
      question: "क्या फोन पर TallyPrime इंस्टॉल करना पड़ेगा?",
      answer: "नहीं। TallyPrime या Tally.ERP 9 कंप्यूटर पर चलता है। फोन पर आप Syncora से सिंक हुआ डेटा देखते हैं।",
    },
    {
      question: "कंप्यूटर बंद हो तो क्या होगा?",
      answer: "इंटरनेट से पिछली बार सिंक हुआ डेटा देख सकते हैं। नई एंट्री देखने के लिए कंप्यूटर पर Tally और Connector चलाकर सिंक पूरा करना होगा।",
    },
  ],
  '/pricing': [
    {
      question: 'What is included in Syncora’s 90-day free trial?',
      answer: 'Every new account gets 90 days of full access including the Windows connector, Android app, web dashboard, financial statements, party ledgers, and automated WhatsApp alerts with no card required.',
    },
    {
      question: 'Does Syncora charge per phone or per user?',
      answer: 'No. Syncora plans (₹159/month, ₹599/6 months, ₹999/year plus 18% GST) are billed per account, so owners, accountants, and staff can access connected companies across web and mobile.',
    },
    {
      question: 'Does the 90-day trial auto-charge my card?',
      answer: 'No. Trials and paid plans do not surprise-charge your card; access simply pauses at expiry until you choose to renew.',
    },
  ],
  '/vs/livekeeping': [
    {
      question: "How long can I try each app?",
      answer: "Syncora offers a 90-day trial. LiveKeeping advertises a 7-day trial. Confirm the included features on the plan you intend to buy.",
    },
    {
      question: "How can I compare outstanding balances?",
      answer: "Choose one example customer and the same cutoff date. Check the opening balance, sales, receipts and credit notes against Tally after both apps finish syncing.",
    },
  ],
  '/vs/bizanalyst': [
    {
      question: "How should I estimate the cost for a team?",
      answer: "Count people, devices and companies separately. Syncora prices by account. Biz Analyst lists its Business plan by device. Confirm each plan covers the access your team needs.",
    },
    {
      question: "Can I use Syncora from a computer?",
      answer: "Yes. Sign in to the web dashboard to review synced companies. The Windows connector still needs access to Tally for fresh data.",
    },
  ],
  '/guides/tally-invoice-pdf-on-mobile': [
    {
      question: "Why is the payment QR missing?",
      answer: "Select the correct company, check the UPI ID in Company Payment Settings and turn on the QR field in invoice preview. Check the resulting PDF before sending it.",
    },
    {
      question: "Does a QR code prove the invoice was paid?",
      answer: "No. It gives the buyer a way to pay. Confirm the payment in your own records before marking the invoice settled.",
    },
  ],
  '/guides/tally-ledger-on-mobile': [
    {
      question: "Why can two ledger PDFs have different closing balances?",
      answer: "Check the company, exact ledger, end date and last completed sync. A receipt entered after one export can change the closing balance even if the invoice list looks identical.",
    },
  ],
  '/guides/tally-sync-troubleshooting': [
    {
      question: 'How do I fix Error Code 6000 or connection errors in TallyPrime?',
      answer: 'Confirm that the selected company opens in TallyPrime. Check the configured port in the connector against the port in Tally connectivity settings. If the company itself fails to open, record the full error and contact Tally support.',
    },
    {
      question: 'What causes Memory Access Violation (MAV) during Tally sync?',
      answer: 'The cause depends on when the error appears. Note whether it happened at startup, while opening a company or during sync. TallyHelp lists several causes including printer drivers and company data issues. Back up your company before any repair.',
    },
  ],
  '/guides/tally-whatsapp-automation': [
    {
      question: 'Which Tally vouchers trigger automatic WhatsApp PDFs in Syncora?',
      answer: 'Syncora Connector can automatically send formatted invoice and receipt PDFs on WhatsApp for enabled sales, receipt, payment and credit note entries. Check the owner and party settings separately.',
    },
    {
      question: 'Do I need WhatsApp Business API approval to use Syncora WhatsApp alerts?',
      answer: 'Syncora supports linking via QR on the Windows Connector’s local helper so you can send party voucher PDFs directly, or configure API credentials in connector settings.',
    },
  ],
  '/guides/tally-reports-on-mobile': [
    {
      question: 'Are Syncora’s P&L, Balance Sheet, and Trial Balance accurate for past financial years?',
      answer: 'Yes. Syncora calculates period movement directly from voucher ledger entries anchored by opening balances, so historical financial years like FY 2024-25 reflect that exact period instead of today’s current balance.',
    },
    {
      question: 'Can I filter Day Book across a full date range on mobile?',
      answer: 'Yes. Syncora Day Book supports single-day and multi-month date ranges, voucher type filters, search, and clean exports from both mobile and web.',
    },
  ],
  '/guides/tally-erp-9-on-mobile': [
    {
      question: 'Can I still view Tally.ERP 9 data on mobile without upgrading to TallyPrime?',
      answer: 'Yes. Syncora Connector reads Tally.ERP 9 over local XML/ODBC port 9000 just like TallyPrime, syncing all companies, party ledgers, stock items, and vouchers to Android and web.',
    },
  ],
};

const organizationNode = {
  '@type': 'Organization',
  '@id': siteOrigin + '/#organization',
  name: 'Syncora',
  url: siteOrigin + '/',
  logo: siteOrigin + '/syncora-mark.svg',
  sameAs: [
    'https://play.google.com/store/apps/details?id=com.syncoraa.app',
    'https://github.com/jlsfinance/TALLYONMOB',
  ],
};

const websiteNode = {
  '@type': 'WebSite',
  '@id': siteOrigin + '/#website',
  name: 'Syncora',
  url: siteOrigin + '/',
  publisher: { '@id': siteOrigin + '/#organization' },
};

const softwareAppNode = {
  '@type': 'SoftwareApplication',
  '@id': siteOrigin + '/#app',
  name: 'Syncora',
  url: siteOrigin + '/',
  applicationCategory: 'BusinessApplication',
  alternateName: 'TallyOnMob',
  image: socialImage,
  installUrl: 'https://play.google.com/store/apps/details?id=com.syncoraa.app',
  operatingSystem: 'Web, Android, Windows',
  downloadUrl: siteOrigin + '/api/connector-download',
  description: searchPages['/'][1],
  featureList: [
    'TallyPrime and Tally.ERP 9 sync via the Windows connector',
    'Period-accurate Trial Balance, Profit & Loss, Balance Sheet, and full-range Day Book',
    'Automatic WhatsApp bill PDFs and daily 8 PM business summaries',
    'Party ledgers, receivables/payables aging, stock summary, and USB data path tracking',
  ],
  offers: [
    { '@type': 'Offer', name: '90-Day Free Trial', price: '0', priceCurrency: 'INR' },
    { '@type': 'Offer', name: 'Monthly Plan (30 Days)', price: '159', priceCurrency: 'INR' },
    { '@type': 'Offer', name: '6 Months Plan (180 Days)', price: '599', priceCurrency: 'INR' },
    { '@type': 'Offer', name: 'Yearly Plan (365 Days)', price: '999', priceCurrency: 'INR' },
  ],
  publisher: { '@id': siteOrigin + '/#organization' },
};

function faqNode(id, faqs) {
  return {
    '@type': 'FAQPage',
    '@id': id,
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })),
  };
}

export function buildPageSchema(pathname) {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const canonicalPath = clean === '/syncora' ? '/' : clean;
  const page = searchPages[canonicalPath];
  if (!page) return productSchema;

  const [title, description] = page;
  const canonical = new URL(canonicalPath, siteOrigin).href;

  if (canonicalPath === '/') {
    return {
      '@context': 'https://schema.org',
      '@graph': [
        organizationNode,
        websiteNode,
        softwareAppNode,
        {
          '@type': 'WebPage', '@id': canonical + '#webpage', url: canonical,
          name: title, description, inLanguage: 'en-IN',
          isPartOf: { '@id': siteOrigin + '/#website' },
          mainEntity: { '@id': siteOrigin + '/#app' },
          publisher: { '@id': siteOrigin + '/#organization' },
        },
        faqNode(siteOrigin + '/#faq', homepageFaqs),
      ],
    };
  }

  const crumbItems = canonicalPath.startsWith('/guides/')
    ? [['Home', '/'], ['Resources & Guides', '/resources'], [title, canonicalPath]]
    : canonicalPath.startsWith('/vs/')
      ? [['Home', '/'], ['Product Overview', '/product-overview'], [title, canonicalPath]]
      : [['Home', '/'], [title, canonicalPath]];

  const graph = [
    organizationNode,
    websiteNode,
    {
      '@type': 'WebPage',
      '@id': canonical + '#webpage',
      url: canonical,
      name: title,
      description,
      isPartOf: { '@id': siteOrigin + '/#website' },
      inLanguage: canonicalPath === '/guides/tally-mobile-hindi' ? 'hi-IN' : 'en-IN',
      breadcrumb: { '@id': canonical + '#breadcrumb' },
    },
    {
      '@type': 'BreadcrumbList',
      '@id': canonical + '#breadcrumb',
      itemListElement: crumbItems.map(([name, path], index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name,
        item: new URL(path, siteOrigin).href,
      })),
    },
  ];

  if (canonicalPath === '/pricing' || canonicalPath === '/product-overview') {
    graph.push(softwareAppNode);
  }

  if (canonicalPath === '/guides/tallyprime-setup') {
    graph.push({
      '@type': 'HowTo',
      '@id': canonical + '#howto',
      name: 'How to Connect TallyPrime to Syncora on Mobile and Web',
      description,
      step: [
        {
          '@type': 'HowToStep',
          position: 1,
          name: 'Open the company in TallyPrime and enable ODBC port 9000',
          text: 'Open your company in TallyPrime on Windows and verify Client/Server ODBC port 9000 is enabled.',
        },
        {
          '@type': 'HowToStep',
          position: 2,
          name: 'Install and sign in to Syncora Connector',
          text: 'Download Syncora Connector for Windows, sign in with your Syncora account, and click Sync Now.',
        },
        {
          '@type': 'HowToStep',
          position: 3,
          name: 'View synced books on Android or web browser',
          text: 'Sign in on Android or the Syncora web dashboard and open Day Book, Party Ledgers, and Financial Reports.',
        },
      ],
    });
  }

  if (Object.hasOwn(pageFaqs, canonicalPath)) {
    graph.push(faqNode(canonical + '#faq', pageFaqs[canonicalPath]));
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

export const productSchema = buildPageSchema('/');
