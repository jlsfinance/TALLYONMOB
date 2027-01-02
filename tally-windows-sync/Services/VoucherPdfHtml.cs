using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using Net.Codecrete.QrCodeGenerator;
using TallySyncApp.Models;

namespace TallySyncApp.Services
{
    /// <summary>
    /// Voucher → printable HTML. Kept free of WPF/WebView2 so it stays testable.
    /// Sales/Purchase print as a GST invoice; every other voucher type prints as a voucher.
    /// </summary>
    public static class VoucherPdfHtml
    {
        private static readonly string[] TaxKeywords = { "cgst", "sgst", "igst", "cess", "vat", "gst" };

        private static string Esc(string? value) => WebUtility.HtmlEncode(value ?? string.Empty);

        internal static bool IsInvoice(Voucher v) =>
            v.VoucherType.Contains("sales", StringComparison.OrdinalIgnoreCase) ||
            v.VoucherType.Contains("purchase", StringComparison.OrdinalIgnoreCase) ||
            (v.InventoryEntries.Count > 0 && IsStockNote(v));

        private static bool IsCreditNote(Voucher v) =>
            v.VoucherType.Contains("credit note", StringComparison.OrdinalIgnoreCase);

        private static bool IsStockNote(Voucher v) =>
            IsCreditNote(v) || v.VoucherType.Contains("debit note", StringComparison.OrdinalIgnoreCase);

        internal static void EnrichFromMasters(Voucher v, Ledger? party, IReadOnlyDictionary<string, StockItem> stock)
        {
            v.InvoiceDetails.PartyAddress ??= party?.Address;
            v.InvoiceDetails.PartyGstin ??= party?.Gstin;
            v.InvoiceDetails.PartyState ??= party?.State;
            bool gstPosted = v.LedgerEntries.Any(entry => GstComponent(entry.LedgerName) != null && entry.Amount != 0);
            foreach (var item in v.InventoryEntries)
            {
                if (!stock.TryGetValue(item.StockItemName.Trim(), out var master)) continue;
                if (string.IsNullOrWhiteSpace(item.Unit) && !string.Equals(master.BaseUnit?.Trim(), "Not Applicable", StringComparison.OrdinalIgnoreCase))
                    item.Unit = master.BaseUnit?.Trim();
                if (!VoucherInvoiceXml.IsHsn(item.HsnCode) && VoucherInvoiceXml.IsHsn(master.HsnCode))
                    item.HsnCode = master.HsnCode;
                if (gstPosted && item.InvoiceTaxRate == null)
                    item.InvoiceTaxRate = master.GstHistory.Where(slab => !slab.Inherits && slab.From.Date <= v.VoucherDate.Date)
                        .OrderByDescending(slab => slab.From).FirstOrDefault()?.Rate;
            }
        }

        private static bool IsTaxLine(string ledger) =>
            TaxKeywords.Any(k => ledger.Contains(k, StringComparison.OrdinalIgnoreCase));

        private static bool IsRoundOffLine(string ledger) =>
            ledger.Contains("round", StringComparison.OrdinalIgnoreCase);

        public static string Build(Company company, Voucher v, VoucherInvoiceBankDetails? bankDetails = null)
        {
            // Tally can repeat the same ledger line; the cloud stores one copy, so the PDF does too.
            var ledgers = v.LedgerEntries
                .GroupBy(e => (e.LedgerName, e.Amount, e.IsDebit))
                .Select(g => g.First())
                .ToList();

            var sb = new StringBuilder();
            sb.Append("<!DOCTYPE html><html><head><meta charset='utf-8'><style>");
            sb.Append("@page{size:A4;margin:10mm}");
            sb.Append("body{font-family:Segoe UI,Arial,sans-serif;color:#111;margin:0;font-size:11.5px}");
            sb.Append(".cname{font-size:19px;font-weight:700;letter-spacing:.01em}");
            sb.Append(".muted{color:#555;font-size:10.5px;line-height:1.45}");
            sb.Append(".title{font-size:14px;font-weight:700;letter-spacing:.12em;text-align:right;color:#0B7A5A}");
            sb.Append("table{width:100%;border-collapse:collapse;table-layout:fixed}");
            sb.Append(".head{border-bottom:2px solid #0B7A5A;padding-bottom:8px}");
            sb.Append(".head td{vertical-align:top}");
            sb.Append(".meta{margin-top:10px}.meta td{vertical-align:top}");
            sb.Append(".lbl{color:#666;font-size:9.5px;text-transform:uppercase;letter-spacing:.04em}");
            sb.Append(".party{font-size:12.5px;font-weight:700}");
            sb.Append(".items{margin-top:12px;border:1px solid #cfd8dc}");
            sb.Append(".items th{background:#eef3f5;font-size:9.5px;text-transform:uppercase;letter-spacing:.03em;");
            sb.Append("padding:5px 4px;text-align:left;border-bottom:1px solid #cfd8dc}");
            sb.Append(".items td{padding:5px 4px;border-bottom:1px solid #eceff1;overflow-wrap:anywhere}");
            sb.Append(".items thead{display:table-header-group}.items tr{break-inside:avoid}");
            sb.Append(".num,.items .num{text-align:right;white-space:nowrap}");
            sb.Append(".totals{margin-top:8px;break-inside:avoid}.section-title{margin:12px 0 4px;font-size:11px;font-weight:700}");
            sb.Append(".tax-summary{margin-top:0}.tax-summary tfoot{font-weight:700;background:#eef3f5}");
            sb.Append(".invoice-footer{margin-top:12px;border-top:1px solid #cfd8dc;break-inside:avoid}");
            sb.Append(".invoice-footer td{padding:7px 3px;vertical-align:top;overflow-wrap:anywhere}");
            sb.Append(".meta-grid{margin-top:8px;border:1px solid #cfd8dc;font-size:9.5px}.meta-grid td{padding:4px 6px;border-bottom:1px solid #eceff1;border-right:1px solid #eceff1;vertical-align:top}.meta-grid tr:last-child td{border-bottom:none}.meta-grid td:last-child{border-right:none}");
            sb.Append(".box{margin-top:8px;padding:6px 8px;border:1px solid #cfd8dc;background:#fafbfc;font-size:10px;break-inside:avoid}");
            sb.Append(".einvoice-box{margin-top:8px;padding:6px 8px;border:1px solid #0B7A5A;background:#f4fbf8;font-size:9.5px;break-inside:avoid}");
            sb.Append(".einvoice-cancelled{border-color:#c62828;background:#fff5f5}");
            sb.Append(".badge{display:inline-block;padding:2px 6px;border-radius:3px;font-size:8.5px;font-weight:700;letter-spacing:.04em;margin:3px 0 0 4px}");
            sb.Append(".badge-red{background:#ffebee;color:#b71c1c;border:1px solid #ef9a9a}");
            sb.Append(".badge-amber{background:#fff8e1;color:#e65100;border:1px solid #ffcc80}");
            sb.Append(".badge-indigo{background:#e8eaf6;color:#283593;border:1px solid #9fa8da}");
            sb.Append(".qr-svg svg{width:76px;height:76px;display:block}");
            sb.Append(".sub-desc{font-size:9px;color:#546e7a;margin-top:2px}");
            sb.Append(".totals td{padding:3px 4px}");
            sb.Append(".totals .row{border-top:1px solid #eceff1}");
            sb.Append(".totals .grand{border-top:2px solid #0B7A5A;font-size:13px;font-weight:700}");
            sb.Append(".words{margin-top:10px;font-size:10px;color:#333}");
            sb.Append(".foot{margin-top:16px;color:#888;font-size:9px;border-top:1px solid #eceff1;padding-top:6px}");
            sb.Append("</style></head><body data-syncora-voucher='1'>");

            AppendHeader(sb, company, v);

            if (IsInvoice(v))
                AppendInvoiceBody(sb, company, v, ledgers, bankDetails);
            else
                AppendVoucherBody(sb, v, ledgers);

            sb.Append($"<div class='foot'>Generated by SYNCORA · {DateTime.Now:dd-MM-yyyy HH:mm} · {Esc(v.VoucherType)} {Esc(v.VoucherNumber)}</div>");
            sb.Append("</body></html>");
            return sb.ToString();
        }

