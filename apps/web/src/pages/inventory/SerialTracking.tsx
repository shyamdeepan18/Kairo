import { useEffect, useState, useMemo, useCallback } from 'react';
import { Table, Tag, Select, Input, Alert, Spin } from 'antd';
import { Barcode, PackageCheck, Truck, RotateCcw, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { inventoryApi, invErr } from '../../api/inventory';
import { usePlantStore } from '../../store/plant';

interface SerialRow {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  serialNumber: string;
  currentStatus: string;
  currentWarehouseId: string | null;
  warehouseName: string | null;
  receiptDocumentType: string | null;
  receiptDocumentNumber: string | null;
  warrantyExpiry: string | null;
  createdAt: string;
}

const STATUS_COLORS: Record<string, string> = {
  in_stock: 'green',
  issued: 'blue',
  delivered: 'purple',
  returned: 'orange',
  scrapped: 'red',
};

export function SerialTrackingPage() {
  const { company } = usePlantStore();
  const [rows, setRows] = useState<SerialRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await inventoryApi.serials.list({ status: statusFilter });
      setRows(data ?? []);
    } catch (e: any) {
      setError(invErr(e));
    } finally {
      setLoading(false);
    }
  }, [company?.id, statusFilter]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      r.serialNumber.toLowerCase().includes(q) ||
      r.itemCode.toLowerCase().includes(q) ||
      r.itemName.toLowerCase().includes(q) ||
      (r.receiptDocumentNumber ?? '').toLowerCase().includes(q)
    );
  }, [rows, search]);

  const stats = useMemo(() => ({
    total: rows.length,
    inStock: rows.filter((r) => r.currentStatus === 'in_stock').length,
    delivered: rows.filter((r) => r.currentStatus === 'delivered' || r.currentStatus === 'issued').length,
    returned: rows.filter((r) => r.currentStatus === 'returned' || r.currentStatus === 'scrapped').length,
  }), [rows]);

  return (
    <div className="flex flex-col gap-6 p-1 text-slate-900 dark:text-slate-100">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2 text-slate-900 dark:text-white">
            <Barcode className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Serial Number Tracking
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Individual unit lifecycle traceability across warehouse receipts, dispatches, returns, and warranties
          </p>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && <Alert type="error" showIcon message={error} className="rounded-lg" />}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Serials</span>
            <Barcode className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-bold mt-2 text-slate-900 dark:text-white">{stats.total}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Tracked serialized units</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">In Stock</span>
            <PackageCheck className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold mt-2 text-emerald-600 dark:text-emerald-400">{stats.inStock}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Available in warehouse</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Issued / Delivered</span>
            <Truck className="w-4 h-4 text-purple-500" />
          </div>
          <div className="text-2xl font-bold mt-2 text-purple-600 dark:text-purple-400">{stats.delivered}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Dispatched or issued out</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Returned / Scrapped</span>
            <RotateCcw className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold mt-2 text-amber-600 dark:text-amber-400">{stats.returned}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Post-dispatch exceptions</div>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Input
            allowClear
            prefix={<Search className="w-3.5 h-3.5 text-slate-400" />}
            placeholder="Search serial #, item, or receipt doc..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-72"
          />
          <Select
            allowClear
            placeholder="Lifecycle Status"
            value={statusFilter}
            onChange={setStatusFilter}
            className="w-44"
            options={[
              { value: 'in_stock', label: 'In Stock' },
              { value: 'issued', label: 'Issued' },
              { value: 'delivered', label: 'Delivered' },
              { value: 'returned', label: 'Returned' },
              { value: 'scrapped', label: 'Scrapped' },
            ]}
          />
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><Spin size="large" /></div>
        ) : (
          <Table
            size="small"
            rowKey="id"
            dataSource={filtered}
            pagination={{ pageSize: 15 }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: 'No serial-tracked units found in the database yet.' }}
            columns={[
              {
                title: 'Serial #',
                dataIndex: 'serialNumber',
                key: 'serialNumber',
                render: (v: string) => <span className="font-mono font-semibold">{v}</span>,
              },
              {
                title: 'Item',
                key: 'item',
                render: (_, r) => (
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white">{r.itemName}</div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{r.itemCode}</div>
                  </div>
                ),
              },
              {
                title: 'Status',
                dataIndex: 'currentStatus',
                key: 'currentStatus',
                render: (s: string) => <Tag color={STATUS_COLORS[s] ?? 'default'}>{s.replace(/_/g, ' ').toUpperCase()}</Tag>,
              },
              {
                title: 'Warehouse',
                dataIndex: 'warehouseName',
                key: 'warehouseName',
                render: (v: string | null) => v || '—',
              },
              {
                title: 'Origin Document',
                key: 'origin',
                render: (_, r) => r.receiptDocumentNumber ? (
                  <span className="font-mono text-xs">{r.receiptDocumentNumber}</span>
                ) : '—',
              },
              {
                title: 'Warranty Expiry',
                dataIndex: 'warrantyExpiry',
                key: 'warrantyExpiry',
                render: (v: string | null) => v ? (
                  <span className="inline-flex items-center gap-1 font-mono text-xs">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /> {v}
                  </span>
                ) : '—',
              },
            ]}
          />
        )}
      </div>
    </div>
  );
}

export default SerialTrackingPage;
