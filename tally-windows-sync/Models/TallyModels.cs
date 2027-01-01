using System;
using Newtonsoft.Json;

namespace TallySyncApp.Models
{
    /// <summary>
    /// Represents a Tally Ledger (Party, Bank, Expense, etc.)
    /// </summary>
    public class Ledger
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("alias")]
        public string? Alias { get; set; }

        [JsonProperty("parent_group")]
        public string? ParentGroup { get; set; }

        [JsonProperty("ledger_group")]
        public string? LedgerGroup { get; set; }

        [JsonProperty("opening_balance")]
        public decimal OpeningBalance { get; set; }

        [JsonProperty("closing_balance")]
        public decimal ClosingBalance { get; set; }

        [JsonProperty("credit_period")]
        public int? CreditPeriod { get; set; }

        [JsonProperty("credit_limit")]
        public decimal? CreditLimit { get; set; }

        [JsonProperty("address")]
        public string? Address { get; set; }

        [JsonProperty("phone")]
        public string? Phone { get; set; }

        [JsonProperty("email")]
        public string? Email { get; set; }

        [JsonProperty("gstin")]
        public string? Gstin { get; set; }

        [JsonProperty("pan")]
        public string? Pan { get; set; }

        [JsonIgnore]
        public string? State { get; set; }

        [JsonIgnore]
        public Dictionary<string, object> PartyDetails { get; set; } = new();

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name} ({ParentGroup})";
    }

    /// <summary>
    /// Represents a Tally Voucher (Production-Safe Model)
    /// Matches Supabase schema exactly.
    /// </summary>
    public class Voucher
    {
        [JsonProperty("voucher_id")]
        public string VoucherId { get; set; } = string.Empty;

        [JsonIgnore] // Prevent sending 'id' to Supabase as column doesn't exist
        public string Id { get => VoucherId; set => VoucherId = value; }

        [JsonProperty("company_id")]
        public string CompanyId { get; set; } = string.Empty;

        [JsonProperty("voucher_type")]
        public string VoucherType { get; set; } = string.Empty;

        [JsonProperty("voucher_number")]
        public string VoucherNumber { get; set; } = string.Empty;

        [JsonProperty("voucher_date")]
        public DateTime VoucherDate { get; set; }

        // Legacy compatibility
        [JsonIgnore]
        public DateTime VchDate { get => VoucherDate; set => VoucherDate = value; }

        [JsonProperty("party_name")]
        public string? PartyName { get; set; }

        // Legacy compatibility
        [JsonIgnore]
        public string? PartyLedgerName { get => PartyName; set => PartyName = value; }

        [JsonProperty("narration")]
        public string? Narration { get; set; }

        [JsonProperty("total_amount")]
        public decimal TotalAmount { get; set; }

        // Legacy compatibility
        [JsonIgnore]
        public decimal Amount { get => TotalAmount; set => TotalAmount = value; }

        [JsonProperty("ledger_entries")]
        public List<VoucherLedgerEntry> LedgerEntries { get; set; } = new();

        [JsonProperty("inventory_entries")]
        public List<VoucherInventoryEntry> InventoryEntries { get; set; } = new();

        [JsonIgnore]
        public VoucherInvoiceDetails InvoiceDetails { get; } = new();

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        // Tally voucher GUID - P1 deletion-purge identity (older cloud rows have this NULL)
        [JsonProperty("guid")]
        public string? TallyGuid { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        [JsonProperty("created_at")]
        public DateTime? CreatedAt { get; set; }

        [JsonProperty("updated_at")]
        public DateTime? UpdatedAt { get; set; }

        [JsonProperty("reference_number")]
        public string? ReferenceNumber { get; set; }

        [JsonProperty("reference_date")]
        public string? ReferenceDate { get; set; }

        [JsonProperty("party_gstin")]
        public string? PartyGstin { get; set; }

        [JsonProperty("eway_bill_number")]
        public string? EwayBillNumber { get; set; }

        [JsonProperty("vehicle_number")]
        public string? VehicleNumber { get; set; }

        [JsonProperty("transporter_name")]
        public string? TransporterName { get; set; }

        [JsonProperty("transporter_gstin")]
        public string? TransporterGstin { get; set; }

        [JsonProperty("transport_mode")]
        public string? TransportMode { get; set; }

        [JsonProperty("lr_number")]
        public string? LrNumber { get; set; }

        [JsonProperty("irn")]
        public string? Irn { get; set; }

        [JsonProperty("irn_ack_no")]
        public string? IrnAckNo { get; set; }

        [JsonProperty("irn_ack_date")]
        public string? IrnAckDate { get; set; }

        [JsonProperty("irn_qr_code")]
        public string? IrnQrCode { get; set; }

        [JsonProperty("company_gstin")]
        public string? CompanyGstin { get; set; }

        [JsonProperty("bank_name")]
        public string? BankName { get; set; }

        [JsonProperty("bank_ifsc")]
        public string? BankIfsc { get; set; }

        [JsonProperty("bank_account_number")]
        public string? BankAccountNumber { get; set; }

        [JsonProperty("bank_instrument_number")]
        public string? BankInstrumentNumber { get; set; }

        [JsonProperty("bank_instrument_date")]
        public string? BankInstrumentDate { get; set; }

        [JsonProperty("is_cancelled")]
        public bool IsCancelled { get; set; }

        [JsonProperty("is_optional")]
        public bool IsOptional { get; set; }

        [JsonProperty("is_post_dated")]
        public bool IsPostDated { get; set; }

        [JsonProperty("effective_date")]
        public string? EffectiveDate { get; set; }

        public override string ToString() => $"{VoucherType} #{VoucherNumber} - ₹{TotalAmount:N2}";

        /// <summary>
        /// Generates a deterministic ID for UPSERT: company_id*type*number_date
        /// </summary>
        public static string GenerateId(string companyId, string type, string? number, DateTime date)
        {
            string cleanNumber = (number ?? "0").Replace(" ", "").Replace("*", "").Replace("_", "");
            string cleanType = type.Replace(" ", "").ToUpper();
            return $"{companyId}*{cleanType}*{cleanNumber}_{date:yyyyMMdd}";
        }

        public void GenerateDeterministicId(string companyId)
        {
            this.CompanyId = companyId;
            // Tally GUID is stable across renames/re-dating, so both extract paths must use it.
            // Fallback keeps old rows (uploaded before the guid column existed) addressable.
            this.VoucherId = string.IsNullOrWhiteSpace(TallyGuid)
                ? GenerateId(companyId, VoucherType, VoucherNumber, VoucherDate)
                : TallyGuid!.Trim();
        }
    }

    /// <summary>
    /// One row of Tally's voucher index (light fetch: no full voucher payload).
    /// Feeds the deleted-voucher purge (P1) and the missing-voucher repair (P3).
    /// </summary>
    public class VoucherIndexEntry
    {
        public string Guid { get; set; } = string.Empty;
        public string VoucherType { get; set; } = string.Empty;
        public string VoucherNumber { get; set; } = string.Empty;
        public string? AlterId { get; set; }
        public DateTime? Date { get; set; }
    }

    public enum IndexCompleteness
    {
        Complete,    // Every ALTERID from 1 to last found is captured
        Incomplete,  // Scan stopped before covering all ALTERIDs (maxWindows reached)
        Unknown,     // Cannot determine completeness
        Failed       // Request error occurred
    }

    public class VoucherLedgerEntry
    {
        [JsonProperty("ledger_name")]
        public string LedgerName { get; set; } = string.Empty;

        [JsonProperty("amount")]
        public decimal Amount { get; set; }

        [JsonProperty("is_debit")]
        public bool IsDebit { get; set; }

        [JsonIgnore] // Not sent to Supabase directly here, extracted later
        public List<BillAllocation> BillAllocations { get; set; } = new List<BillAllocation>();

        [JsonIgnore] // Not sent to Supabase directly here, extracted later
        public List<BankAllocation> BankAllocations { get; set; } = new List<BankAllocation>();
    }

    public class VoucherInventoryEntry
    {
        [JsonProperty("stock_item_name")]
        public string StockItemName { get; set; } = string.Empty;

        [JsonProperty("quantity")]
        public decimal Quantity { get; set; }

        [JsonIgnore]
        public decimal? BilledQuantity { get; set; }

        [JsonIgnore]
        public decimal? ActualQuantity { get; set; }

        [JsonIgnore]
        public string? BilledUnit { get; set; }

        [JsonIgnore]
        public string? RateUnit { get; set; }

        [JsonIgnore]
        public decimal? InvoiceTaxRate { get; set; }

        internal bool UsesMasterGst { get; set; }

        [JsonIgnore]
        public decimal? InvoiceTaxableValue { get; set; }

        [JsonProperty("unit")]
        public string? Unit { get; set; }

        [JsonProperty("rate")]
        public decimal Rate { get; set; }

        [JsonProperty("amount")]
        public decimal Amount { get; set; }

        [JsonIgnore]
        public decimal? MrpRate { get; set; }

        [JsonProperty("discount_percent")]
        public decimal DiscountPercent { get; set; }

        [JsonProperty("hsn_code")]
        public string? HsnCode { get; set; }

        [JsonProperty("tax_rate")]
        public decimal? TaxRate { get; set; }

        [JsonProperty("taxability")]
        public string? Taxability { get; set; }

        [JsonIgnore]
        public string? ActualUnit { get; set; }

        [JsonIgnore]
        public string? ItemDescription { get; set; }

        [JsonIgnore]
        public Dictionary<string,string>? PrintFields { get; set; }

        [JsonIgnore]
        public string? GodownName { get; set; }

        [JsonIgnore]
        public string? BatchName { get; set; }

        [JsonIgnore]
        public decimal? CgstRate { get; set; }

        [JsonIgnore]
        public decimal? SgstRate { get; set; }

        [JsonIgnore]
        public decimal? IgstRate { get; set; }

        [JsonIgnore]
        public decimal? CessRate { get; set; }

        [JsonIgnore]
        public decimal? CessAmount { get; set; }

        [JsonIgnore]
        public string? CostCentre { get; set; }

        [JsonIgnore]
        public string? MfgDate { get; set; }

        [JsonIgnore]
        public string? ExpiryDate { get; set; }

        [JsonIgnore]
        public string? TrackingNumber { get; set; }

        [JsonIgnore]
        public string? OrderNumber { get; set; }
    }

    public sealed class VoucherInvoiceDetails
    {
        public string? PartyAddress { get; set; }
        public string? PartyGstin { get; set; }
        public string? PartyState { get; set; }
        public string? PlaceOfSupply { get; set; }
        public string? PartyMailingName { get; set; }
        public string? PartyPincode { get; set; }
        public string? PartyCountry { get; set; }
        public string? GstRegistrationType { get; set; }
        public string? ReferenceNumber { get; set; }
        public string? ReferenceDate { get; set; }
        public string? ConsigneeName { get; set; }
        public string? ConsigneeGstin { get; set; }
        public string? ConsigneeState { get; set; }
        public string? ConsigneeCountry { get; set; }
        public string? ConsigneePincode { get; set; }
        public string? ConsigneeAddress { get; set; }
        public string? DeliveryNote { get; set; }
        public string? DeliveryNoteDate { get; set; }
        public string? DispatchDocNo { get; set; }
        public string? DispatchThrough { get; set; }
        public string? Destination { get; set; }
        public string? CarrierName { get; set; }
        public string? LrNumber { get; set; }
        public string? LrDate { get; set; }
        public string? VehicleNumber { get; set; }
        public string? BuyersOrderNumber { get; set; }
        public string? BuyersOrderDate { get; set; }
        public string? PaymentTerms { get; set; }
        public string? OtherReferences { get; set; }
        public string? TermsOfDelivery { get; set; }
        public string? EwayBillNumber { get; set; }
        public string? EwayBillDate { get; set; }
        public string? EwayDocType { get; set; }
        public string? EwaySubType { get; set; }
        public string? EwayDistanceKm { get; set; }
        public string? EwayTransportMode { get; set; }
        public string? EwayTransporterName { get; set; }
        public string? EwayTransporterId { get; set; }
        public string? EwayDocNo { get; set; }
        public string? EwayDocDate { get; set; }
        public string? EwayVehicleNumber { get; set; }
        public string? EwayVehicleType { get; set; }
        public string? EwayConsignorPlace { get; set; }
        public string? EwayConsignorPincode { get; set; }
        public string? EwayConsigneePlace { get; set; }
        public string? EwayConsigneePincode { get; set; }
        public string? Irn { get; set; }
        public string? IrnAckNo { get; set; }
        public string? IrnAckDate { get; set; }
        public string? IrnQrCode { get; set; }
        public bool? IrnCancelled { get; set; }
        public string? IrnCancelDate { get; set; }
        public string? IrnCancelReason { get; set; }
        public string? IrnIrpSource { get; set; }
        public string? CompanyGstin { get; set; }
        public string? OriginalInvoiceNumber { get; set; }
        public string? OriginalInvoiceDate { get; set; }
        public string? GstNatureOfReturn { get; set; }
        public bool? IsReverseCharge { get; set; }
        public bool? IsEcommerceSupply { get; set; }
        public string? EcommerceGstin { get; set; }
        public string? GstSupplyType { get; set; }
        public string? ShippingBillNo { get; set; }
        public string? ShippingBillDate { get; set; }
        public string? PortCode { get; set; }
        public string? LutNumber { get; set; }
        public string? LutDate { get; set; }
        public string? LutExpiryDate { get; set; }
        public string? BondNumber { get; set; }
        public string? BillOfEntryNo { get; set; }
        public string? BillOfEntryDate { get; set; }
        public string? DispatchFromName { get; set; }
        public string? DispatchFromPlace { get; set; }
        public string? DispatchFromState { get; set; }
        public string? DispatchFromPincode { get; set; }
        public string? BillToPlace { get; set; }
        public string? ShipToPlace { get; set; }
        public bool? IsCancelled { get; set; }
        public bool? IsOptional { get; set; }
        public bool? IsPostDated { get; set; }
        public string? EffectiveDate { get; set; }
        public string? VoucherNumberSeries { get; set; }
        public string? EnteredBy { get; set; }
        public string? AlteredBy { get; set; }
        public List<Dictionary<string, object>> BillAllocations { get; } = new();
        public List<Dictionary<string, object>> BankAllocations { get; } = new();
        public List<Dictionary<string, object>> CostCentreAllocations { get; } = new();
        public HashSet<string> ItemLedgerNames { get; } = new(StringComparer.OrdinalIgnoreCase);
    }

    public sealed record VoucherInvoiceBankDetails(string? Name, string? Account, string? Ifsc, string? Branch)
    {
        public bool HasDetails => !string.IsNullOrWhiteSpace(Name) || !string.IsNullOrWhiteSpace(Account)
            || !string.IsNullOrWhiteSpace(Ifsc) || !string.IsNullOrWhiteSpace(Branch);
    }

    /// <summary>
    /// Voucher line item (debit/credit entry)
    /// </summary>
    public class VoucherEntry
    {
        [JsonProperty("ledgerId")]
        public string? LedgerId { get; set; }

        [JsonProperty("ledgerName")]
        public string LedgerName { get; set; } = string.Empty;

        [JsonProperty("amount")]
        public decimal Amount { get; set; }

        [JsonProperty("isDebit")]
        public bool IsDebit { get; set; }

        [JsonProperty("costCentre")]
        public string? CostCentre { get; set; }
    }

    /// <summary>
    /// Sales Invoice
    /// </summary>
    public class Sale
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("voucher_id")]
        public string? VoucherId { get; set; }

        [JsonProperty("company_id")]
        public string? CompanyId { get; set; }

        [JsonProperty("invoice_number")]
        public string? InvoiceNumber { get; set; }

        [JsonProperty("invoice_date")]
        public DateTime InvoiceDate { get; set; }

        [JsonProperty("party_ledger_id")]
        public string? PartyLedgerId { get; set; }

        [JsonProperty("party_ledger_name")]
        public string PartyLedgerName { get; set; } = string.Empty;

        [JsonProperty("party_gstin")]
        public string? PartyGstin { get; set; }

        [JsonProperty("place_of_supply")]
        public string? PlaceOfSupply { get; set; }

        [JsonProperty("gross_amount")]
        public decimal GrossAmount { get; set; }

        [JsonProperty("discount_amount")]
        public decimal DiscountAmount { get; set; }

        [JsonProperty("taxable_amount")]
        public decimal TaxableAmount { get; set; }

        [JsonProperty("cgst_amount")]
        public decimal CgstAmount { get; set; }

        [JsonProperty("sgst_amount")]
        public decimal SgstAmount { get; set; }

        [JsonProperty("igst_amount")]
        public decimal IgstAmount { get; set; }

        [JsonProperty("cess_amount")]
        public decimal CessAmount { get; set; }

        [JsonProperty("round_off")]
        public decimal RoundOff { get; set; }

        [JsonProperty("net_amount")]
        public decimal NetAmount { get; set; }

        [JsonProperty("is_cancelled")]
        public bool IsCancelled { get; set; }

        [JsonProperty("narration")]
        public string? Narration { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        [JsonProperty("items")]
        public List<SaleItem>? Items { get; set; }

        public override string ToString() => $"Sale #{InvoiceNumber} - ₹{NetAmount:N2}";
    }

    /// <summary>
    /// Sales invoice line item
    /// </summary>
    public class SaleItem
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("sale_id")]
        public string? SaleId { get; set; }

        [JsonProperty("company_id")]
        public string? CompanyId { get; set; }

        [JsonProperty("stock_item_id")]
        public string? StockItemId { get; set; }

        [JsonProperty("stock_item_name")]
        public string StockItemName { get; set; } = string.Empty;

        [JsonProperty("quantity")]
        public decimal Quantity { get; set; }

        [JsonProperty("unit")]
        public string? Unit { get; set; }

        [JsonProperty("rate")]
        public decimal Rate { get; set; }

        [JsonProperty("discount_percent")]
        public decimal DiscountPercent { get; set; }

        [JsonProperty("amount")]
        public decimal Amount { get; set; }

        [JsonProperty("tax_rate")]
        public decimal TaxRate { get; set; }

        [JsonProperty("hsn_code")]
        public string? HsnCode { get; set; }
    }

    /// <summary>
    /// Purchase Invoice
    /// </summary>
    public class Purchase
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("voucher_id")]
        public string? VoucherId { get; set; }

        [JsonProperty("company_id")]
        public string? CompanyId { get; set; }

        [JsonProperty("invoice_number")]
        public string? InvoiceNumber { get; set; }

        [JsonProperty("invoice_date")]
        public DateTime InvoiceDate { get; set; }

        [JsonProperty("party_ledger_id")]
        public string? PartyLedgerId { get; set; }

        [JsonProperty("party_ledger_name")]
        public string PartyLedgerName { get; set; } = string.Empty;

        [JsonProperty("party_gstin")]
        public string? PartyGstin { get; set; }

        [JsonProperty("gross_amount")]
        public decimal GrossAmount { get; set; }

        [JsonProperty("discount_amount")]
        public decimal DiscountAmount { get; set; }

        [JsonProperty("taxable_amount")]
        public decimal TaxableAmount { get; set; }

        [JsonProperty("cgst_amount")]
        public decimal CgstAmount { get; set; }

        [JsonProperty("sgst_amount")]
        public decimal SgstAmount { get; set; }

        [JsonProperty("igst_amount")]
        public decimal IgstAmount { get; set; }

        [JsonProperty("cess_amount")]
        public decimal CessAmount { get; set; }

        [JsonProperty("round_off")]
        public decimal RoundOff { get; set; }

        [JsonProperty("net_amount")]
        public decimal NetAmount { get; set; }

        [JsonProperty("is_cancelled")]
        public bool IsCancelled { get; set; }

        [JsonProperty("narration")]
        public string? Narration { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        [JsonProperty("items")]
        public List<PurchaseItem>? Items { get; set; }

        public override string ToString() => $"Purchase #{InvoiceNumber} - ₹{NetAmount:N2}";
    }

    /// <summary>
    /// Purchase invoice line item
    /// </summary>
    public class PurchaseItem
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("purchase_id")]
        public string? PurchaseId { get; set; }

        [JsonProperty("company_id")]
        public string? CompanyId { get; set; }

        [JsonProperty("stock_item_id")]
        public string? StockItemId { get; set; }

        [JsonProperty("stock_item_name")]
        public string StockItemName { get; set; } = string.Empty;

        [JsonProperty("quantity")]
        public decimal Quantity { get; set; }

        [JsonProperty("unit")]
        public string? Unit { get; set; }

        [JsonProperty("rate")]
        public decimal Rate { get; set; }

        [JsonProperty("discount_percent")]
        public decimal DiscountPercent { get; set; }

        [JsonProperty("amount")]
        public decimal Amount { get; set; }

        [JsonProperty("tax_rate")]
        public decimal TaxRate { get; set; }

        [JsonProperty("hsn_code")]
        public string? HsnCode { get; set; }
    }

    /// <summary>
    /// One GST rate slab of a master. Tally keeps a rate history: the latest slab dated
    /// on/before the voucher date is the one that applies.
    /// </summary>
    public class GstRateSlab
    {
        public DateTime From { get; set; }
        public decimal Rate { get; set; }
        /// <summary>"As per Company/Stock Group" — the rate lives on the parent group.</summary>
        public bool Inherits { get; set; }
    }

    /// <summary>
    /// Stock Group (needed only for its GST rate history)
    /// </summary>
    public class StockGroup
    {
        public string? HsnCode { get; set; }
        public string Name { get; set; } = string.Empty;
        public string? Parent { get; set; }
        public List<GstRateSlab> GstHistory { get; set; } = new();
    }

    /// <summary>
    /// Stock Item
    /// </summary>
    public class StockItem
    {
        internal string? GstHsnFallback { get; set; }
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("alias")]
        public string? Alias { get; set; }

        [JsonProperty("stock_group")]
        public string? StockGroup { get; set; }

        [JsonProperty("stock_category")]
        public string? StockCategory { get; set; }

        [JsonProperty("base_unit")]
        public string? BaseUnit { get; set; }

        [JsonProperty("opening_balance")]
        public decimal OpeningBalance { get; set; }

        [JsonProperty("opening_value")]
        public decimal OpeningValue { get; set; }

        [JsonProperty("inward_quantity")]
        public decimal InwardQuantity { get; set; }

        [JsonProperty("inward_value")]
        public decimal InwardValue { get; set; }

        [JsonProperty("outward_quantity")]
        public decimal OutwardQuantity { get; set; }

        [JsonProperty("outward_value")]
        public decimal OutwardValue { get; set; }

        [JsonProperty("closing_balance")]
        public decimal ClosingBalance { get; set; }

        [JsonProperty("closing_value")]
        public decimal ClosingValue { get; set; }

        [JsonProperty("hsn_code")]
        public string? HsnCode { get; set; }

        [JsonProperty("rate")]
        public decimal Rate { get; set; }

        [JsonProperty("gst_rate")]
        public decimal GstRate { get; set; }

        /// <summary>Item master has GST details (rate 0 means exempt, not "no GST").</summary>
        [JsonProperty("gst_applicable")]
        public bool GstApplicable { get; set; }

        [JsonProperty("additional_unit")]
        public string? AdditionalUnit { get; set; }

        [JsonProperty("alternate_unit_conversion")]
        public decimal? AlternateUnitConversion { get; set; }

        [JsonProperty("alternate_units")]
        public Dictionary<string, object> AlternateUnits { get; set; } = new();

        [JsonProperty("taxability")]
        public string? Taxability { get; set; }

        [JsonProperty("raw_data")]
        public Dictionary<string, object> RawData { get; set; } = new();

        [JsonIgnore]
        public string? PartNo { get; set; }

        /// <summary>Date-wise GST rate history from the item master.</summary>
        [JsonIgnore]
        public List<GstRateSlab> GstHistory { get; set; } = new();

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("gst_details")]
        public object GstDetails { get; set; } = new { };

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name} - {ClosingBalance} {BaseUnit}";
    }

    /// <summary>
    /// Company Information from Tally
    /// </summary>
    public class Company
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("gstin")]
        public string? Gstin { get; set; }

        [JsonProperty("formal_name")]
        public string? FormalName { get; set; }

        [JsonProperty("address")]
        public string? Address { get; set; }

        [JsonProperty("state")]
        public string? State { get; set; }

        [JsonProperty("email")]
        public string? Email { get; set; }

        [JsonProperty("phone")]
        public string? Phone { get; set; }

        [JsonProperty("tally_guid")]
        public string? TallyGuid { get; set; }

        [JsonProperty("data_path")]
        public string? DataPath { get; set; }

        [JsonIgnore]
        public string? CompanyNumber { get; set; }

        [JsonIgnore]
        public DateTime? LastVoucherDate { get; set; }

        [JsonProperty("financial_year_start")]
        public DateTime? FinancialYearStart { get; set; }

        [JsonProperty("financial_year_end")]
        public DateTime? FinancialYearEnd { get; set; }

        [JsonProperty("currency_symbol")]
        public string CurrencySymbol { get; set; } = "₹";

        [JsonProperty("owner_id")]
        public string? OwnerId { get; set; }

        [JsonIgnore]
        public Dictionary<string, object> CompanyDetails { get; set; } = new();

        public override string ToString() => Name;
    }

    /// <summary>
    /// Pending Transaction - Created on Web/App, needs to be pushed to Tally
    /// </summary>
    public class PendingTransaction
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("company_id")]
        public string CompanyId { get; set; } = string.Empty;

        [JsonProperty("transaction_type")]
        public string TransactionType { get; set; } = string.Empty; // Sales, Purchase, Receipt, Payment, etc.

        [JsonProperty("voucher_data")]
        public dynamic? VoucherData { get; set; } // JSON object with full voucher details

        [JsonProperty("status")]
        public string Status { get; set; } = "pending"; // pending, processing, synced, failed

        [JsonProperty("error_message")]
        public string? ErrorMessage { get; set; }

        [JsonProperty("created_by")]
        public string? CreatedBy { get; set; }

        [JsonProperty("created_at")]
        public DateTime CreatedAt { get; set; }

        [JsonProperty("synced_at")]
        public DateTime? SyncedAt { get; set; }

        [JsonProperty("tally_voucher_number")]
        public string? TallyVoucherNumber { get; set; }

        [JsonProperty("tally_master_id")]
        public string? TallyMasterId { get; set; }

        [JsonProperty("retry_count")]
        public int RetryCount { get; set; }
    }

    // =============================================
    // NEW TALLY MASTER DATA MODELS
    // =============================================

    /// <summary>
    /// Ledger Group (Account Group hierarchy)
    /// </summary>
    public class LedgerGroup
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("parent")]
        public string? Parent { get; set; }

        [JsonProperty("is_revenue")]
        public bool IsRevenue { get; set; }

        [JsonProperty("is_deemed_positive")]
        public bool IsDeemedPositive { get; set; }

        [JsonProperty("affects_gross_profit")]
        public bool AffectsGrossProfit { get; set; }

        [JsonProperty("sort_position")]
        public int SortPosition { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name} (Parent: {Parent})";
    }

    /// <summary>
    /// Cost Centre (Department/Branch)
    /// </summary>
    public class CostCentre
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("parent")]
        public string? Parent { get; set; }

        [JsonProperty("category")]
        public string? Category { get; set; }

        [JsonProperty("revenue_ledger_name")]
        public string? RevenueLedgerName { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name}";
    }

    /// <summary>
    /// Godown (Warehouse/Location)
    /// </summary>
    public class Godown
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("parent")]
        public string? Parent { get; set; }

        [JsonProperty("address")]
        public string? Address { get; set; }

        [JsonProperty("has_no_space")]
        public bool HasNoSpace { get; set; }

        [JsonProperty("is_internal")]
        public bool IsInternal { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name}";
    }

    /// <summary>
    /// Stock Group (Category hierarchy for items)
    /// </summary>
    public class TallyStockGroup
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("parent")]
        public string? Parent { get; set; }

        [JsonProperty("is_add_able")]
        public bool IsAddAble { get; set; } = true;

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name}";
    }

    /// <summary>
    /// Stock Category
    /// </summary>
    public class TallyStockCategory
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("parent")]
        public string? Parent { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name}";
    }

    /// <summary>
    /// Currency
    /// </summary>
    public class TallyCurrency
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("symbol")]
        public string? Symbol { get; set; }

        [JsonProperty("formal_name")]
        public string? FormalName { get; set; }

        [JsonProperty("iso_code")]
        public string? IsoCode { get; set; }

        [JsonProperty("decimal_places")]
        public int DecimalPlaces { get; set; } = 2;

        [JsonProperty("in_millions")]
        public bool InMillions { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name} ({Symbol})";
    }

    /// <summary>
    /// Voucher Type (Custom voucher types)
    /// </summary>
    public class TallyVoucherType
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("parent")]
        public string? Parent { get; set; }

        [JsonProperty("numbering_method")]
        public string? NumberingMethod { get; set; }

        [JsonProperty("is_active")]
        public bool IsActive { get; set; } = true;

        [JsonProperty("is_tax_invoice")]
        public bool IsTaxInvoice { get; set; }

        [JsonProperty("prefix")]
        public string? Prefix { get; set; }

        [JsonProperty("suffix")]
        public string? Suffix { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name} ({Parent})";
    }

    /// <summary>
    /// Unit of Measure
    /// </summary>
    public class UnitOfMeasure
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("symbol")]
        public string? Symbol { get; set; }

        [JsonProperty("formal_name")]
        public string? FormalName { get; set; }

        [JsonProperty("is_simple_unit")]
        public bool IsSimpleUnit { get; set; } = true;

        [JsonProperty("base_units")]
        public string? BaseUnits { get; set; }

        [JsonProperty("additional_units")]
        public string? AdditionalUnits { get; set; }

        [JsonProperty("conversion")]
        public decimal Conversion { get; set; }

        [JsonProperty("number_of_decimal_places")]
        public int NumberOfDecimalPlaces { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name} ({Symbol})";
    }

    /// <summary>
    /// Budget
    /// </summary>
    public class TallyBudget
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("budget_for")]
        public string? BudgetFor { get; set; }

        [JsonProperty("from_date")]
        public DateTime? FromDate { get; set; }

        [JsonProperty("to_date")]
        public DateTime? ToDate { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }

        public override string ToString() => $"{Name}";
    }

    /// <summary>
    /// Bank Allocation (cheque/bank details per voucher)
    /// </summary>
    public class BankAllocation
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("voucher_id")]
        public string? VoucherId { get; set; }

        [JsonProperty("bank_name")]
        public string? BankName { get; set; }

        [JsonProperty("instrument_number")]
        public string? InstrumentNumber { get; set; }

        [JsonProperty("instrument_date")]
        public DateTime? InstrumentDate { get; set; }

        [JsonProperty("bank_party_name")]
        public string? BankPartyName { get; set; }

        [JsonProperty("transaction_type")]
        public string? TransactionType { get; set; }

        [JsonProperty("ifsc_code")]
        public string? IfscCode { get; set; }

        [JsonProperty("account_number")]
        public string? AccountNumber { get; set; }

        [JsonProperty("amount")]
        public decimal Amount { get; set; }

        [JsonProperty("status")]
        public string Status { get; set; } = "pending";
    }

    /// <summary>
    /// Bill Allocation (bill-wise outstanding)
    /// </summary>
    public class BillAllocation
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("voucher_id")]
        public string? VoucherId { get; set; }

        [JsonProperty("ledger_name")]
        public string LedgerName { get; set; } = string.Empty;

        [JsonProperty("bill_type")]
        public string? BillType { get; set; }

        [JsonProperty("name")]
        public string Name { get; set; } = string.Empty;

        [JsonProperty("amount")]
        public decimal Amount { get; set; }

        [JsonProperty("bill_date")]
        public DateTime? BillDate { get; set; }

        [JsonProperty("due_date")]
        public DateTime? DueDate { get; set; }

        [JsonProperty("is_advance")]
        public bool IsAdvance { get; set; }

        [JsonProperty("bill_credit_period")]
        public string? BillCreditPeriod { get; set; }
    }

    /// <summary>
    /// GST Detail (per-voucher GST breakup)
    /// </summary>
    public class GstDetail
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("voucher_id")]
        public string? VoucherId { get; set; }

        [JsonProperty("voucher_number")]
        public string? VoucherNumber { get; set; }

        [JsonProperty("voucher_date")]
        public DateTime? VoucherDate { get; set; }

        [JsonProperty("voucher_type")]
        public string? VoucherType { get; set; }

        [JsonProperty("party_name")]
        public string? PartyName { get; set; }

        [JsonProperty("party_gstin")]
        public string? PartyGstin { get; set; }

        [JsonProperty("place_of_supply")]
        public string? PlaceOfSupply { get; set; }

        [JsonProperty("hsn_code")]
        public string? HsnCode { get; set; }

        [JsonProperty("item_name")]
        public string? ItemName { get; set; }

        [JsonProperty("taxable_value")]
        public decimal TaxableValue { get; set; }

        [JsonProperty("cgst_rate")]
        public decimal CgstRate { get; set; }

        [JsonProperty("cgst_amount")]
        public decimal CgstAmount { get; set; }

        [JsonProperty("sgst_rate")]
        public decimal SgstRate { get; set; }

        [JsonProperty("sgst_amount")]
        public decimal SgstAmount { get; set; }

        [JsonProperty("igst_rate")]
        public decimal IgstRate { get; set; }

        [JsonProperty("igst_amount")]
        public decimal IgstAmount { get; set; }

        [JsonProperty("cess_rate")]
        public decimal CessRate { get; set; }

        [JsonProperty("cess_amount")]
        public decimal CessAmount { get; set; }

        [JsonProperty("gst_return_type")]
        public string? GstReturnType { get; set; }
    }

    /// <summary>
    /// Price List Entry
    /// </summary>
    public class PriceListEntry
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("price_list_name")]
        public string PriceListName { get; set; } = string.Empty;

        [JsonProperty("stock_item_name")]
        public string StockItemName { get; set; } = string.Empty;

        [JsonProperty("rate")]
        public decimal Rate { get; set; }

        [JsonProperty("unit")]
        public string? Unit { get; set; }

        [JsonProperty("from_date")]
        public DateTime? FromDate { get; set; }

        [JsonProperty("to_date")]
        public DateTime? ToDate { get; set; }

        [JsonProperty("discount_percent")]
        public decimal DiscountPercent { get; set; }
    }

    /// <summary>
    /// Debit/Credit Note
    /// </summary>
    public class DebitCreditNote
    {
        [JsonProperty("id")]
        public string Id { get; set; } = string.Empty;

        [JsonProperty("voucher_id")]
        public string? VoucherId { get; set; }

        [JsonProperty("note_type")]
        public string NoteType { get; set; } = string.Empty;

        [JsonProperty("note_number")]
        public string? NoteNumber { get; set; }

        [JsonProperty("note_date")]
        public DateTime? NoteDate { get; set; }

        [JsonProperty("party_name")]
        public string? PartyName { get; set; }

        [JsonProperty("party_gstin")]
        public string? PartyGstin { get; set; }

        [JsonProperty("original_invoice_number")]
        public string? OriginalInvoiceNumber { get; set; }

        [JsonProperty("original_invoice_date")]
        public DateTime? OriginalInvoiceDate { get; set; }

        [JsonProperty("reason")]
        public string? Reason { get; set; }

        [JsonProperty("taxable_amount")]
        public decimal TaxableAmount { get; set; }

        [JsonProperty("cgst_amount")]
        public decimal CgstAmount { get; set; }

        [JsonProperty("sgst_amount")]
        public decimal SgstAmount { get; set; }

        [JsonProperty("igst_amount")]
        public decimal IgstAmount { get; set; }

        [JsonProperty("total_amount")]
        public decimal TotalAmount { get; set; }

        [JsonProperty("narration")]
        public string? Narration { get; set; }

        [JsonProperty("master_id")]
        public string? MasterId { get; set; }

        [JsonProperty("alter_id")]
        public string? AlterId { get; set; }
    }
}
