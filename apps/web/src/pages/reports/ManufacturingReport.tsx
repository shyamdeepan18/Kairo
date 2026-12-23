import { useEffect, useState, useMemo } from 'react';
import { Table, Tag, Tabs, Spin, Alert } from 'antd';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import {
  Factory, CheckCircle2, Clock, ArrowUpRight, Cog, ListTree, Layers, RefreshCw,
} from 'lucide-react';
import { manufacturingApi, type ProductionOrder, type FormulaHeader, type WorkCenter } from '../../api/manufacturing';
import { usePlantStore } from '../../store/plant';
import { AmountDisplay } from '../../components/shared/AmountDisplay';

const STATUS_COLORS: Record<string, string> = {
  draft: 'default',
  submitted: 'blue',
  approved: 'cyan',
  in_progress: 'orange',
  completed: 'green',
  closed: 'emerald',
  rejected: 'red',
  cancelled: 'default',
};

export function ManufacturingReportPage() {
  const { company } = usePlantStore();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [formulas, setFormulas] = useState<FormulaHeader[]>([]);
  const [workCenters, setWorkCenters] = useState<WorkCenter[]>([]);
  const [jobWorkOrders, setJobWorkOrders] = useState<any[]>([]);

  const loadData = async () => {
    if (!company?.id) return;
    setLoading(true);
    setError(null);
    try {
      const [ordRes, formRes, wcRes, jwoRes] = await Promise.all([
        manufacturingApi.orders.list(company.id, { pageSize: 200 }),
        manufacturingApi.formulas.list(company.id, { pageSize: 200 }),
        manufacturingApi.workCenters.list(company.id),
        manufacturingApi.subcontracting.listOrders(),
      ]);
      setOrders(Array.isArray(ordRes) ? ordRes : ordRes?.data ?? []);
      setFormulas(Array.isArray(formRes) ? formRes : formRes?.data ?? []);
      setWorkCenters(Array.isArray(wcRes) ? wcRes : wcRes?.data ?? []);
      setJobWorkOrders(Array.isArray(jwoRes) ? jwoRes : (jwoRes as any)?.data ?? []);
    } catch (e: any) {
      setError(e?.response?.data?.error ?? 'Failed to load manufacturing report data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [company?.id]);

  const stats = useMemo(() => {
    const completedOrders = orders.filter((o) => o.status === 'closed' || o.status === 'completed').length;
    const activeOrders = orders.filter((o) => o.status === 'approved' || o.status === 'in_progress' || o.status === 'submitted').length;
    const totalMaterial = orders.reduce((s, o) => s + Number(o.totalMaterialCostPaise || 0), 0);
    const totalLabour = orders.reduce((s, o) => s + Number(o.totalLabourCostPaise || 0), 0);
    const totalMachine = orders.reduce((s, o) => s + Number(o.totalMachineCostPaise || 0), 0);
    const totalOverhead = orders.reduce((s, o) => s + Number(o.totalOverheadCostPaise || 0), 0);
    const totalCost = orders.reduce((s, o) => s + Number(o.totalCostPaise || 0), 0);

    const statusCounts: Record<string, number> = {};
    orders.forEach((o) => { statusCounts[o.status] = (statusCounts[o.status] || 0) + 1; });
    const chartData = Object.entries(statusCounts).map(([status, count]) => ({
      status: status.replace(/_/g, ' ').toUpperCase(),
      count,
    }));

    return {
      completedOrders,
      activeOrders,
      totalMaterial,
      totalLabour,
      totalMachine,
      totalOverhead,
      totalCost,
      chartData,
    };
  }, [orders]);

  return (
    <div className="flex flex-col gap-6 p-1">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Manufacturing & Subcontracting Report
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Live production order status, cost roll-up telemetry, BOMs, work centres, and job work orders
          </p>
        </div>
        <button
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && <Alert type="error" showIcon message={error} className="rounded-lg" />}

      {loading ? (
        <div className="flex justify-center py-20"><Spin size="large" /></div>
      ) : (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Production Orders</span>
                <div className="p-2 bg-indigo-50 dark:bg-indigo-950/60 rounded-xl text-indigo-600 dark:text-indigo-400">
                  <Factory className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{orders.length}</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {formulas.length} BOM / Formulas defined
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Completed / Closed</span>
                <div className="p-2 bg-emerald-50 dark:bg-emerald-950/60 rounded-xl text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-bold text-emerald-600 dark:text-emerald-400">{stats.completedOrders}</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Fully executed production runs
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Active / Open</span>
                <div className="p-2 bg-amber-50 dark:bg-amber-950/60 rounded-xl text-amber-600 dark:text-amber-400">
                  <Clock className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-bold text-amber-600 dark:text-amber-400">{stats.activeOrders}</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Submitted, approved, or in progress
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="text-xs font-semibold uppercase tracking-wider">Job Work Orders</span>
                <div className="p-2 bg-sky-50 dark:bg-sky-950/60 rounded-xl text-sky-600 dark:text-sky-400">
                  <ArrowUpRight className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-bold text-sky-600 dark:text-sky-400">{jobWorkOrders.length}</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {workCenters.length} work centres configured
              </div>
            </div>
          </div>

          {/* Cost Roll-Up & Chart Row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold text-sm">
                <Layers className="w-4 h-4 text-indigo-500" />
                Cumulative Cost Roll-Up
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Raw Material</span>
                  <span className="font-semibold text-slate-900 dark:text-white"><AmountDisplay paise={stats.totalMaterial} /></span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Direct Labour</span>
                  <span className="font-semibold text-slate-900 dark:text-white"><AmountDisplay paise={stats.totalLabour} /></span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Machine Runtime</span>
                  <span className="font-semibold text-slate-900 dark:text-white"><AmountDisplay paise={stats.totalMachine} /></span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Overhead Absorbed</span>
                  <span className="font-semibold text-slate-900 dark:text-white"><AmountDisplay paise={stats.totalOverhead} /></span>
                </div>
                <div className="flex justify-between pt-2 text-sm">
                  <span className="font-semibold text-slate-900 dark:text-white">Total Rolled-Up Cost</span>
                  <span className="font-bold text-indigo-600 dark:text-indigo-400"><AmountDisplay paise={stats.totalCost} /></span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
              <div className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
                Production Orders by Status
              </div>
              {stats.chartData.length === 0 ? (
                <div className="h-52 flex items-center justify-center text-xs text-slate-400 dark:text-slate-500">
                  No production orders recorded yet.
                </div>
              ) : (
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                      <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" name="Orders" fill="#6366f1" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Detail Tabs */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <Tabs
              defaultActiveKey="orders"
              items={[
                {
                  key: 'orders',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Factory className="w-3.5 h-3.5" /> Production Orders ({orders.length})
                    </span>
                  ),
                  children: (
                    <Table
                      size="small"
                      rowKey="id"
                      dataSource={orders}
                      pagination={{ pageSize: 10 }}
                      scroll={{ x: 'max-content' }}
                      columns={[
                        { title: 'Document #', dataIndex: 'documentNumber', key: 'documentNumber' },
                        { title: 'Planned Qty', dataIndex: 'plannedQty', key: 'plannedQty', align: 'right' },
                        { title: 'Actual Qty', dataIndex: 'actualQty', key: 'actualQty', align: 'right', render: (v) => v ?? '—' },
                        { title: 'Start Date', dataIndex: 'plannedStartDate', key: 'plannedStartDate' },
                        {
                          title: 'Total Cost',
                          dataIndex: 'totalCostPaise',
                          key: 'totalCostPaise',
                          align: 'right',
                          render: (v: number) => <AmountDisplay paise={Number(v || 0)} />,
                        },
                        {
                          title: 'Status',
                          dataIndex: 'status',
                          key: 'status',
                          render: (s: string) => <Tag color={STATUS_COLORS[s] ?? 'default'}>{s?.toUpperCase()}</Tag>,
                        },
                      ]}
                    />
                  ),
                },
                {
                  key: 'jwo',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowUpRight className="w-3.5 h-3.5" /> Job Work Orders ({jobWorkOrders.length})
                    </span>
                  ),
                  children: (
                    <Table
                      size="small"
                      rowKey="id"
                      dataSource={jobWorkOrders}
                      pagination={{ pageSize: 10 }}
                      scroll={{ x: 'max-content' }}
                      columns={[
                        { title: 'Document #', dataIndex: 'documentNumber', key: 'documentNumber', render: (v, r: any) => v || r.jwoNumber || r.id?.slice(0, 8) },
                        { title: 'Order Date', dataIndex: 'orderDate', key: 'orderDate', render: (v) => v ?? '—' },
                        {
                          title: 'Processing Charge',
                          dataIndex: 'serviceChargePaise',
                          key: 'serviceChargePaise',
                          align: 'right',
                          render: (v: number) => v != null ? <AmountDisplay paise={Number(v)} /> : '—',
                        },
                        {
                          title: 'Status',
                          dataIndex: 'status',
                          key: 'status',
                          render: (s: string) => <Tag color={STATUS_COLORS[s] ?? 'default'}>{(s || 'unknown').toUpperCase()}</Tag>,
                        },
                      ]}
                    />
                  ),
                },
                {
                  key: 'formulas',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <ListTree className="w-3.5 h-3.5" /> BOM / Formulas ({formulas.length})
                    </span>
                  ),
                  children: (
                    <Table
                      size="small"
                      rowKey="id"
                      dataSource={formulas}
                      pagination={{ pageSize: 10 }}
                      scroll={{ x: 'max-content' }}
                      columns={[
                        { title: 'Code', dataIndex: 'formulaCode', key: 'formulaCode' },
                        { title: 'Name', dataIndex: 'formulaName', key: 'formulaName' },
                        { title: 'Type', dataIndex: 'formulaType', key: 'formulaType' },
                        { title: 'Batch Size', key: 'batchSize', align: 'right', render: (_, r) => `${r.batchSizeQty} ${r.batchSizeUom}` },
                        {
                          title: 'Status',
                          dataIndex: 'status',
                          key: 'status',
                          render: (s: string) => <Tag color={STATUS_COLORS[s] ?? 'default'}>{s?.toUpperCase()}</Tag>,
                        },
                      ]}
                    />
                  ),
                },
                {
                  key: 'workCenters',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Cog className="w-3.5 h-3.5" /> Work Centres ({workCenters.length})
                    </span>
                  ),
                  children: (
                    <Table
                      size="small"
                      rowKey="id"
                      dataSource={workCenters}
                      pagination={{ pageSize: 10 }}
                      scroll={{ x: 'max-content' }}
                      columns={[
                        { title: 'Code', dataIndex: 'code', key: 'code' },
                        { title: 'Name', dataIndex: 'name', key: 'name' },
                        { title: 'Labour / hr', dataIndex: 'labourRatePaisePerHr', key: 'labour', align: 'right', render: (v: number) => <AmountDisplay paise={Number(v || 0)} /> },
                        { title: 'Machine / hr', dataIndex: 'machineRatePaisePerHr', key: 'machine', align: 'right', render: (v: number) => <AmountDisplay paise={Number(v || 0)} /> },
                        { title: 'Overhead / hr', dataIndex: 'overheadRatePaisePerHr', key: 'overhead', align: 'right', render: (v: number) => <AmountDisplay paise={Number(v || 0)} /> },
                        { title: 'Active', dataIndex: 'isActive', key: 'isActive', render: (v: boolean) => <Tag color={v ? 'green' : 'default'}>{v ? 'ACTIVE' : 'INACTIVE'}</Tag> },
                      ]}
                    />
                  ),
                },
              ]}
            />
          </div>
        </>
      )}
    </div>
  );
}

export default ManufacturingReportPage;
