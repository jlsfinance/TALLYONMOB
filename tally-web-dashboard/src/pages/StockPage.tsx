import { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { stockApi, supabase } from '../lib/insforge';
import { Package, Search, AlertTriangle, Grid, List as ListIcon, TrendingUp, Filter, Activity, Share2, Download, FileSpreadsheet, Plus } from 'lucide-react';
import toast from 'react-hot-toast';

import { Card, Badge, Spinner, EmptyState, MetricCard, ListItem } from '../components/ui/GlassUI';
import { SkeletonTable } from '../components/ui/Skeleton';
import { motion, AnimatePresence } from 'framer-motion';
import { subDays, format } from 'date-fns';
import { HeaderPortal } from '../components/layout/HeaderPortal';
import './StockPage.css';

export default function StockPage() {
    const { selectedCompany, can } = useAuth() as any;
    const canExportReport = typeof can === 'function' ? can('Reports:Export') : true;
    const canShareReport = typeof can === 'function' ? can('Reports:Share') : true;
    const navigate = useNavigate();
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedGroup, setSelectedGroup] = useState('all');
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [activeTab, setActiveTab] = useState<'inventory' | 'analysis'>('inventory');
    const [analysisLoading, setAnalysisLoading] = useState(false);
    const [profitability, setProfitability] = useState<any[]>([]);
    const [deadStock, setDeadStock] = useState<any[]>([]);

    const { data: stockItemsData, isLoading: stockItemsLoading } = useQuery(
        ['stockItems', selectedCompany?.id],
        async () => {
            if (!selectedCompany?.id) return [];
            const { data, error } = await stockApi.list(selectedCompany.id);
            if (error) throw error;
            const synced = (data || []).filter((s: any) => !s?.is_deleted);
            const syncedNames = new Set(synced.map((s: any) => String(s?.name || '').trim().toLowerCase()));

            const { data: pendingRows } = await supabase
                .from('pending_transactions')
                .select('id, status, voucher_data, created_at, error_message')
                .eq('company_id', selectedCompany.id)
                .in('transaction_type', ['STOCK_ITEM_CREATE', 'ITEM_CREATE', 'CREATE_STOCK_ITEM', 'CREATE_ITEM'])
                .in('status', ['pending', 'processing', 'failed'])
                .order('created_at', { ascending: false });

            const pendingItems: any[] = [];
            for (const p of (pendingRows || [])) {
                const d = (p.voucher_data && typeof p.voucher_data === 'object') ? p.voucher_data : {};
                const itemName = String(d.name || d.stock_item_name || d.item_name || '').trim();
                if (!itemName || syncedNames.has(itemName.toLowerCase())) continue;
                syncedNames.add(itemName.toLowerCase());
                pendingItems.push({
                    id: p.id,
                    name: itemName,
                    stock_group: d.stock_group || 'Primary',
                    unit: d.unit || d.base_unit || 'pcs',
                    current_stock: Number(d.opening_stock) || 0,
                    closing_value: (Number(d.opening_stock) || 0) * (Number(d.rate) || 0),
                    gst_rate: Number(d.gst_rate) || 0,
                    is_pending_create: true,
                    pending_status: p.status,
                });
            }
            return [...pendingItems, ...synced];
        },
        {
            enabled: !!selectedCompany?.id,
            staleTime: 3 * 60 * 1000,
            refetchOnWindowFocus: false,
        }
    );

    const stockItems = stockItemsData || [];
    const loading = stockItemsLoading;

    const stats = useMemo(() => {
        return {
            totalItems: stockItems.length,
            totalValue: stockItems.reduce((s: number, item: any) => s + (item.closing_value || 0), 0),
            lowStock: stockItems.filter((item: any) => (item.current_stock || 0) < 10).length
        };
    }, [stockItems]);

    // Groups come from the loaded items so we don't run a second full-table query.
    const groups: string[] = useMemo(
        () => [...new Set(stockItems.map((s: any) => s.stock_group).filter(Boolean))].sort() as string[],
        [stockItems]
    );

    const loadAnalysis = async () => {
        setAnalysisLoading(true);
        try {
            // Analysis logic placeholder
        } catch { /* no-op */ } finally {
            setAnalysisLoading(false);
        }
    };

    useEffect(() => {
        if (selectedCompany && activeTab === 'analysis') {
            loadAnalysis();
        }
    }, [selectedCompany, activeTab, stockItems]);

    const openStockItem = (item: any) => {
        if (item?.is_pending_create) {
            toast(item.pending_status === 'failed'
                ? 'Stock item sync failed. Check connector logs or retry.'
                : 'Stock item is queued for Tally sync.');
            return;
        }
        const directId = item?.id || item?.stock_item_id || null;
        if (directId) {
            navigate('/stock/' + directId);
            return;
        }

        const byName = stockItems.find((s: any) => String(s?.name || '').toLowerCase() === String(item?.name || '').toLowerCase());
        if (byName?.id) navigate('/stock/' + byName.id);
    };

    const formatCurrency = (amount: number) => {
        const absAmount = Math.abs(amount || 0);
        if (absAmount >= 10000000) return `₹${(absAmount / 10000000).toFixed(2)}Cr`;
        if (absAmount >= 100000) return `₹${(absAmount / 100000).toFixed(2)}L`;
        return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(absAmount);
    };

    const formatQuantity = (qty: number, unit: string) => {
        if (!qty && qty !== 0) return '-';
        return `${qty.toFixed(qty % 1 === 0 ? 0 : 2)} ${unit || ''}`.trim();
    };

    const filteredStock = stockItems.filter((item: any) =>
        (selectedGroup === 'all' || item.stock_group === selectedGroup) && (
            item.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
            item.stock_group?.toLowerCase().includes(searchTerm.toLowerCase())
        )
    );

    const generatePDF = async () => {
        const [{ jsPDF }, { autoTable }] = await Promise.all([
            import('jspdf'),
            import('jspdf-autotable')
        ]);
        const doc = new jsPDF();
        const companyName = selectedCompany?.name || 'Company';
        const date = format(new Date(), 'dd MMM yyyy');

        doc.setFontSize(18);
        doc.text(`Live Stock Availability - ${companyName}`, 14, 20);
        doc.setFontSize(10);
        doc.text(`Generated on: ${date}`, 14, 28);

        let availableStock = filteredStock.filter((s: any) => s.current_stock > 0);

        autoTable(doc, {
            startY: 35,
            head: [['Item Name', 'Group', 'Available Qty', 'Valuation (Rs)']],
            body: availableStock.map((s: any) => [
                s.name,
                s.stock_group || 'General',
                formatQuantity(s.current_stock, s.unit),
                formatCurrency(s.closing_value).replace('₹', '')
            ]),
            theme: 'striped',
            headStyles: { fillColor: [41, 128, 185] }
        });

        return doc;
    };

    const handleDownloadPDF = async () => {
        if (!canExportReport) return;
        const doc = await generatePDF();
        doc.save(`Live_Stock_${format(new Date(), 'dd-MM-yyyy')}.pdf`);
    };

    const handleExportCSV = () => {
        if (!canExportReport) return;
        const headers = [
            { key: 'name', label: 'Item Name' },
            { key: 'stock_group', label: 'Group' },
            { key: 'opening_stock', label: 'Opening Stock' },
            { key: 'current_stock', label: 'Current Stock' },
            { key: 'standard_rate', label: 'Rate' },
            { key: 'closing_value', label: 'Stock Value' }
        ];
        import('../lib/exportToCSV').then(({ exportToCSV }) => {
            exportToCSV(
                filteredStock,
                headers,
                `Stock_${selectedCompany.name}_${format(new Date(), 'dd-MM-yyyy')}.csv`
            );
        }).catch(err => {
            alert('Failed to export: ' + err.message);
        });
    };

    const handleSharePDF = async () => {
        if (!canShareReport) return;
        try {
            const doc = await generatePDF();
            const pdfBlob = doc.output('blob');
            const file = new File([pdfBlob], `Live_Stock_${format(new Date(), 'dd-MM-yyyy')}.pdf`, { type: 'application/pdf' });

            if (navigator.share) {
                await navigator.share({
                    title: 'Live Stock List',
                    text: `Available stock for ${selectedCompany?.name}`,
                    files: [file]
                });
            } else {
                alert('Sharing is not supported on this browser. Try downloading instead.');
            }
        } catch (error) {
            console.error('Error sharing PDF:', error);
        }
    };

    const [showSearch, setShowSearch] = useState(false);

    if (!selectedCompany) return null;

    return (
        <div className="stock-app-page space-y-6 md:space-y-8 max-w-7xl mx-auto">
            <HeaderPortal type="title">
                <div className="min-w-0">
                    <h1 className="text-sm md:text-xl font-black text-[var(--on-surface)] tracking-tighter uppercase leading-none truncate">Warehouse Node</h1>
                    <p className="hidden md:block text-[var(--text-muted)] font-bold text-[9px] uppercase tracking-widest mt-0.5">{stats.totalItems} Active SKU • {selectedCompany.name}</p>
                </div>
            </HeaderPortal>

            <HeaderPortal type="search">
                <div className="flex items-center gap-2">
                    <AnimatePresence>
                        {showSearch ? (
                            <motion.div
                                initial={{ width: 0, opacity: 0 }}
                                animate={{ width: '200px', opacity: 1 }}
                                exit={{ width: 0, opacity: 0 }}
                                className="relative overflow-hidden"
                            >
                                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--primary)]" />
                                <input
                                    autoFocus
                                    placeholder="Search..."
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    onBlur={() => !searchTerm && setShowSearch(false)}
                                    className="w-full bg-[var(--surface-variant)] border border-[var(--border)] rounded-xl py-1.5 pl-9 pr-3 text-[11px] font-bold text-[var(--on-surface)] focus:outline-none focus:border-[var(--primary)]"
                                />
                            </motion.div>
                        ) : (
                            <button
                                onClick={() => setShowSearch(true)}
                                className="p-2 rounded-xl hover:bg-[var(--surface-variant)] text-[var(--text-muted)] hover:text-[var(--primary)] transition-all"
                            >
                                <Search size={18} />
                            </button>
                        )}
                    </AnimatePresence>
                </div>
            </HeaderPortal>

            <HeaderPortal type="actions">
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => navigate('/create-item')}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--primary)] text-white font-bold text-[10px] uppercase tracking-wider shadow-sm hover:opacity-90 transition-all whitespace-nowrap cursor-pointer"
                    >
                        <Plus size={11} />
                        <span>New Item</span>
                    </button>
                    {activeTab === 'inventory' && (
                        <div className="relative group/select">
                            <Filter size={10} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                            <select
                                value={selectedGroup}
                                onChange={(e) => setSelectedGroup(e.target.value)}
                                className="bg-[var(--surface-variant)] border border-[var(--border)] rounded-lg py-1 pl-6 pr-4 text-[9px] font-black uppercase tracking-widest text-[var(--on-surface)] appearance-none focus:outline-none focus:border-[var(--primary)] transition-all cursor-pointer md:min-w-[120px]"
                            >
                                <option value="all">Groups</option>
                                {groups.map(g => <option key={g} value={g}>{g}</option>)}
                            </select>
                        </div>
                    )}
                    {activeTab === 'inventory' && (
                        <>
                            {canExportReport && (
                                <>
                                    <button
                                        onClick={handleDownloadPDF}
                                        className="p-1.5 rounded-lg bg-[var(--surface-variant)] text-[var(--text-muted)] hover:text-blue-500 hover:bg-blue-500/10 transition-all border border-[var(--border)]"
                                        title="Download PDF"
                                    >
                                        <Download size={12} />
                                    </button>
                                    <button
                                        onClick={handleExportCSV}
                                        className="p-1.5 rounded-lg bg-[var(--surface-variant)] text-[var(--text-muted)] hover:text-emerald-500 hover:bg-emerald-500/10 transition-all border border-[var(--border)]"
                                        title="Export CSV"
                                    >
                                        <FileSpreadsheet size={12} />
                                    </button>
                                </>
                            )}
                            {canShareReport && (
                                <button
                                    onClick={handleSharePDF}
                                    className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--primary)] text-white font-bold text-[9px] uppercase tracking-wider shadow-sm hover:shadow-md transition-all"
                                >
                                    <Share2 size={10} />
                                    <span className="hidden sm:inline">Share Stock</span>
                                    <span className="sm:hidden">Share</span>
                                </button>
                            )}
                        </>
                    )}
                    <div className="flex items-center gap-0.5 bg-[var(--surface-variant)] p-0.5 rounded-lg border border-[var(--border)]">
                        <button
                            onClick={() => setViewMode('grid')}
                            className={`p-1 rounded-md transition-all ${viewMode === 'grid' ? 'bg-[var(--primary)] text-white shadow-md' : 'text-[var(--on-surface-variant)] hover:bg-[var(--surface-active)]'}`}
                        >
                            <Grid size={10} />
                        </button>
                        <button
                            onClick={() => setViewMode('list')}
                            className={`p-1 rounded-md transition-all ${viewMode === 'list' ? 'bg-[var(--primary)] text-white shadow-md' : 'text-[var(--on-surface-variant)] hover:bg-[var(--surface-active)]'}`}
                        >
                            <ListIcon size={10} />
                        </button>
                    </div>
                </div>
            </HeaderPortal>

            <div className="stock-app-metrics grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 md:gap-6">
                <MetricCard
                    title="Net SKU Count"
                    value={stats.totalItems.toString()}
                    icon={<Package size={22} />}
                    color="primary"
                />
                <MetricCard
                    title="Valuation"
                    value={formatCurrency(stats.totalValue)}
                    icon={<TrendingUp size={22} />}
                    color="success"
                />
                <MetricCard
                    title="Critical Stock"
                    value={stats.lowStock.toString()}
                    icon={<AlertTriangle size={22} />}
                    color="error"
                />
            </div>

            <div className="stock-page-tabs flex items-center gap-1 p-1 bg-[var(--surface-container)] rounded-xl w-full sm:w-fit border border-[var(--border)]">
                <button
                    onClick={() => setActiveTab('inventory')}
                    className={`flex-1 sm:flex-none px-3 sm:px-6 py-2 rounded-lg text-[10px] sm:text-xs font-black uppercase transition-all ${activeTab === 'inventory' ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm border border-[var(--border)]' : 'text-[var(--text-muted)] hover:text-[var(--on-surface)]'}`}
                >
                    Live Inventory
                </button>
                <button
                    onClick={() => setActiveTab('analysis')}
                    className={`flex-1 sm:flex-none px-3 sm:px-6 py-2 rounded-lg text-[10px] sm:text-xs font-black uppercase transition-all ${activeTab === 'analysis' ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm border border-[var(--border)]' : 'text-[var(--text-muted)] hover:text-[var(--on-surface)]'}`}
                >
                    Stock Analysis
                </button>
            </div>

            {activeTab === 'inventory' ? (
                <>
                    <AnimatePresence mode="wait">
                        {loading ? (
                            <SkeletonTable rows={8} cols={4} />
                        ) : filteredStock.length === 0 ? (
                            <motion.div
                                key="empty"
                                initial={{ opacity: 0, scale: 0.95 }}
                                animate={{ opacity: 1, scale: 1 }}
                            >
                                <EmptyState
                                    icon={<Package size={48} className="text-[var(--text-muted)]" />}
                                    title="Sector Clear"
                                    description="No items match your current filtration parameters."
                                />
                            </motion.div>
                        ) : viewMode === 'grid' ? (
                            <motion.div key="grid" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="stock-joined-list">
                                {filteredStock.map((item: any) => {
                                    const isLowStock = (item.current_stock || 0) < 10;
                                    return <button type="button" key={item.id} onClick={() => openStockItem(item)} className="stock-joined-row">
                                        <span className="stock-item-name"><strong>{item.name}</strong><small>{item.is_pending_create ? (item.pending_status === 'failed' ? 'Sync Failed' : 'Pending Sync') : (item.stock_group || 'General Node')}</small></span>
                                        <span className="stock-item-numbers"><strong className={isLowStock ? 'stock-low' : ''}>{formatQuantity(item.current_stock, item.unit)}</strong><small>Liquidity {formatCurrency(item.closing_value)}</small></span>
                                        <span className="stock-item-status">{isLowStock ? 'CRITICAL' : ''}</span>
                                    </button>;
                                })}
                            </motion.div>
                        ) : (
                            <Card className="overflow-hidden border-[var(--border)] bg-transparent p-0">
                                <div className="max-h-[650px] overflow-y-auto divide-y divide-[var(--border)]">
                                    {filteredStock.map((item: any, index: number) => {
                                        const isLowStock = (item.current_stock || 0) < 10;
                                        return (
                                            <div key={item.id || index}>
                                                <ListItem
                                                    onClick={() => openStockItem(item)} className="px-4 md:px-6 py-4 hover:bg-[var(--surface-variant)] transition-all"
                                                    title={<span className="font-black text-sm uppercase tracking-tight text-[var(--on-surface)]">{item.name}</span>}
                                                    subtitle={<span className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-[2px]">{item.is_pending_create ? (item.pending_status === 'failed' ? 'Sync Failed' : 'Pending Sync') : (item.stock_group || 'General')}</span>}
                                                    leading={
                                                        <div className={`p-3 rounded-xl ${isLowStock ? 'bg-red-500/10 text-red-500' : 'bg-blue-500/10 text-blue-500'} border border-white/5`}>
                                                            <Package size={20} />
                                                        </div>
                                                    }
                                                    trailing={
                                                        <div className="flex items-center gap-4 md:gap-12 text-right">
                                                            <div>
                                                                <p className={`text-sm font-black ${isLowStock ? 'text-red-500' : 'text-[var(--on-surface)]'}`}>
                                                                    {formatQuantity(item.current_stock, item.unit)}
                                                                </p>
                                                                <p className="text-[8px] uppercase font-black tracking-widest text-[var(--text-muted)] mt-1">Status</p>
                                                            </div>
                                                            <div className="min-w-[120px]">
                                                                <p className="text-sm font-black text-emerald-500">{formatCurrency(item.closing_value)}</p>
                                                                <p className="text-[8px] uppercase font-black tracking-widest text-[var(--text-muted)] mt-1">Valuation</p>
                                                            </div>
                                                            <div className="w-20 flex justify-end">
                                                                {isLowStock ? (
                                                                    <Badge variant="error" className="text-[8px] font-black uppercase tracking-widest">LOW</Badge>
                                                                ) : (
                                                                    <Badge variant="success" className="text-[8px] font-black uppercase tracking-widest">OPTIMAL</Badge>
                                                                )}
                                                            </div>
                                                        </div>
                                                    }
                                                />
                                            </div>
                                        );
                                    })}
                                </div>
                            </Card>
                        )}
                    </AnimatePresence>
                </>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 stagger-children">
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-lg)] overflow-hidden">
                        <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-black text-[var(--on-surface)] uppercase">Dead Stock Analysis</h3>
                                <p className="text-[10px] font-bold text-red-500 uppercase">Items not sold in 90+ days</p>
                            </div>
                            <div className="p-2 bg-red-500/10 text-red-500 rounded-lg">
                                <AlertTriangle size={18} />
                            </div>
                        </div>
                        <div className="divide-y divide-[var(--border)] max-h-[500px] overflow-y-auto">
                            {analysisLoading ? (
                                <div className="p-12 flex justify-center"><Spinner /></div>
                            ) : deadStock.length === 0 ? (
                                <div className="p-12 text-center text-xs text-[var(--text-muted)]">No dead stock found. Great job!</div>
                            ) : deadStock.map((item) => (
                                <div key={item.id} onClick={() => openStockItem(item)} className="p-4 flex items-center justify-between hover:bg-[var(--surface-active)] transition-colors cursor-pointer">
                                    <div className="flex flex-col">
                                        <span className="text-sm font-black text-[var(--on-surface)]">{item.name}</span>
                                        <span className="text-[10px] text-[var(--text-muted)] uppercase">
                                            Last Sale: {item.lastSale ? format(new Date(item.lastSale), 'dd MMM yyyy') : 'NEVER SOLD'}
                                        </span>
                                    </div>
                                    <div className="text-right">
                                        <div className="text-xs font-black text-[var(--on-surface)]">{formatQuantity(item.current_stock, item.unit)}</div>
                                        <div className="text-[10px] text-red-500 font-bold uppercase">Locked Value: {formatCurrency(item.closing_value)}</div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-lg)] overflow-hidden">
                        <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-black text-[var(--on-surface)] uppercase">Item Profitability</h3>
                                <p className="text-[10px] font-bold text-emerald-500 uppercase tracking-wide">Realized margin per SKU</p>
                            </div>
                            <div className="p-2 bg-emerald-500/10 text-emerald-500 rounded-lg">
                                <TrendingUp size={18} />
                            </div>
                        </div>
                        <div className="divide-y divide-[var(--border)] max-h-[500px] overflow-y-auto">
                            {analysisLoading ? (
                                <div className="p-12 flex justify-center"><Spinner /></div>
                            ) : profitability.length === 0 ? (
                                <div className="p-12 text-center text-xs text-[var(--text-muted)] font-bold">No sales data available for analysis.</div>
                            ) : profitability.map((item) => (
                                <div key={item.name} onClick={() => openStockItem(item)} className="p-4 flex items-center justify-between hover:bg-[var(--surface-active)] transition-colors cursor-pointer">
                                    <div className="flex flex-col">
                                        <span className="text-sm font-black text-[var(--on-surface)]">{item.name}</span>
                                        <div className="flex items-center gap-2 mt-0.5">
                                            <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Rev: {formatCurrency(item.sales)}</span>
                                            <span className="w-1 h-1 rounded-full bg-[var(--border)]"></span>
                                            <span className="text-[10px] font-bold text-emerald-500 uppercase">Prof: {formatCurrency(item.sales - item.purchases)}</span>
                                        </div>
                                    </div>
                                    <div className="flex flex-col items-end">
                                        <div className={`text-xs font-black ${item.margin >= 20 ? 'text-emerald-500' : item.margin >= 10 ? 'text-blue-500' : 'text-amber-500'}`}>
                                            {item.margin.toFixed(1)}%
                                        </div>
                                        <span className="text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-tighter">Margin</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