        private static void AppendHeader(StringBuilder sb, Company company, Voucher v)
        {
            var d = v.InvoiceDetails;
            sb.Append("<table class='head'><tr><td style='width:64%'>");
            sb.Append($"<div class='cname'>{Esc(company.Name)}</div>");
            if (!string.IsNullOrWhiteSpace(company.FormalName) && !string.Equals(company.FormalName, company.Name, StringComparison.OrdinalIgnoreCase))
                sb.Append($"<div class='muted'><b>{Esc(company.FormalName)}</b></div>");
            if (!string.IsNullOrWhiteSpace(company.Address))
                sb.Append($"<div class='muted'>{Esc(company.Address)}</div>");

            var details = new List<string>();
            if (!string.IsNullOrWhiteSpace(company.Gstin)) details.Add($"GSTIN: {Esc(company.Gstin)}");
            if (!string.IsNullOrWhiteSpace(company.State)) details.Add($"State: {Esc(company.State)}");
            if (!string.IsNullOrWhiteSpace(company.Phone)) details.Add($"Ph: {Esc(company.Phone)}");
            if (!string.IsNullOrWhiteSpace(company.Email)) details.Add(Esc(company.Email));
            if (company.CompanyDetails != null)
            {
                if (company.CompanyDetails.TryGetValue("pan", out var pan) && !string.IsNullOrWhiteSpace(pan?.ToString()))
                    details.Add($"PAN: {Esc(pan.ToString())}");
                if (company.CompanyDetails.TryGetValue("cin", out var cin) && !string.IsNullOrWhiteSpace(cin?.ToString()))
                    details.Add($"CIN: {Esc(cin.ToString())}");
                if (company.CompanyDetails.TryGetValue("udyam_number", out var udyam) && !string.IsNullOrWhiteSpace(udyam?.ToString()))
                    details.Add($"Udyam: {Esc(udyam.ToString())}");
                if (company.CompanyDetails.TryGetValue("website", out var web) && !string.IsNullOrWhiteSpace(web?.ToString()))
                    details.Add(Esc(web.ToString()));
            }
            if (details.Count > 0) sb.Append($"<div class='muted'>{string.Join(" &nbsp;|&nbsp; ", details)}</div>");

            sb.Append("</td><td style='width:36%;text-align:right'>");
            string title = IsInvoice(v) && !IsStockNote(v) ? "TAX INVOICE" : v.VoucherType.ToUpperInvariant();
            sb.Append($"<div class='title'>{Esc(title)}</div>");
            var badges = new StringBuilder();
            if (v.IsCancelled || d.IsCancelled == true) badges.Append("<span class='badge badge-red'>CANCELLED</span>");
            if (v.IsOptional || d.IsOptional == true) badges.Append("<span class='badge badge-amber'>OPTIONAL</span>");
            if (v.IsPostDated || d.IsPostDated == true) badges.Append("<span class='badge badge-amber'>POST-DATED</span>");
            if (d.IsReverseCharge == true) badges.Append("<span class='badge badge-indigo'>REVERSE CHARGE (RCM)</span>");
            if (badges.Length > 0) sb.Append($"<div>{badges}</div>");
            sb.Append("</td></tr></table>");
        }

