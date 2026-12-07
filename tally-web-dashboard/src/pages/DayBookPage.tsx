import './DayBookPage.css';
import { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { useFY } from '../contexts/FYContext';
import { useNavigate } from 'react-router-dom';
import { supabase, voucherApi } from '@/lib/supabase';
import { readAllPages } from '@/lib/readAllPages.mjs';
import { exportToCSV } from '@/lib/exportToCSV';
import { TallyPushBadge } from '@/components/vouchers/TallyPushBadge';
import { HeaderPortal } from '../components/layout/HeaderPortal';
import {
  format,
  parseISO,
  subDays,
  addDays,
  startOfMonth,
  endOfMonth,
  subMonths,
} from 'date-fns';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Calendar,
  Download,
  ChevronRight,
  ChevronLeft,
  X,
  Clock,
  TrendingUp,
  TrendingDown,
  CreditCard,
  Banknote,
  FileText,
  ArrowLeftRight,
  AlertCircle,
  Search,
  ArrowUpDown,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface Voucher {
  id: string;
  vch_type?: string;
  voucher_type?: string;
  vch_number?: string;
  voucher_number?: string;
  party_name?: string;
  total_amount?: number;
  grand_total?: number;
  narration?: string;
  vch_date?: string;
  voucher_date?: string;
  created_at?: string;
  company_id?: string;
  is_cancelled?: boolean;
}

interface Summary {
  total: number;
  sales: number;
  purchases: number;
  payments: number;
  receipts: number;
}

type SortOption = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';

const VOUCHER_TYPE_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  Sales: { bg: 'bg-emerald-500/10', text: 'text-emerald-400', border: 'border-emerald-500/20' },
  Purchase: { bg: 'bg-blue-500/10', text: 'text-blue-400', border: 'border-blue-500/20' },
  Payment: { bg: 'bg-amber-500/10', text: 'text-amber-400', border: 'border-amber-500/20' },
  Receipt: { bg: 'bg-purple-500/10', text: 'text-purple-400', border: 'border-purple-500/20' },
  Journal: { bg: 'bg-cyan-500/10', text: 'text-cyan-400', border: 'border-cyan-500/20' },
  Contra: { bg: 'bg-slate-500/10', text: 'text-slate-400', border: 'border-slate-500/20' },
  'Credit Note': { bg: 'bg-rose-500/10', text: 'text-rose-400', border: 'border-rose-500/20' },
  'Debit Note': { bg: 'bg-orange-500/10', text: 'text-orange-400', border: 'border-orange-500/20' },
};

const CORE_VOUCHER_TABS = [
  'Sales',
  'Purchase',
  'Payment',
  'Receipt',
  'Journal',
  'Contra',
  'Credit Note',
  'Debit Note',
];

const VOUCHER_ICONS: Record<string, React.ReactNode> = {
  Sales: <TrendingUp className="w-3.5 h-3.5" />,
  Purchase: <TrendingDown className="w-3.5 h-3.5" />,
  Payment: <CreditCard className="w-3.5 h-3.5" />,
  Receipt: <Banknote className="w-3.5 h-3.5" />,
  Journal: <FileText className="w-3.5 h-3.5" />,
  Contra: <ArrowLeftRight className="w-3.5 h-3.5" />,
  'Credit Note': <AlertCircle className="w-3.5 h-3.5" />,
  'Debit Note': <AlertCircle className="w-3.5 h-3.5" />,
};

