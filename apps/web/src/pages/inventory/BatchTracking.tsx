import { useEffect, useState, useMemo, useCallback } from 'react';
import { Table, Tag, Select, Input, Alert, Spin } from 'antd';
import { Layers, AlertTriangle, CheckCircle2, Clock, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { inventoryApi, invErr } from '../../api/inventory';
import { usePlantStore } from '../../store/plant';

interface BatchRow {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  primaryUom: string;
  batchNumber: string;
  supplierBatchRef: string | null;
  manufactureDate: string | null;
  expiryDate: string | null;
  qcStatus: string;
  isActive: boolean;
  createdAt: string;
}

function getDaysToExpiry(expiryDate: string | null): number | null {
  if (!expiryDate) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const exp = new Date(expiryDate + 'T00:00:00').getTime();
  return Math.round((exp - today) / (1000 * 60 * 60 * 24));
}

const QC_COLORS: Record<string, string> = {
  approved: 'green',
  pending: 'blue',
  quarantine: 'orange',
  rejected: 'red',
};

export function BatchTrackingPage() {
  const { company } = usePlantStore();
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qcFilter, setQcFilter] = useState<string | undefined>();
  const [search, setSearch] = useState('');
  const [expiryFilter, setExpiryFilter] = useState<'all' | 'expired' | 'soon30' | 'soon90'>('all');

  const load = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await inventoryApi.batches.list({ qcStatus: qcFilter });
      setRows(data ?? []);
    } catch (e: any) {
      setError(invErr(e));
    } finally {
      setLoading(false);
    }
  }, [company?.id, qcFilter]);

  useEffect(() => { load(); }, [load]);

  const enriched = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .map((r) => ({ ...r, daysToExpiry: getDaysToExpiry(r.expiryDate) }))
      .filter((r) => {
        if (q && !(
          r.batchNumber.toLowerCase().includes(q) ||
          r.itemCode.toLowerCase().includes(q) ||
          r.itemName.toLowerCase().includes(q) ||
          (r.supplierBatchRef ?? '').toLowerCase().includes(q)
        )) return false;
        if (expiryFilter === 'expired') return r.daysToExpiry !== null && r.daysToExpiry < 0;
        if (expiryFilter === 'soon30') return r.daysToExpiry !== null && r.daysToExpiry >= 0 && r.daysToExpiry <= 30;
        if (expiryFilter === 'soon90') return r.daysToExpiry !== null && r.daysToExpiry >= 0 && r.daysToExpiry <= 90;
        return true;
      });
  }, [rows, search, expiryFilter]);

  const stats = useMemo(() => {
    let expired = 0;
    let soon30 = 0;
    let approved = 0;
    let quarantine = 0;
    for (const r of rows) {
      const d = getDaysToExpiry(r.expiryDate);
      if (d !== null && d < 0) expired++;
      else if (d !== null && d <= 30) soon30++;
      if (r.qcStatus === 'approved') approved++;
      if (r.qcStatus === 'quarantine' || r.qcStatus === 'pending') quarantine++;
    }
    return { total: rows.length, expired, soon30, approved, quarantine };
  }, [rows]);

  return (
    <div className="flex flex-col gap-6 p-1 text-slate-900 dark:text-slate-100">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2 text-slate-900 dark:text-white">
            <Layers className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            Batch & Expiry Tracking (FEFO)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Live database batch register ordered by earliest expiry date (FEFO) with QC status and shelf-life alerts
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
            <span className="text-xs font-semibold uppercase tracking-wider">Total Batches</span>
            <Layers className="w-4 h-4 text-teal-500" />
          </div>
          <div className="text-2xl font-bold mt-2 text-slate-900 dark:text-white">{stats.total}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{stats.approved} QC approved</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Expired</span>
            <ShieldAlert className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-bold mt-2 text-rose-600 dark:text-rose-400">{stats.expired}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Blocked from FEFO dispatch</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">Expiring ≤ 30 Days</span>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold mt-2 text-amber-600 dark:text-amber-400">{stats.soon30}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Prioritize dispatch or vendor return</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="text-xs font-semibold uppercase tracking-wider">QC Hold / Pending</span>
            <Clock className="w-4 h-4 text-sky-500" />
          </div>
          <div className="text-2xl font-bold mt-2 text-sky-600 dark:text-sky-400">{stats.quarantine}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Pending quality release</div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {([
              ['all', 'All Batches'],
              ['expired', 'Expired'],
              ['soon30', '≤ 30 Days'],
              ['soon90', '≤ 90 Days'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setExpiryFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  expiryFilter === key
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              allowClear
              prefix={<Search className="w-3.5 h-3.5 text-slate-400" />}
              placeholder="Search batch, item, ref..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-56"
            />
            <Select
              allowClear
              placeholder="QC Status"
              value={qcFilter}
              onChange={setQcFilter}
              className="w-36"
              options={[
                { value: 'approved', label: 'Approved' },
                { value: 'pending', label: 'Pending' },
                { value: 'quarantine', label: 'Quarantine' },
                { value: 'rejected', label: 'Rejected' },
              ]}
            />
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><Spin size="large" /></div>
        ) : (
          <Table
            size="small"
            rowKey="id"
            dataSource={enriched}
            pagination={{ pageSize: 15 }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: 'No batches found in the database for the selected filters.' }}
            columns={[
              {
                title: 'Batch #',
                dataIndex: 'batchNumber',
                key: 'batchNumber',
                render: (v: string) => <span className="font-mono font-semibold">{v}</span>,
              },
              {
                title: 'Item',
                key: 'item',
                render: (_, r) => (
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white">{r.itemName}</div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{r.itemCode} · {r.primaryUom}</div>
                  </div>
                ),
              },
              {
                title: 'Supplier Lot',
                dataIndex: 'supplierBatchRef',
                key: 'supplierBatchRef',
                render: (v: string | null) => v || '—',
              },
              {
                title: 'Mfg Date',
                dataIndex: 'manufactureDate',
                key: 'manufactureDate',
                render: (v: string | null) => v || '—',
              },
              {
                title: 'Expiry Date (FEFO)',
                key: 'expiryDate',
                render: (_, r) => {
                  if (!r.expiryDate) return <span className="text-slate-400 dark:text-slate-500">No Expiry</span>;
                  const d = r.daysToExpiry!;
                  return (
                    <div className="flex items-center gap-2">
                      <span className="font-mono">{r.expiryDate}</span>
                      {d < 0 ? (
                        <Tag color="red">EXPIRED ({Math.abs(d)}d ago)</Tag>
                      ) : d <= 30 ? (
                        <Tag color="orange">{d}d left</Tag>
                      ) : d <= 90 ? (
                        <Tag color="gold">{d}d left</Tag>
                      ) : (
                        <Tag color="green" className="inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> {d}d left</Tag>
                      )}
                    </div>
                  );
                },
              },
              {
                title: 'QC Status',
                dataIndex: 'qcStatus',
                key: 'qcStatus',
                render: (s: string) => <Tag color={QC_COLORS[s] ?? 'default'}>{s.toUpperCase()}</Tag>,
              },
              {
                title: 'State',
                dataIndex: 'isActive',
                key: 'isActive',
                render: (a: boolean) => <Tag color={a ? 'cyan' : 'default'}>{a ? 'ACTIVE' : 'INACTIVE'}</Tag>,
              },
            ]}
          />
        )}
      </div>
    </div>
  );
}

export default BatchTrackingPage;