        private static void AppendInvoiceBody(StringBuilder sb, Company company, Voucher v,
            List<VoucherLedgerEntry> ledgers, VoucherInvoiceBankDetails? bankDetails)
        {
            bool purchase = v.VoucherType.Contains("purchase", StringComparison.OrdinalIgnoreCase);
            var d = v.InvoiceDetails;
            bool hasConsignee = !string.IsNullOrWhiteSpace(d.ConsigneeName) || !string.IsNullOrWhiteSpace(d.ConsigneeAddress);

            // Top party / invoice identity block
            sb.Append("<table class='meta'><tr>");
            sb.Append($"<td style='width:{(hasConsignee ? "34%" : "62%")}'>");
            sb.Append($"<div class='lbl'>{(purchase ? "Supplier" : hasConsignee ? "Buyer (Bill To)" : "Bill To")}</div>");
            sb.Append($"<div class='party'>{Esc(v.PartyName ?? "-")}</div>");
            if (!string.IsNullOrWhiteSpace(d.PartyMailingName) && !string.Equals(d.PartyMailingName, v.PartyName, StringComparison.OrdinalIgnoreCase))
                AppendDetail(sb, null, d.PartyMailingName);
            AppendDetail(sb, null, PrintAddress(d.PartyAddress, d.PartyPincode));
            AppendDetail(sb, "GSTIN", v.PartyGstin ?? d.PartyGstin);
            AppendDetail(sb, "State", d.PartyState);
            AppendDetail(sb, "Place of Supply", d.PlaceOfSupply);
            if (!hasConsignee) AppendDetail(sb, "Narration", v.Narration);
            sb.Append("</td>");

            if (hasConsignee)
            {
                sb.Append("<td style='width:34%;padding-left:8px'><div class='lbl'>Consignee (Ship To)</div>");
                sb.Append($"<div class='party'>{Esc(d.ConsigneeName ?? v.PartyName ?? "-")}</div>");
                AppendDetail(sb, null, PrintAddress(d.ConsigneeAddress, d.ConsigneePincode));
                AppendDetail(sb, "GSTIN", d.ConsigneeGstin);
                AppendDetail(sb, "State", d.ConsigneeState);
                sb.Append("</td>");
            }

            sb.Append($"<td style='width:{(hasConsignee ? "32%" : "38%")};text-align:right'>");
            sb.Append($"<div class='muted'>Invoice No: <b>{Esc(v.VoucherType)} / {Esc(v.VoucherNumber)}</b></div>");
            sb.Append($"<div class='muted'>Date: <b>{v.VoucherDate:dd-MM-yyyy}</b></div>");
            if (!string.IsNullOrWhiteSpace(d.ReferenceNumber ?? v.ReferenceNumber))
                sb.Append($"<div class='muted'>Ref No: <b>{Esc(d.ReferenceNumber ?? v.ReferenceNumber)}</b>{(string.IsNullOrWhiteSpace(d.ReferenceDate ?? v.ReferenceDate) ? "" : " (" + Esc(FormatIsoDate(d.ReferenceDate ?? v.ReferenceDate)) + ")")}</div>");
            sb.Append("</td></tr></table>");

            if (hasConsignee && !string.IsNullOrWhiteSpace(v.Narration))
                AppendDetail(sb, "Narration", v.Narration);

            // Compact grid of only populated Dispatch / Order / Reference metadata (zero blank boxes)
            var metaPairs = new List<(string Label, string Value)>();
            void AddMeta(string label, string? val, string? dateVal = null)
            {
                if (string.IsNullOrWhiteSpace(val)) return;
                var text = string.IsNullOrWhiteSpace(dateVal) ? val.Trim() : $"{val.Trim()} ({FormatIsoDate(dateVal)})";
                metaPairs.Add((label, text));
            }
            AddMeta("Delivery Note", d.DeliveryNote, d.DeliveryNoteDate);
            AddMeta("Mode / Terms of Payment", d.PaymentTerms);
            AddMeta("Buyer's Order No.", d.BuyersOrderNumber, d.BuyersOrderDate);
            AddMeta("Other References", d.OtherReferences);
            AddMeta("Original Invoice No.", d.OriginalInvoiceNumber, d.OriginalInvoiceDate);
            AddMeta("Reason for Issue", d.GstNatureOfReturn);
            var effIso = d.EffectiveDate ?? v.EffectiveDate;
            if (!string.IsNullOrWhiteSpace(effIso) && FormatIsoDate(effIso) != v.VoucherDate.ToString("dd-MM-yyyy"))
                AddMeta("Effective Date", FormatIsoDate(effIso));
            AddMeta("Dispatch Doc No.", d.DispatchDocNo);
            AddMeta("Dispatched Through", d.DispatchThrough);
            AddMeta("Destination", d.Destination);
            AddMeta("LR / RR No.", d.LrNumber ?? v.LrNumber, d.LrDate);
            AddMeta("Motor Vehicle No.", d.VehicleNumber ?? v.VehicleNumber);
            AddMeta("Carrier / Transporter", d.CarrierName ?? v.TransporterName);
            AddMeta("Terms of Delivery", d.TermsOfDelivery);
            AddMeta("GST Supply Type", d.GstSupplyType);
            if (d.IsReverseCharge == true) AddMeta("Reverse Charge (RCM)", "Applicable");
            if (!string.IsNullOrWhiteSpace(d.EcommerceGstin)) AddMeta("E-Commerce GSTIN", d.EcommerceGstin);
            AddMeta("Shipping Bill No.", d.ShippingBillNo, d.ShippingBillDate);
            AddMeta("Port Code", d.PortCode);
            var lutBond = string.Join(" / ", new[] { d.LutNumber, d.BondNumber }.Where(x => !string.IsNullOrWhiteSpace(x)));
            if (!string.IsNullOrWhiteSpace(lutBond))
            {
                var lutSuffix = !string.IsNullOrWhiteSpace(d.LutExpiryDate) ? $" valid till {FormatIsoDate(d.LutExpiryDate)}" : "";
                AddMeta("LUT / Bond No.", lutBond + lutSuffix, d.LutDate);
            }
            AddMeta("Bill of Entry No.", d.BillOfEntryNo, d.BillOfEntryDate);
            var dispatchFrom = string.Join(", ", new[] { d.DispatchFromName, d.DispatchFromPlace, d.DispatchFromState, d.DispatchFromPincode }
                .Where(x => !string.IsNullOrWhiteSpace(x)));
            AddMeta("Dispatch From", dispatchFrom);

            if (metaPairs.Count > 0)
            {
                sb.Append("<table class='meta-grid'>");
                for (int idx = 0; idx < metaPairs.Count; idx += 2)
                {
                    sb.Append("<tr>");
                    sb.Append($"<td style='width:50%'><span class='lbl'>{Esc(metaPairs[idx].Label)}:</span> <b>{Esc(metaPairs[idx].Value)}</b></td>");
                    if (idx + 1 < metaPairs.Count)
                        sb.Append($"<td style='width:50%'><span class='lbl'>{Esc(metaPairs[idx + 1].Label)}:</span> <b>{Esc(metaPairs[idx + 1].Value)}</b></td>");
                    else
                        sb.Append("<td style='width:50%'></td>");
                    sb.Append("</tr>");
                }
                sb.Append("</table>");
            }

            // e-Invoice IRN + Offline SVG QR strip (only when IRN/Ack/QR exists)
            var irn = v.Irn ?? d.Irn;
            var irnAckNo = v.IrnAckNo ?? d.IrnAckNo;
            var irnAckDate = v.IrnAckDate ?? d.IrnAckDate;
            var irnQr = v.IrnQrCode ?? d.IrnQrCode;
            if (!string.IsNullOrWhiteSpace(irn) || !string.IsNullOrWhiteSpace(irnAckNo) || !string.IsNullOrWhiteSpace(irnQr))
            {
                bool cancelled = d.IrnCancelled == true;
                sb.Append($"<div class='einvoice-box{(cancelled ? " einvoice-cancelled" : "")}'><table><tr><td>");
                sb.Append($"<b>e-Invoice Details{(cancelled ? " (CANCELLED)" : "")}</b>");
                AppendDetail(sb, "IRN", irn);
                var ackParts = new List<string>();
                if (!string.IsNullOrWhiteSpace(irnAckNo)) ackParts.Add($"Ack No: {Esc(irnAckNo)}");
                if (!string.IsNullOrWhiteSpace(irnAckDate)) ackParts.Add($"Ack Date: {Esc(FormatIsoDate(irnAckDate))}");
                if (!string.IsNullOrWhiteSpace(d.IrnIrpSource)) ackParts.Add($"IRP: {Esc(d.IrnIrpSource)}");
                if (ackParts.Count > 0) sb.Append($"<div class='muted'>{string.Join(" &nbsp;|&nbsp; ", ackParts)}</div>");
                if (cancelled && (!string.IsNullOrWhiteSpace(d.IrnCancelReason) || !string.IsNullOrWhiteSpace(d.IrnCancelDate)))
                    AppendDetail(sb, "Cancel Info", $"{FormatIsoDate(d.IrnCancelDate)} {d.IrnCancelReason}".Trim());
                sb.Append("</td>");
                if (!string.IsNullOrWhiteSpace(irnQr))
                {
                    var svg = BuildQrSvg(irnQr);
                    if (!string.IsNullOrWhiteSpace(svg))
                        sb.Append($"<td style='width:84px;text-align:right;vertical-align:middle'><div class='qr-svg'>{svg}</div></td>");
                }
                sb.Append("</tr></table></div>");
            }

            // E-Way Bill bar (only when EWB exists)
            var ewbNo = v.EwayBillNumber ?? d.EwayBillNumber;
            if (!string.IsNullOrWhiteSpace(ewbNo))
            {
                var ewbParts = new List<string> { $"<b>E-Way Bill No:</b> {Esc(ewbNo)}" };
                if (!string.IsNullOrWhiteSpace(d.EwayBillDate)) ewbParts.Add($"Date: {Esc(FormatIsoDate(d.EwayBillDate))}");
                if (!string.IsNullOrWhiteSpace(d.EwaySubType)) ewbParts.Add($"Type: {Esc(d.EwayDocType ?? "Tax Invoice")} ({Esc(d.EwaySubType)})");
                if (!string.IsNullOrWhiteSpace(d.EwayTransportMode ?? v.TransportMode)) ewbParts.Add($"Mode: {Esc(d.EwayTransportMode ?? v.TransportMode)}");
                if (!string.IsNullOrWhiteSpace(d.EwayDistanceKm)) ewbParts.Add($"Distance: {Esc(d.EwayDistanceKm)} km");
                if (!string.IsNullOrWhiteSpace(d.EwayVehicleNumber ?? v.VehicleNumber)) ewbParts.Add($"Vehicle: {Esc(d.EwayVehicleNumber ?? v.VehicleNumber)}");
                if (!string.IsNullOrWhiteSpace(d.EwayTransporterName ?? v.TransporterName))
                {
                    var tId = !string.IsNullOrWhiteSpace(d.EwayTransporterId ?? v.TransporterGstin) ? $" ({Esc(d.EwayTransporterId ?? v.TransporterGstin)})" : "";
                    ewbParts.Add($"Transporter: {Esc(d.EwayTransporterName ?? v.TransporterName)}{tId}");
                }
                sb.Append($"<div class='box'>{string.Join(" &nbsp;|&nbsp; ", ewbParts)}</div>");
            }

            var items = v.InventoryEntries;
            var adjustments = InvoiceAdjustments(v, ledgers, purchase || IsCreditNote(v));
            var postedItemRate = items.Count == 1 && Rate(items[0]) == null
                ? InferSinglePostedGstRate(items[0], adjustments) : null;

            bool showHsn = items.Count == 0 || items.Any(i => !string.IsNullOrWhiteSpace(i.HsnCode));
            bool showActual = items.Any(i => i.ActualQuantity.HasValue && i.BilledQuantity.HasValue
                && Math.Abs(i.BilledQuantity.Value) != Math.Abs(i.ActualQuantity.Value));
            bool showQty = items.Count == 0 || items.Any(i => (i.BilledQuantity ?? i.Quantity) != 0m);
            bool showRate = items.Count == 0 || items.Any(i => i.Rate != 0m);
            bool showUnit = items.Count == 0 || items.Any(i => !string.IsNullOrWhiteSpace(i.RateUnit ?? i.BilledUnit ?? i.Unit));
            bool showDisc = items.Any(i => i.DiscountPercent != 0m);
            bool showGst = items.Any(i => (Rate(i) ?? postedItemRate).HasValue) || adjustments.Any(a => GstComponent(a.LedgerName) != null);
            bool showCess = items.Any(i => (i.CessRate ?? 0m) > 0m || (i.CessAmount ?? 0m) > 0m);

            sb.Append("<table class='items'><colgroup><col style='width:4%'><col>");
            if (showHsn) sb.Append("<col style='width:10%'>");
            if (showActual) sb.Append("<col style='width:9%'>");
            if (showQty) sb.Append("<col style='width:10%'>");
            if (showRate) sb.Append("<col style='width:11%'>");
            if (showUnit) sb.Append("<col style='width:7%'>");
            if (showDisc) sb.Append("<col style='width:8%'>");
            if (showGst) sb.Append("<col style='width:8%'>");
            if (showCess) sb.Append("<col style='width:7%'>");
            sb.Append("<col style='width:14%'></colgroup>");

            sb.Append("<thead><tr><th>#</th><th>Description of Goods</th>");
            if (showHsn) sb.Append("<th>HSN/SAC</th>");
            if (showActual) sb.Append("<th class='num'>Actual Qty</th>");
            if (showQty) sb.Append("<th class='num'>Billed Qty</th>");
            if (showRate) sb.Append("<th class='num'>Rate</th>");
            if (showUnit) sb.Append("<th>Per</th>");
            if (showDisc) sb.Append("<th class='num'>Disc %</th>");
            if (showGst) sb.Append("<th class='num'>GST%</th>");
            if (showCess) sb.Append("<th class='num'>Cess%</th>");
            sb.Append("<th class='num'>Amount</th></tr></thead><tbody>");

            if (items.Count == 0)
            {
                int emptyColSpan = 2 + (showHsn ? 1 : 0) + (showActual ? 1 : 0) + (showQty ? 1 : 0)
                    + (showRate ? 1 : 0) + (showUnit ? 1 : 0) + (showDisc ? 1 : 0) + (showGst ? 1 : 0) + (showCess ? 1 : 0);
                sb.Append($"<tr><td colspan='{emptyColSpan}'>{Esc(v.Narration ?? "Voucher amount")}</td><td class='num'>{v.TotalAmount:N2}</td></tr>");
            }

            for (var i = 0; i < items.Count; i++)
            {
                var item = items[i];
                sb.Append($"<tr><td>{i + 1}</td><td><div>{Esc(item.StockItemName)}</div>");
                if (!string.IsNullOrWhiteSpace(item.ItemDescription))
                    sb.Append($"<div class='sub-desc'>{Esc(item.ItemDescription)}</div>");
                var batchMeta = new List<string>();
                if (!string.IsNullOrWhiteSpace(item.BatchName)) batchMeta.Add($"Batch: {Esc(item.BatchName)}");
                if (!string.IsNullOrWhiteSpace(item.GodownName)) batchMeta.Add($"Godown: {Esc(item.GodownName)}");
                if (!string.IsNullOrWhiteSpace(item.MfgDate)) batchMeta.Add($"Mfg: {Esc(FormatIsoDate(item.MfgDate))}");
                if (!string.IsNullOrWhiteSpace(item.ExpiryDate)) batchMeta.Add($"Exp: {Esc(FormatIsoDate(item.ExpiryDate))}");
                if (!string.IsNullOrWhiteSpace(item.TrackingNumber)) batchMeta.Add($"Track: {Esc(item.TrackingNumber)}");
                if (!string.IsNullOrWhiteSpace(item.OrderNumber)) batchMeta.Add($"Order: {Esc(item.OrderNumber)}");
                if (!string.IsNullOrWhiteSpace(item.CostCentre)) batchMeta.Add($"CC: {Esc(item.CostCentre)}");
                if (batchMeta.Count > 0)
                    sb.Append($"<div class='sub-desc'>{string.Join(" · ", batchMeta)}</div>");
                sb.Append("</td>");
                if (showHsn) sb.Append($"<td>{Display(item.HsnCode)}</td>");
                if (showActual) sb.Append($"<td class='num'>{Math.Abs(item.ActualQuantity ?? item.Quantity):0.###}</td>");
                if (showQty) sb.Append($"<td class='num'>{Math.Abs(item.BilledQuantity ?? item.Quantity):0.###}</td>");
                if (showRate) sb.Append($"<td class='num'>{Math.Abs(item.Rate):N2}</td>");
                if (showUnit) sb.Append($"<td>{Display(item.RateUnit ?? item.BilledUnit ?? item.Unit)}</td>");
                if (showDisc) sb.Append($"<td class='num'>{item.DiscountPercent:0.##}</td>");
                if (showGst) sb.Append($"<td class='num'>{(Rate(item) ?? postedItemRate)?.ToString("0.##") ?? "-"}</td>");
                if (showCess) sb.Append($"<td class='num'>{item.CessRate?.ToString("0.##") ?? "-"}</td>");
                sb.Append($"<td class='num'>{item.Amount:N2}</td></tr>");
            }
            sb.Append("</tbody></table>");

            decimal taxable = items.Count > 0 ? items.Sum(i => i.Amount) : v.TotalAmount - adjustments.Sum(x => x.Signed);

            sb.Append("<table class='totals' style='width:57%;margin-left:auto'><colgroup><col><col style='width:40%'></colgroup>");
            AddTotal(sb, "Taxable Value", taxable);
            foreach (var entry in adjustments)
                AddTotal(sb, IsRoundOffLine(entry.LedgerName) ? "Round Off" : entry.LedgerName, entry.Signed);
            var difference = Math.Round(v.TotalAmount - taxable - adjustments.Sum(x => x.Signed), 2);
            if (difference != 0) AddTotal(sb, "Unallocated voucher balance", difference);
            sb.Append($"<tr class='grand'><td>Total</td><td class='num'>₹{v.TotalAmount:N2}</td></tr></table>");

            AppendTaxSummary(sb, items, adjustments, postedItemRate);
            sb.Append($"<div class='words'><b>Amount in Words:</b> {Esc(AmountInWords(v.TotalAmount))}</div>");

            AppendBillAllocationsBox(sb, d);
            AppendBankAllocationsBox(sb, v, d);
            AppendCostCentreAllocationsBox(sb, d);

            if (bankDetails?.HasDetails == true)
            {
                sb.Append("<table class='invoice-footer'><tr><td>");
                sb.Append("<b>Bank Details</b>");
                AppendDetail(sb, "Bank", bankDetails.Name);
                AppendDetail(sb, "Account", bankDetails.Account);
                AppendDetail(sb, "IFSC", bankDetails.Ifsc);
                AppendDetail(sb, "Branch", bankDetails.Branch);
                sb.Append($"</td><td style='text-align:right'><b>For {Esc(company.Name)}</b><div class='muted'>Authorized Signatory</div></td></tr></table>");
            }
            else
            {
                sb.Append($"<table class='invoice-footer'><tr><td style='text-align:right'><b>For {Esc(company.Name)}</b><div class='muted'>Authorized Signatory</div></td></tr></table>");
            }
        }

        private static string FormatIsoDate(string? isoOrText)
        {
            if (string.IsNullOrWhiteSpace(isoOrText)) return string.Empty;
            return DateTime.TryParseExact(isoOrText.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)
                ? d.ToString("dd-MM-yyyy", CultureInfo.InvariantCulture)
                : isoOrText.Trim();
        }

        private static string? BuildQrSvg(string content)
        {
            try
            {
                var qr = QrCode.EncodeText(content.Trim(), QrCode.Ecc.Low);
                return qr.ToSvgString(1);
            }
            catch
            {
                return null;
            }
        }

        // Sales credits and purchase debits add to the total. A sales return reverses that polarity.
        private static List<(string LedgerName, decimal Signed)> InvoiceAdjustments(
            Voucher v, List<VoucherLedgerEntry> ledgers, bool positiveIsDebit) =>
            ledgers.Where(entry => entry.Amount != 0
                && !string.Equals(entry.LedgerName.Trim(), v.PartyName?.Trim(), StringComparison.OrdinalIgnoreCase)
                && (IsTaxLine(entry.LedgerName) || IsRoundOffLine(entry.LedgerName)
                    || (!v.InvoiceDetails.ItemLedgerNames.Contains(entry.LedgerName.Trim()) && !IsBaseLedger(entry.LedgerName)
                        && (v.InventoryEntries.Count > 0 || IsNamedAdjustment(entry.LedgerName)))))
                .Select(entry => (entry.LedgerName, Signed: entry.IsDebit == positiveIsDebit ? entry.Amount : -entry.Amount))
                .ToList();

        private static string Display(string? value) => string.IsNullOrWhiteSpace(value) ? "-" : Esc(value);

        private static string? PrintAddress(string? address, string? pin)
        {
            if (string.IsNullOrWhiteSpace(address)) return pin;
            return string.IsNullOrWhiteSpace(pin) || address.Contains(pin) ? address : $"{address}, {pin}";
        }

        private static void AppendDetail(StringBuilder sb, string? label, string? value)
        {
            if (string.IsNullOrWhiteSpace(value)) return;
            sb.Append($"<div class='muted'>{(label == null ? "" : label + ": ")}{Esc(value)}</div>");
        }

        private static bool IsBaseLedger(string name) =>
            Regex.IsMatch(name.Trim(), @"\A(?:sales?|purchases?)(?:\s+(?:accounts?|return|@?\d+(?:\.\d+)?%?))*\z", RegexOptions.IgnoreCase)
            || name.Contains("sales return", StringComparison.OrdinalIgnoreCase)
            || name.Contains("purchase return", StringComparison.OrdinalIgnoreCase);

        private static bool IsNamedAdjustment(string name) =>
            Regex.IsMatch(name, @"discount|freight|packing|shipping|delivery|charges", RegexOptions.IgnoreCase);

        private static void AddTotal(StringBuilder sb, string name, decimal amount) =>
            sb.Append($"<tr class='row'><td>{Esc(name)}</td><td class='num'>{amount:N2}</td></tr>");

        private static decimal? Rate(VoucherInventoryEntry item) => item.InvoiceTaxRate ?? item.TaxRate;

        private static string? GstComponent(string ledger)
        {
            var name = ledger.ToUpperInvariant();
            if (name.Contains("CGST")) return "CGST";
            if (name.Contains("SGST") || name.Contains("UTGST")) return "SGST / UTGST";
            if (name.Contains("IGST")) return "IGST";
            return null;
        }

        private static decimal? InferSinglePostedGstRate(VoucherInventoryEntry item,
            List<(string LedgerName, decimal Signed)> adjustments)
        {
            decimal taxable = item.InvoiceTaxableValue ?? item.Amount;
            if (taxable <= 0 || adjustments.Where(row => !IsTaxLine(row.LedgerName) && !IsRoundOffLine(row.LedgerName))
                    .Sum(row => row.Signed) != 0
                || adjustments.Any(row => IsTaxLine(row.LedgerName) && GstComponent(row.LedgerName) == null)) return null;

            var taxes = adjustments.Where(row => GstComponent(row.LedgerName) != null)
                .GroupBy(row => GstComponent(row.LedgerName)!)
                .ToDictionary(group => group.Key, group => group.Sum(row => row.Signed));
            bool integrated = taxes.Count == 1 && taxes.ContainsKey("IGST");
            bool local = taxes.Count == 2 && taxes.TryGetValue("CGST", out var cgst)
                && taxes.TryGetValue("SGST / UTGST", out var sgst) && cgst == sgst;
            if ((!integrated && !local) || taxes.Values.Any(amount => amount <= 0)) return null;

            var rate = Math.Round(taxes.Values.Sum() * 100 / taxable, 2, MidpointRounding.AwayFromZero);
            var expected = Math.Round(taxable * rate / (integrated ? 100 : 200), 2, MidpointRounding.AwayFromZero);
            return rate is > 0 and <= 100 && taxes.Values.All(amount => amount == expected) ? rate : null;
        }

        private static void AppendTaxSummary(StringBuilder sb, List<VoucherInventoryEntry> items,
            List<(string LedgerName, decimal Signed)> adjustments, decimal? postedItemRate)
        {
            var taxes = adjustments.Where(x => GstComponent(x.LedgerName) != null)
                .GroupBy(x => GstComponent(x.LedgerName)!)
                .Select(g => (Name: g.Key, Total: g.Sum(row => row.Signed))).ToList();
            if (items.Count == 0 || (taxes.Count == 0 && !items.Any(i => Rate(i).HasValue))) return;

            var rows = items.GroupBy(i => (Hsn: i.HsnCode, Rate: Rate(i) ?? postedItemRate))
                .Select(g => (g.Key.Hsn, g.Key.Rate, Taxable: g.Sum(i => i.InvoiceTaxableValue ?? i.Amount))).ToList();
            // Use line rates only when they reconcile to the posted tax ledgers.
            var allocations = new List<decimal[]>();
            foreach (var tax in taxes)
            {
                var amounts = rows.Select(row => Math.Round(row.Taxable * (row.Rate ?? 0m)
                    / (tax.Name == "IGST" ? 100m : 200m), 2, MidpointRounding.AwayFromZero)).ToArray();
                var residual = tax.Total - amounts.Sum();
                if (rows.Any(row => !row.Rate.HasValue) || Math.Abs(residual) > Math.Max(.02m, .01m * rows.Count))
                    Array.Clear(amounts);
                else
                    amounts[Array.IndexOf(amounts, amounts.Max())] += residual;
                allocations.Add(amounts);
            }

            sb.Append("<div class='section-title'>HSN-wise Tax Summary</div><table class='items tax-summary'><thead>");
            sb.Append("<tr><th>HSN/SAC</th><th class='num'>GST%</th><th class='num'>Taxable Value</th>");
            foreach (var tax in taxes) sb.Append($"<th class='num'>{tax.Name}</th>");
            sb.Append("</tr></thead><tbody>");
            for (var i = 0; i < rows.Count; i++)
            {
                var row = rows[i];
                sb.Append($"<tr><td>{Display(row.Hsn)}</td><td class='num'>{row.Rate?.ToString("0.##") ?? "-"}</td><td class='num'>{row.Taxable:N2}</td>");
                foreach (var allocation in allocations)
                    sb.Append($"<td class='num'>{(allocation[i] == 0 ? "-" : allocation[i].ToString("N2"))}</td>");
                sb.Append("</tr>");
            }
            var unallocated = taxes.Select((tax, index) => tax.Total - allocations[index].Sum()).ToList();
            if (unallocated.Any(value => value != 0))
            {
                sb.Append("<tr><td colspan='3'>GST without item allocation</td>");
                foreach (var amount in unallocated) sb.Append($"<td class='num'>{amount:N2}</td>");
                sb.Append("</tr>");
            }
            sb.Append($"</tbody><tfoot><tr><td colspan='2'>Total</td><td class='num'>{rows.Sum(row => row.Taxable):N2}</td>");
            foreach (var tax in taxes) sb.Append($"<td class='num'>{tax.Total:N2}</td>");
            sb.Append("</tr></tfoot></table>");
        }

        private static void AppendBillAllocationsBox(StringBuilder sb, VoucherInvoiceDetails d)
        {
            if (d.BillAllocations.Count == 0) return;
            sb.Append("<div class='box'><b>Bill-by-Bill References:</b> ");
            var refs = d.BillAllocations.Select(b =>
            {
                var name = b.TryGetValue("bill_name", out var n) ? n?.ToString() : "";
                var type = b.TryGetValue("bill_type", out var t) ? t?.ToString() : "";
                var cr = b.TryGetValue("credit_period", out var c) ? $" ({c})" : "";
                var amt = b.TryGetValue("amount", out var a) && decimal.TryParse(a?.ToString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var m)
                    ? $" ₹{m:N2}" : "";
                return $"{Esc(name)} [{Esc(type)}]{Esc(cr)}{amt}";
            });
            sb.Append(string.Join(" &nbsp;|&nbsp; ", refs));
            sb.Append("</div>");
        }

        private static void AppendBankAllocationsBox(StringBuilder sb, Voucher v, VoucherInvoiceDetails d)
        {
            var rows = new List<string>();
            foreach (var b in d.BankAllocations)
            {
                var parts = new List<string>();
                if (b.TryGetValue("transaction_type", out var tt) && !string.IsNullOrWhiteSpace(tt?.ToString())) parts.Add($"Mode: <b>{Esc(tt.ToString())}</b>");
                if (b.TryGetValue("instrument_number", out var inst) && !string.IsNullOrWhiteSpace(inst?.ToString())) parts.Add($"Inst No: <b>{Esc(inst.ToString())}</b>");
                if (b.TryGetValue("instrument_date", out var dt) && !string.IsNullOrWhiteSpace(dt?.ToString())) parts.Add($"Date: {Esc(FormatIsoDate(dt.ToString()))}");
                if (b.TryGetValue("bank_name", out var bn) && !string.IsNullOrWhiteSpace(bn?.ToString())) parts.Add($"Bank: {Esc(bn.ToString())}");
                if (b.TryGetValue("payment_favouring", out var fav) && !string.IsNullOrWhiteSpace(fav?.ToString())) parts.Add($"Favouring: {Esc(fav.ToString())}");
                if (b.TryGetValue("ifsc_code", out var ifsc) && !string.IsNullOrWhiteSpace(ifsc?.ToString())) parts.Add($"IFSC: {Esc(ifsc.ToString())}");
                if (b.TryGetValue("account_number", out var ac) && !string.IsNullOrWhiteSpace(ac?.ToString())) parts.Add($"A/C: {Esc(ac.ToString())}");
                if (b.TryGetValue("transfer_mode", out var tm) && !string.IsNullOrWhiteSpace(tm?.ToString())) parts.Add($"Transfer: {Esc(tm.ToString())}");
                if (b.TryGetValue("cheque_cross_comment", out var cc) && !string.IsNullOrWhiteSpace(cc?.ToString())) parts.Add($"Cross: {Esc(cc.ToString())}");
                if (b.TryGetValue("amount", out var am) && decimal.TryParse(am?.ToString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var m) && m > 0)
                    parts.Add($"Amt: ₹{m:N2}");
                if (parts.Count > 0) rows.Add(string.Join(" &nbsp;|&nbsp; ", parts));
            }
            if (rows.Count == 0 && (!string.IsNullOrWhiteSpace(v.BankInstrumentNumber) || !string.IsNullOrWhiteSpace(v.BankName) || !string.IsNullOrWhiteSpace(v.BankAccountNumber)))
            {
                var parts = new List<string>();
                if (!string.IsNullOrWhiteSpace(v.BankInstrumentNumber)) parts.Add($"Inst No: <b>{Esc(v.BankInstrumentNumber)}</b>");
                if (!string.IsNullOrWhiteSpace(v.BankInstrumentDate)) parts.Add($"Date: {Esc(FormatIsoDate(v.BankInstrumentDate))}");
                if (!string.IsNullOrWhiteSpace(v.BankName)) parts.Add($"Bank: {Esc(v.BankName)}");
                if (!string.IsNullOrWhiteSpace(v.BankIfsc)) parts.Add($"IFSC: {Esc(v.BankIfsc)}");
                if (!string.IsNullOrWhiteSpace(v.BankAccountNumber)) parts.Add($"A/C: {Esc(v.BankAccountNumber)}");
                if (parts.Count > 0) rows.Add(string.Join(" &nbsp;|&nbsp; ", parts));
            }
            if (rows.Count == 0) return;
            sb.Append("<div class='box'><b>Bank / Instrument Details:</b><div style='margin-top:3px'>" + string.Join("</div><div style='margin-top:2px'>", rows) + "</div></div>");
        }

        private static void AppendCostCentreAllocationsBox(StringBuilder sb, VoucherInvoiceDetails d)
        {
            if (d.CostCentreAllocations.Count == 0) return;
            var rows = d.CostCentreAllocations.Select(c =>
            {
                var cc = c.TryGetValue("cost_centre", out var cn) ? cn?.ToString() : "";
                var cat = c.TryGetValue("category", out var ca) && !string.IsNullOrWhiteSpace(ca?.ToString()) ? $"{ca} / " : "";
                var led = c.TryGetValue("ledger_name", out var ln) ? ln?.ToString() : "";
                var amt = c.TryGetValue("amount", out var a) && decimal.TryParse(a?.ToString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var m)
                    ? $" ₹{m:N2}" : "";
                return $"{Esc(cat)}{Esc(cc)} ({Esc(led)}){amt}";
            });
            sb.Append("<div class='box'><b>Cost Centre Allocations:</b> " + string.Join(" &nbsp;|&nbsp; ", rows) + "</div>");
        }

        private static void AppendVoucherBody(StringBuilder sb, Voucher v, List<VoucherLedgerEntry> ledgers)
        {
            var d = v.InvoiceDetails;
            sb.Append("<table class='meta'><tr>");
            sb.Append("<td style='width:62%'><div class='lbl'>Party</div>");
            sb.Append($"<div class='party'>{Esc(string.IsNullOrWhiteSpace(v.PartyName) ? "-" : v.PartyName)}</div>");
            AppendDetail(sb, null, PrintAddress(d.PartyAddress, d.PartyPincode));
            AppendDetail(sb, "GSTIN", v.PartyGstin ?? d.PartyGstin);
            AppendDetail(sb, "State", d.PartyState);
            sb.Append("</td><td style='width:38%;text-align:right'>");
            sb.Append($"<div class='muted'>No: <b>{Esc(v.VoucherNumber)}</b></div>");
            sb.Append($"<div class='muted'>Date: <b>{v.VoucherDate:dd-MM-yyyy}</b></div>");
            if (!string.IsNullOrWhiteSpace(d.ReferenceNumber ?? v.ReferenceNumber))
                sb.Append($"<div class='muted'>Ref No: <b>{Esc(d.ReferenceNumber ?? v.ReferenceNumber)}</b>{(string.IsNullOrWhiteSpace(d.ReferenceDate ?? v.ReferenceDate) ? "" : " (" + Esc(FormatIsoDate(d.ReferenceDate ?? v.ReferenceDate)) + ")")}</div>");
            var effIso = d.EffectiveDate ?? v.EffectiveDate;
            if (!string.IsNullOrWhiteSpace(effIso) && FormatIsoDate(effIso) != v.VoucherDate.ToString("dd-MM-yyyy"))
                sb.Append($"<div class='muted'>Effective Date: <b>{Esc(FormatIsoDate(effIso))}</b></div>");
            if (!string.IsNullOrWhiteSpace(d.OriginalInvoiceNumber))
                sb.Append($"<div class='muted'>Orig Invoice: <b>{Esc(d.OriginalInvoiceNumber)}</b>{(string.IsNullOrWhiteSpace(d.OriginalInvoiceDate) ? "" : " (" + Esc(FormatIsoDate(d.OriginalInvoiceDate)) + ")")}</div>");
            if (!string.IsNullOrWhiteSpace(d.GstNatureOfReturn))
                sb.Append($"<div class='muted'>Reason: <b>{Esc(d.GstNatureOfReturn)}</b></div>");
            sb.Append("</td></tr></table>");

            if (!string.IsNullOrWhiteSpace(v.Narration))
                sb.Append($"<div class='muted' style='margin-top:8px'>Narration: {Esc(v.Narration)}</div>");

            sb.Append("<table class='items'><colgroup><col><col style='width:14%'><col style='width:14%'></colgroup>");
            sb.Append("<tr><th>Ledger</th><th class='num'>Debit</th>");
            sb.Append("<th class='num'>Credit</th></tr>");
            foreach (var entry in ledgers)
            {
                sb.Append("<tr>");
                sb.Append($"<td>{Esc(entry.LedgerName)}</td>");
                sb.Append($"<td class='num'>{(entry.IsDebit ? entry.Amount.ToString("N2") : string.Empty)}</td>");
                sb.Append($"<td class='num'>{(entry.IsDebit ? string.Empty : entry.Amount.ToString("N2"))}</td>");
                sb.Append("</tr>");
            }
            sb.Append("</table>");

            sb.Append("<table class='totals' style='width:46%;margin-left:auto'><colgroup><col><col style='width:40%'></colgroup>");
            sb.Append($"<tr class='grand'><td>Total</td><td class='num'>₹{v.TotalAmount:N2}</td></tr></table>");
            sb.Append($"<div class='words'><b>Amount in Words:</b> {Esc(AmountInWords(v.TotalAmount))}</div>");
            AppendBankAllocationsBox(sb, v, d);
            AppendBillAllocationsBox(sb, d);
            AppendCostCentreAllocationsBox(sb, d);
        }

        private static readonly string[] Ones =
        {
            "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
            "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"
        };

        private static readonly string[] Tens =
        {
            "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"
        };

        internal static string AmountInWords(decimal amount)
        {
            long rupees = (long)Math.Floor(Math.Abs(amount));
            int paise = (int)Math.Round((Math.Abs(amount) - rupees) * 100);

            string words = rupees == 0 ? "Zero" : GroupWords(rupees);
            var result = new StringBuilder(words).Append(" Rupees");
            if (paise > 0) result.Append(" and ").Append(GroupWords(paise)).Append(" Paise");
            if (amount < 0) result.Insert(0, "Minus ");
            return result.Append(" Only").ToString();
        }

        private static string GroupWords(long number) => number switch
        {
            < 20 => Ones[number],
            < 100 => Tens[number / 10] + (number % 10 > 0 ? " " + Ones[number % 10] : ""),
            < 1000 => Ones[number / 100] + " Hundred" + (number % 100 > 0 ? " " + GroupWords(number % 100) : ""),
            < 100000 => GroupWords(number / 1000) + " Thousand" + (number % 1000 > 0 ? " " + GroupWords(number % 1000) : ""),
            < 10000000 => GroupWords(number / 100000) + " Lakh" + (number % 100000 > 0 ? " " + GroupWords(number % 100000) : ""),
            _ => GroupWords(number / 10000000) + " Crore" + (number % 10000000 > 0 ? " " + GroupWords(number % 10000000) : "")
        };
    }
}