export default function DayBookPage() {
  const { selectedCompany, can } = useAuth() as any;
  const canExportReport = typeof can === 'function' ? can('Reports:Export') : true;
  const { fyDates } = useFY();
  const navigate = useNavigate();

  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const [dateRange, setDateRange] = useState({ from: todayStr, to: todayStr });
  const [activeTab, setActiveTab] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('date-desc');
  const [showCancelled, setShowCancelled] = useState(false);

  const [selectedVoucher, setSelectedVoucher] = useState<Voucher | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [voucherDetail, setVoucherDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const isSingleDay = dateRange.from === dateRange.to;

  const presets = useMemo(() => {
    const now = new Date();
    const today = format(now, 'yyyy-MM-dd');
    const yesterday = format(subDays(now, 1), 'yyyy-MM-dd');
    const last7From = format(subDays(now, 6), 'yyyy-MM-dd');
    const thisMonthFrom = format(startOfMonth(now), 'yyyy-MM-dd');
    const thisMonthTo = format(endOfMonth(now), 'yyyy-MM-dd');
    const lastMonthDate = subMonths(now, 1);
    const lastMonthFrom = format(startOfMonth(lastMonthDate), 'yyyy-MM-dd');
    const lastMonthTo = format(endOfMonth(lastMonthDate), 'yyyy-MM-dd');
    return [
      { id: 'today', label: 'Today', from: today, to: today },
      { id: 'yesterday', label: 'Yesterday', from: yesterday, to: yesterday },
      { id: '7d', label: '7 Days', from: last7From, to: today },
      { id: 'month', label: 'This Month', from: thisMonthFrom, to: thisMonthTo },
      { id: 'last-month', label: 'Last Month', from: lastMonthFrom, to: lastMonthTo },
      { id: 'fy', label: 'Full FY', from: fyDates.from, to: fyDates.to },
    ];
  }, [fyDates.from, fyDates.to]);

  const { data: vouchers = [], isLoading: loading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['daybook', selectedCompany?.id, dateRange.from, dateRange.to],
    queryFn: async () => {
      if (!selectedCompany?.id) return [];
      const { data, error: fetchError } = await readAllPages(() =>
        supabase
          .from('vouchers')
          .select('*')
          .eq('company_id', selectedCompany.id)
          .eq('is_deleted', false)
          .gte('voucher_date', dateRange.from)
          .lte('voucher_date', dateRange.to)
          .order('voucher_date', { ascending: false })
          .order('id', { ascending: false })
      );
      if (fetchError) throw fetchError;
      return (data || []).map((r: any) => ({
        ...r,
        vch_type: r.vch_type || r.voucher_type || 'Voucher',
        vch_number: r.vch_number || r.voucher_number || '-',
        vch_date: r.vch_date || r.voucher_date || '',
        total_amount: Math.abs(Number(r.total_amount ?? r.grand_total) || 0),
      })) as Voucher[];
    },
    enabled: !!selectedCompany?.id && !!dateRange.from && !!dateRange.to,
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!showModal || !selectedVoucher?.id) {
      setVoucherDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    void voucherApi
      .getById(selectedVoucher.id)
      .then((res: any) => {
        if (!cancelled && res?.data) {
          setVoucherDetail(res.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showModal, selectedVoucher?.id]);

  const cancelledCount = useMemo(
    () => vouchers.filter((v) => v.is_cancelled).length,
    [vouchers]
  );

  const activeVouchers = useMemo(
    () => (showCancelled ? vouchers : vouchers.filter((v) => !v.is_cancelled)),
    [vouchers, showCancelled]
  );

  const voucherTabs = useMemo(() => {
    const presentExtra = Array.from(
      new Set(
        activeVouchers
          .map((v) => v.vch_type || '')
          .filter((t) => t && !CORE_VOUCHER_TABS.includes(t))
      )
    ).sort();
    return ['All', ...CORE_VOUCHER_TABS, ...presentExtra];
  }, [activeVouchers]);

  useEffect(() => {
    if (activeTab !== 'All' && !voucherTabs.includes(activeTab)) {
      setActiveTab('All');
    }
  }, [voucherTabs, activeTab]);

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = { All: activeVouchers.length };
    for (const v of activeVouchers) {
      const t = v.vch_type || 'Voucher';
      counts[t] = (counts[t] || 0) + 1;
    }
    return counts;
  }, [activeVouchers]);

  const filteredVouchers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeVouchers.filter((v) => {
      if (activeTab !== 'All' && v.vch_type !== activeTab) return false;
      if (!q) return true;
      const party = (v.party_name || '').toLowerCase();
      const num = (v.vch_number || '').toLowerCase();
      const narration = (v.narration || '').toLowerCase();
      const vtype = (v.vch_type || '').toLowerCase();
      const amtStr = String(v.total_amount ?? '');
      return (
        party.includes(q) ||
        num.includes(q) ||
        narration.includes(q) ||
        vtype.includes(q) ||
        amtStr.includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'date-desc') {
        return (b.vch_date || '').localeCompare(a.vch_date || '') || String(b.id).localeCompare(String(a.id));
      }
      if (sortBy === 'date-asc') {
        return (a.vch_date || '').localeCompare(b.vch_date || '') || String(a.id).localeCompare(String(b.id));
      }
      if (sortBy === 'amount-desc') {
        return (b.total_amount || 0) - (a.total_amount || 0);
      }
      return (a.total_amount || 0) - (b.total_amount || 0);
    });
  }, [activeVouchers, activeTab, searchQuery, sortBy]);

  const summary = useMemo(() => {
    const s: Summary = { total: filteredVouchers.length, sales: 0, purchases: 0, payments: 0, receipts: 0 };
    for (const r of filteredVouchers) {
      const t = r.vch_type;
      const amt = r.total_amount || 0;
      if (t === 'Sales') s.sales += amt;
      else if (t === 'Purchase') s.purchases += amt;
      else if (t === 'Payment') s.payments += amt;
      else if (t === 'Receipt') s.receipts += amt;
    }
    return s;
  }, [filteredVouchers]);

  const handleFromChange = (value: string) => {
    if (!value) return;
    setDateRange((prev) => ({ from: value, to: value > prev.to ? value : prev.to }));
  };

  const handleToChange = (value: string) => {
    if (!value) return;
    setDateRange((prev) => ({ from: value < prev.from ? value : prev.from, to: value }));
  };

  const stepSingleDay = (delta: number) => {
    if (!dateRange.from) return;
    const base = parseISO(dateRange.from);
    const nextStr = format(delta > 0 ? addDays(base, delta) : subDays(base, Math.abs(delta)), 'yyyy-MM-dd');
    setDateRange({ from: nextStr, to: nextStr });
  };

  const handleRowClick = (voucher: Voucher) => {
    if (voucher.vch_type === 'Sales') {
      navigate(`/invoice/${voucher.id}`);
    } else {
      setSelectedVoucher(voucher);
      setShowModal(true);
    }
  };

  const handleExportCSV = () => {
    if (!canExportReport) {
      toast.error('You do not have permission to export reports');
      return;
    }
    if (filteredVouchers.length === 0) {
      toast.error('No data to export');
      return;
    }

    const rows = filteredVouchers.map((v) => ({
      date: v.vch_date || '',
      type: v.vch_type || '',
      number: v.vch_number || '',
      party: v.party_name || '',
      amount: (v.total_amount || 0).toFixed(2),
      narration: v.narration || '',
    }));

    const rangeLabel = isSingleDay ? dateRange.from : `${dateRange.from}_to_${dateRange.to}`;
    exportToCSV(
      rows,
      [
        { key: 'date', label: 'Date' },
        { key: 'type', label: 'Voucher Type' },
        { key: 'number', label: 'Voucher #' },
        { key: 'party', label: 'Party Name' },
        { key: 'amount', label: 'Amount (INR)' },
        { key: 'narration', label: 'Narration' },
      ],
      `day-book-${rangeLabel}.csv`
    );
    toast.success('CSV exported');
  };

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(amount);

  const safeFormatDate = (dateStr?: string, pattern = 'd MMM yyyy') => {
    if (!dateStr) return '--';
    try {
      return format(parseISO(dateStr), pattern);
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="daybook-page min-h-screen px-2 md:px-4 pb-24 max-w-7xl mx-auto">
      <HeaderPortal type="title">
        <div>
          <h1 className="text-sm md:text-lg font-bold text-white leading-none">Day Book</h1>
          <p className="hidden md:block text-[9px] font-bold text-zinc-400 uppercase tracking-widest mt-0.5">
            {isSingleDay
              ? safeFormatDate(dateRange.from, 'd MMM yyyy')
              : `${safeFormatDate(dateRange.from, 'd MMM yy')} – ${safeFormatDate(dateRange.to, 'd MMM yy')}`}
          </p>
        </div>
      </HeaderPortal>

      <HeaderPortal type="filters">
        <div className="hidden md:flex items-center gap-1.5">
          {isSingleDay && (
            <button
              type="button"
              onClick={() => stepSingleDay(-1)}
              className="p-1.5 bg-zinc-900/50 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white"
              title="Previous Day"
              aria-label="Previous Day"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-900/50 border border-zinc-800 rounded-lg text-xs">
            <Calendar className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <input
              type="date"
              aria-label="From date"
              value={dateRange.from}
              onChange={(e) => handleFromChange(e.target.value)}
              className="bg-transparent text-zinc-200 text-xs outline-none w-28"
            />
            <span className="text-[10px] text-zinc-500 font-bold">TO</span>
            <input
              type="date"
              aria-label="To date"
              value={dateRange.to}
              onChange={(e) => handleToChange(e.target.value)}
              className="bg-transparent text-zinc-200 text-xs outline-none w-28"
            />
          </div>
          {isSingleDay && (
            <button
              type="button"
              onClick={() => stepSingleDay(1)}
              className="p-1.5 bg-zinc-900/50 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white"
              title="Next Day"
              aria-label="Next Day"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="p-1.5 bg-zinc-900/50 border border-zinc-800 rounded-lg text-zinc-400 hover:text-cyan-400"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </HeaderPortal>

      <HeaderPortal type="actions">
        {canExportReport && (
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-2 px-3 py-1.5 bg-zinc-900/50 border border-zinc-800 rounded-lg text-zinc-400 hover:text-cyan-400 hover:border-cyan-500/30 transition-colors text-xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>
        )}
      </HeaderPortal>

      {/* Mobile date range bar */}
      <div className="daybook-date md:hidden flex items-center gap-1.5 mb-2.5 mt-3">
        {isSingleDay && (
          <button
            type="button"
            onClick={() => stepSingleDay(-1)}
            className="p-2 rounded-xl border text-xs"
            aria-label="Previous Day"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
        <div className="flex-1 grid grid-cols-2 gap-1.5">
          <input
            type="date"
            aria-label="From date"
            value={dateRange.from}
            onChange={(e) => handleFromChange(e.target.value)}
            className="w-full px-2.5 py-2 border rounded-xl text-xs outline-none"
          />
          <input
            type="date"
            aria-label="To date"
            value={dateRange.to}
            onChange={(e) => handleToChange(e.target.value)}
            className="w-full px-2.5 py-2 border rounded-xl text-xs outline-none"
          />
        </div>
        {isSingleDay && (
          <button
            type="button"
            onClick={() => stepSingleDay(1)}
            className="p-2 rounded-xl border text-xs"
            aria-label="Next Day"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Quick Presets */}
      <div className="daybook-presets flex items-center gap-1.5 mb-3 mt-1 overflow-x-auto scrollbar-hide">
        {presets.map((p) => {
          const isActive = dateRange.from === p.from && dateRange.to === p.to;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setDateRange({ from: p.from, to: p.to })}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap border transition-colors ${
                isActive ? 'daybook-preset-active' : ''
              }`}
            >
              {p.label}
            </button>
          );
        })}
        {cancelledCount > 0 && (
          <label className="ml-auto flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap cursor-pointer select-none daybook-cancelled-toggle">
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => setShowCancelled(e.target.checked)}
            />
            <span>Cancelled ({cancelledCount})</span>
          </label>
        )}
      </div>

      {/* Summary Cards */}
      <div className="daybook-summary grid grid-cols-5 mb-3">
        {[
          { label: 'Vouchers', value: summary.total.toString(), icon: <FileText className="w-3 h-3" />, color: 'text-cyan-400' },
          { label: 'Sales', value: formatCurrency(summary.sales), icon: <TrendingUp className="w-3 h-3" />, color: 'text-emerald-400' },
          { label: 'Purchases', value: formatCurrency(summary.purchases), icon: <TrendingDown className="w-3 h-3" />, color: 'text-blue-400' },
          { label: 'Payments', value: formatCurrency(summary.payments), icon: <CreditCard className="w-3 h-3" />, color: 'text-amber-400' },
          { label: 'Receipts', value: formatCurrency(summary.receipts), icon: <Banknote className="w-3 h-3" />, color: 'text-purple-400' },
        ].map((item) => (
          <div key={item.label} className="min-w-0">
            <div className={`flex items-center gap-1 ${item.color} mb-0.5`}>
              {item.icon}
              <span className="text-[8px] sm:text-[9px] font-bold uppercase truncate">{item.label}</span>
            </div>
            <p className="text-[10px] sm:text-xs font-bold truncate">{item.value}</p>
          </div>
        ))}
      </div>

      {/* Search & Sort Toolbar */}
      <div className="daybook-toolbar flex flex-wrap items-center gap-2 mb-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search party, voucher #, narration, or amount..."
            className="daybook-search-input w-full pl-8 pr-8 py-1.5 rounded-xl border text-xs outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--on-surface)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 daybook-sort-wrap px-2.5 py-1.5 rounded-xl border text-xs">
          <ArrowUpDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          <select
            aria-label="Sort vouchers"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="bg-transparent text-xs font-medium outline-none cursor-pointer"
          >
            <option value="date-desc">Date (Newest)</option>
            <option value="date-asc">Date (Oldest)</option>
            <option value="amount-desc">Amount (High → Low)</option>
            <option value="amount-asc">Amount (Low → High)</option>
          </select>
        </div>
      </div>

      {/* Voucher Type Tabs */}
      <div className="daybook-tabs flex items-center gap-1 mb-3 overflow-x-auto scrollbar-hide">
        {voucherTabs.map((tab) => {
          const count = tabCounts[tab] || 0;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-semibold whitespace-nowrap border transition-all ${
                activeTab === tab ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30' : ''
              }`}
            >
              {tab}
              <span className="text-[9px] px-1.5 py-0.5 rounded-full">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Voucher List */}
      <div className="daybook-list overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-8 h-8 border-2 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center justify-center py-16 text-rose-500 gap-2 px-4 text-center">
            <AlertCircle className="w-8 h-8" />
            <p className="text-sm font-semibold">Failed to load Day Book</p>
            <p className="text-xs text-[var(--text-muted)]">{(error as any)?.message || 'Please try again.'}</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="mt-1 px-3 py-1.5 rounded-lg bg-[var(--primary)] text-white text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        ) : filteredVouchers.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-zinc-500">
            <Calendar className="w-10 h-10 mb-2 opacity-30" />
            <p className="font-medium text-sm">No vouchers found</p>
            <p className="text-xs mt-1">
              {searchQuery
                ? `No matches for "${searchQuery}" in this range`
                : `No ${activeTab === 'All' ? '' : activeTab.toLowerCase()} vouchers between ${dateRange.from} and ${dateRange.to}`}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop header row */}
            <div className="hidden sm:grid grid-cols-[105px_100px_90px_1fr_115px_1fr_auto] gap-2 px-3 py-2 text-[9px] font-bold text-zinc-500 uppercase tracking-wider border-b border-zinc-800/50">
              <div>{isSingleDay ? 'Date / Time' : 'Date'}</div>
              <div>Type</div>
              <div>#</div>
              <div>Party</div>
              <div className="text-right">Amount</div>
              <div className="hidden lg:block">Narration</div>
              <div className="w-4" />
            </div>

            <AnimatePresence>
              {filteredVouchers.map((v, i) => {
                const vtype = v.vch_type || 'Voucher';
                const colors = VOUCHER_TYPE_COLORS[vtype] || {
                  bg: 'bg-zinc-500/10',
                  text: 'text-zinc-400',
                  border: 'border-zinc-500/20',
                };
                return (
                  <motion.div
                    key={v.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ delay: Math.min(i * 0.01, 0.15) }}
                    onClick={() => handleRowClick(v)}
                    className="daybook-row group grid grid-cols-[auto_1fr_auto_auto] sm:grid-cols-[105px_100px_90px_1fr_115px_1fr_auto] gap-1 sm:gap-2 px-3 py-2 items-center transition-colors border-b last:border-b-0 cursor-pointer"
                  >
                    {/* Date / Time */}
                    <div className="text-[10px] text-zinc-500 flex items-center gap-1 sm:col-span-1 whitespace-nowrap">
                      <Clock className="w-3 h-3 sm:hidden shrink-0" />
                      <span>{safeFormatDate(v.vch_date, 'd MMM yy')}</span>
                      {isSingleDay && v.created_at && (
                        <span className="hidden xl:inline text-[9px] opacity-75">
                          · {safeFormatDate(v.created_at, 'hh:mm a')}
                        </span>
                      )}
                    </div>

                    {/* Type badge */}
                    <div className="sm:col-span-1 flex items-center gap-1">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] sm:text-[10px] font-bold border ${colors.bg} ${colors.text} ${colors.border}`}
                      >
                        {VOUCHER_ICONS[vtype] || <FileText className="w-3 h-3" />}
                        <span className="hidden sm:inline truncate max-w-[72px]">{vtype}</span>
                        <span className="sm:hidden">{vtype.slice(0, 3)}</span>
                      </span>
                    </div>

                    {/* Voucher # */}
                    <div className="text-[10px] sm:text-xs text-zinc-400 font-mono sm:col-span-1 truncate">
                      {v.vch_number}
                    </div>

                    {/* Party Name */}
                    <div className="min-w-0 sm:col-span-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs sm:text-sm text-zinc-200 truncate font-medium">
                          {v.party_name || '-'}
                        </p>
                        {v.is_cancelled && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 font-bold shrink-0">
                            Cancelled
                          </span>
                        )}
                      </div>
                      <TallyPushBadge narration={v.narration} />
                      <p className="text-[9px] text-zinc-600 truncate hidden lg:block">{v.narration || '-'}</p>
                    </div>

                    {/* Amount */}
                    <div className="text-[11px] sm:text-sm font-bold text-white text-right tabular-nums sm:col-span-1">
                      {formatCurrency(v.total_amount || 0)}
                    </div>

                    {/* Narration tablet */}
                    <div className="hidden sm:block lg:hidden text-[9px] text-zinc-600 truncate sm:col-span-1">
                      {v.narration || '-'}
                    </div>

                    {/* Chevron */}
                    <div className="sm:col-span-1 flex justify-end">
                      <ChevronRight className="w-4 h-4 text-zinc-500 group-hover:text-cyan-400 transition-colors" />
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>

            {/* Footer */}
            <div className="daybook-footer flex items-center justify-between px-3 py-2.5 border-t text-xs">
              <span>
                {filteredVouchers.length} voucher{filteredVouchers.length !== 1 ? 's' : ''}
                {filteredVouchers.length !== activeVouchers.length ? ` (of ${activeVouchers.length})` : ''}
              </span>
              <span className="font-bold text-white tabular-nums">
                Total: {formatCurrency(filteredVouchers.reduce((sum, v) => sum + (v.total_amount || 0), 0))}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Voucher Detail Modal */}
      <AnimatePresence>
        {showModal && selectedVoucher && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={() => setShowModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="daybook-dialog w-full max-w-lg border rounded-2xl p-6 shadow-2xl max-h-[85vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-bold text-white">Voucher Details</h2>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-zinc-500">Type</span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border ${
                      VOUCHER_TYPE_COLORS[selectedVoucher.vch_type || '']?.bg || 'bg-zinc-500/10'
                    } ${VOUCHER_TYPE_COLORS[selectedVoucher.vch_type || '']?.text || 'text-zinc-400'} ${
                      VOUCHER_TYPE_COLORS[selectedVoucher.vch_type || '']?.border || 'border-zinc-500/20'
                    }`}
                  >
                    {VOUCHER_ICONS[selectedVoucher.vch_type || ''] || <FileText className="w-3.5 h-3.5" />}
                    {selectedVoucher.vch_type}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-sm text-zinc-500">Voucher #</span>
                  <span className="text-sm text-zinc-200 font-mono">{selectedVoucher.vch_number}</span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-sm text-zinc-500">Party</span>
                  <span className="text-sm text-zinc-200">{selectedVoucher.party_name || '-'}</span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-sm text-zinc-500">Amount</span>
                  <span className="text-lg font-bold text-white">
                    {formatCurrency(selectedVoucher.total_amount || 0)}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-sm text-zinc-500">Date</span>
                  <span className="text-sm text-zinc-200">{safeFormatDate(selectedVoucher.vch_date)}</span>
                </div>

                {selectedVoucher.narration && (
                  <div className="pt-2 border-t border-zinc-800">
                    <span className="text-xs text-zinc-500 block mb-1">Narration</span>
                    <p className="text-sm text-zinc-300 leading-relaxed">{selectedVoucher.narration}</p>
                  </div>
                )}

                {/* Double-Entry Ledger Lines */}
                <div className="pt-3 border-t border-zinc-800">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500 block mb-2">
                    Ledger Entries (Dr / Cr)
                  </span>
                  {detailLoading ? (
                    <div className="py-4 flex justify-center">
                      <div className="w-5 h-5 border-2 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
                    </div>
                  ) : voucherDetail?.ledger_entries?.length > 0 ? (
                    <div className="rounded-xl border border-zinc-800 divide-y divide-zinc-800/70 overflow-hidden">
                      {voucherDetail.ledger_entries.map((le: any, idx: number) => (
                        <div key={le.id || idx} className="flex items-center justify-between px-3 py-2 text-xs">
                          <span className="text-zinc-200 truncate pr-2">{le.ledger_name}</span>
                          <div className="flex items-center gap-2 shrink-0 font-mono">
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                le.is_debit ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                              }`}
                            >
                              {le.is_debit ? 'Dr' : 'Cr'}
                            </span>
                            <span className="font-semibold text-white">
                              {formatCurrency(Math.abs(Number(le.amount) || 0))}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">No double-entry breakdown synced for this voucher.</p>
                  )}
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setShowModal(false);
                      navigate(`/vouchers/${selectedVoucher.id}`);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-semibold"
                  >
                    View Full Voucher <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
