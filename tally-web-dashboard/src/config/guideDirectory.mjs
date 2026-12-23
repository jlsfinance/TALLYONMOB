// Static, trusted editorial links shared by React and the HTML resource renderer.
const directory = heading => `
<nav id="mobile-guides" aria-label="Tally guides" style="display:block;max-width:1080px;margin:36px auto;padding:24px;border-radius:20px;border:1px solid #dde4ec;color:#182333;background:white;text-align:left">
  <h2>${heading}</h2>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,175px),1fr));gap:24px">
    <section>
      <h3 style="font-size:16px;margin:20px 0 8px">Vouchers and Day Book</h3>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-voucher-entry-on-mobile">Tally voucher entry on mobile</a>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-day-book-on-mobile">Find a voucher in Day Book</a>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-invoice-pdf-on-mobile">Share an invoice PDF</a>
    </section>
    <section>
      <h3 style="font-size:16px;margin:20px 0 8px">Outstanding and Reminders</h3>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-ledger-on-mobile">Check a party ledger balance</a>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-outstanding-on-mobile">Review outstanding invoices</a>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-payment-reminder">Send a payment reminder</a>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-whatsapp-automation">Tally to WhatsApp automation</a>
    </section>
    <section>
      <h3 style="font-size:16px;margin:20px 0 8px">Reports on Mobile</h3>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-stock-on-mobile">Check Stock Summary</a>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-gst-report-on-mobile">Review GST reports</a>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-reports-on-mobile">Compare financial reports</a>
    </section>
    <section>
      <h3 style="font-size:16px;margin:20px 0 8px">Connect Tally</h3>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tallyprime-setup">Connect TallyPrime</a>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-erp-9-on-mobile">Set up Tally.ERP 9</a>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-mobile-hindi">मोबाइल पर टैली कैसे देखें</a>
    </section>
    <section>
      <h3 style="font-size:16px;margin:20px 0 8px">Buying and setup questions</h3>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-on-mobile-reddit">Tally on mobile questions from Reddit</a>
      <a style="display:block;color:#1655ae;line-height:1.55;padding:8px 0" href="/guides/tally-sync-troubleshooting">Troubleshoot a missing company</a>
    </section>
  </div>
</nav>`;

export const guideDirectory = directory('<a href="/guides" style="color:inherit;font-size:24px;font-weight:650">Tally on mobile guides</a>');
export const guideIndex = directory('Choose a task');
