export const siteOrigin = 'https://tallyonmob.vercel.app';
export const socialImage = siteOrigin + '/syncora-social.png';

export const searchPages = {
  '/': [
    'Tally on Mobile App for TallyPrime & ERP 9 | Syncora',
    'Access TallyPrime & Tally ERP 9 on mobile and web with Syncora. Read-only sync, party ledgers, outstandings, voucher PDFs, and WhatsApp alerts.',
  ],
  '/product-overview': [
    'What Is Syncora? | TallyPrime on Android & Web',
    'See what Syncora connects, where the Windows connector runs, and how to review synced TallyPrime vouchers, ledgers and stock on Android or web.',
  ],
  '/guides/tally-sync-troubleshooting': [
    'Fix TallyPrime Sync, Error 6000 & MAV | Syncora Guide',
    'Fix missing TallyPrime companies, Error Code 6000, Memory Access Violation crashes, ODBC port 9000 issues, USB path switches, and stale data.',
  ],
  '/pricing': [
    'Syncora Pricing (From ₹159/mo) & 90-Day Free Trial',
    'Transparent Syncora plans in INR: 90-day free trial, ₹159 monthly, ₹599 for 6 months, and ₹999 yearly per account. Multi-device access included.',
  ],
  '/guides/tallyprime-setup': [
    'How to Connect TallyPrime to Syncora | Windows Setup',
    'Install the Syncora Windows connector, enable Tally ODBC port 9000, select a TallyPrime company and view live data on Android or browser.',
  ],
  '/guides/tally-ledger-on-mobile': [
    'View Tally Party Ledgers on Mobile | Syncora Guide',
    'Find any customer or supplier ledger, filter by financial year, review debit/credit entries, and download GST-ready ledger PDFs on mobile.',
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
    'Syncora vs LiveKeeping Alternative for Tally Mobile',
    'Compare Syncora and LiveKeeping for TallyPrime & ERP 9 on mobile: INR per-account pricing, 90-day trial, auto WhatsApp bill PDFs, and read-only safety.',
  ],
  '/vs/bizanalyst': [
    'Syncora vs Biz Analyst Alternative for Tally Mobile',
    'Compare Syncora and Biz Analyst for TallyPrime & ERP 9 on mobile: per-account vs per-device pricing, web access, WhatsApp PDFs, and 90-day trial.',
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
    question: 'How do I access Tally on my mobile phone?',
    answer: 'Sign in to Syncora, install the lightweight Windows connector on the computer running Tally, enable Tally ODBC port 9000, and run your first sync. Your sales, purchases, party ledgers, outstandings, and voucher PDFs immediately appear on Android and any mobile browser.',
  },
  {
    question: 'Does Syncora work with both TallyPrime and Tally.ERP 9?',
    answer: 'Yes. Syncora works alongside both TallyPrime and Tally.ERP 9, including single-user and multi-user setups, without altering your local Tally database.',
  },
  {
    question: 'Is Tally mobile sync read-only and safe for my books?',
    answer: 'Yes. Syncora reads data over Tally XML/ODBC in read-only mode so your accounting books stay untouched, and all traffic is encrypted in transit over TLS.',
  },
  {
    question: 'Can Syncora send automatic WhatsApp bill PDFs and daily reports?',
    answer: 'Yes. Whenever new Sales, Receipt, Payment, or Credit Note vouchers sync from Tally, Syncora can automatically send voucher PDFs on WhatsApp to parties and owners plus a daily 8 PM closing business summary.',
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
      question: 'When should I choose Syncora over LiveKeeping?',
      answer: 'Choose Syncora when you want lightweight read-only TallyPrime/ERP 9 visibility on Android and web, period-accurate Trial Balance/P&L/Balance Sheet reports, per-account pricing starting at ₹159/mo, a 90-day free trial, and automatic WhatsApp voucher PDFs without paying for full mobile data-entry suites.',
    },
    {
      question: 'Does Syncora protect my original Tally books from accidental edits?',
      answer: 'Yes. Syncora reads your Tally data over local XML/ODBC (port 9000) in strictly read-only mode unless you explicitly queue approved pushes, keeping your Tally accounting PC as the single source of truth.',
    },
  ],
  '/vs/bizanalyst': [
    {
      question: 'How does Syncora pricing differ from Biz Analyst?',
      answer: 'Biz Analyst prices licenses per user or per device, whereas Syncora bills per account (₹159 monthly, ₹599 for 6 months, ₹999 yearly + 18% GST) and works on both Android and any web browser.',
    },
    {
      question: 'Do I lose access when switching phones with Syncora?',
      answer: 'No. Your synced companies follow your Syncora sign-in on Android and browser, making device changes immediate without transferring local mobile backups.',
    },
  ],
  '/guides/tally-sync-troubleshooting': [
    {
      question: 'How do I fix Error Code 6000 or connection errors in TallyPrime?',
      answer: 'Ensure TallyPrime is open with the company loaded, enable Tally ODBC Server on port 9000 in F1 Help -> Settings -> Connectivity, allow port 9000 on local Windows Firewall if needed, and click Sync Now in Syncora Connector v3.2.48.',
    },
    {
      question: 'What causes Memory Access Violation (MAV) during Tally sync?',
      answer: 'Corrupted company indexes or real-time antivirus locks on .TSF/.900 files cause MAV crashes. Back up the company folder, run Tally Repair (Ctrl+Alt+R) and Verify Data (Ctrl+Alt+V), exclude the Tally data folder in antivirus, and re-sync.',
    },
  ],
  '/guides/tally-whatsapp-automation': [
    {
      question: 'Which Tally vouchers trigger automatic WhatsApp PDFs in Syncora?',
      answer: 'Syncora Connector can automatically send formatted invoice and receipt PDFs on WhatsApp whenever Sales, Receipt, Payment, or Credit Note vouchers sync, plus a scheduled 8 PM daily summary.',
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
  operatingSystem: 'Web, Android, Windows',
  softwareVersion: '3.2.48',
  downloadUrl: siteOrigin + '/api/connector-download',
  description: searchPages['/'][1],
  featureList: [
    'Read-only TallyPrime and Tally.ERP 9 sync over XML/ODBC',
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

  if (canonicalPath === '/pricing') {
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
          text: 'Download Syncora Connector v3.2.48 for Windows, sign in with your Syncora account, and click Sync Now.',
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
