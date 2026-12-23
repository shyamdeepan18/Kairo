import { useEffect, useState, useCallback } from 'react';
import { Modal, Table, Tag, message } from 'antd';
import { Building2, Layers, TrendingDown, Plus, RefreshCw, Play, Trash2 } from 'lucide-react';
import { fixedAssetsApi } from '../../api/payroll';
import { api } from '../../api/client';
import { usePlantStore } from '../../store/plant';
import { AmountDisplay } from '../../components/shared/AmountDisplay';

type TabKey = 'assets' | 'categories' | 'depreciation';

const STATUS_TAG: Record<string, string> = {
  active: 'green',
  disposed: 'orange',
  written_off: 'red',
  posted: 'green',
  planned: 'blue',
};

export function FixedAssetsPage() {
  const { company } = usePlantStore();
  const [tab, setTab] = useState<TabKey>('assets');
  const [loading, setLoading] = useState(false);

  const [categories, setCategories] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);

  const [catOpen, setCatOpen] = useState(false);
  const [assetOpen, setAssetOpen] = useState(false);
  const [depnOpen, setDepnOpen] = useState(false);
  const [disposeTarget, setDisposeTarget] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  const [catForm, setCatForm] = useState({
    name: '', depreciationMethod: 'slm', annualRatePercent: '15', usefulLifeMonths: '60',
    assetCoaAccountId: '', accumDepnCoaAccountId: '', depnExpenseCoaAccountId: '',
  });
  const [assetForm, setAssetForm] = useState({
    assetCode: '', name: '', categoryId: '', purchaseDate: new Date().toISOString().slice(0, 10),
    originalCostRupees: '', salvageValueRupees: '0', location: '', serialNumber: '', postCapitalization: true,
  });
  const [depnForm, setDepnForm] = useState({
    periodStart: new Date().toISOString().slice(0, 8) + '01',
    periodEnd: new Date().toISOString().slice(0, 10),
  });
  const [disposeForm, setDisposeForm] = useState({
    disposalDate: new Date().toISOString().slice(0, 10), disposalAmountRupees: '0', disposalReason: '', writeOff: false,
  });

  const loadAll = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const [c, a, s, coa] = await Promise.all([
        fixedAssetsApi.categories.list(),
        fixedAssetsApi.assets.list(),
        fixedAssetsApi.depreciation.schedules(),
        api.get('/settings/coa').then((r) => r.data).catch(() => []),
      ]);
      setCategories(c);
      setAssets(a);
      setSchedules(s);
      setAccounts(Array.isArray(coa) ? coa : (coa as any)?.accounts ?? (coa as any)?.data ?? []);
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Failed to load fixed assets');
    } finally {
      setLoading(false);
    }
  }, [company?.id]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const activeAssets = assets.filter((a) => a.status === 'active');
  const totalCost = activeAssets.reduce((s, a) => s + Number(a.originalCostPaise || 0), 0);
  const totalAccum = activeAssets.reduce((s, a) => s + Number(a.accumulatedDepreciationPaise || 0), 0);
  const totalBook = activeAssets.reduce((s, a) => s + Number(a.currentBookValuePaise || 0), 0);

  const handleCreateCategory = async () => {
    setSaving(true);
    try {
      await fixedAssetsApi.categories.create({
        name: catForm.name,
        depreciationMethod: catForm.depreciationMethod,
        annualRatePercent: Number(catForm.annualRatePercent),
        usefulLifeMonths: catForm.usefulLifeMonths ? Number(catForm.usefulLifeMonths) : null,
        assetCoaAccountId: catForm.assetCoaAccountId,
        accumDepnCoaAccountId: catForm.accumDepnCoaAccountId,
        depnExpenseCoaAccountId: catForm.depnExpenseCoaAccountId,
      });
      message.success('Asset category created');
      setCatOpen(false);
      loadAll();
    } catch (e: any) { message.error(e?.response?.data?.message ?? e?.response?.data?.error ?? 'Failed'); }
    finally { setSaving(false); }
  };

  const handleCreateAsset = async () => {
    setSaving(true);
    try {
      await fixedAssetsApi.assets.create({
        assetCode: assetForm.assetCode,
        name: assetForm.name,
        categoryId: assetForm.categoryId,
        purchaseDate: assetForm.purchaseDate,
        originalCostPaise: Math.round(Number(assetForm.originalCostRupees || 0) * 100),
        salvageValuePaise: Math.round(Number(assetForm.salvageValueRupees || 0) * 100),
        location: assetForm.location || null,
        serialNumber: assetForm.serialNumber || null,
        postCapitalization: assetForm.postCapitalization,
      });
      message.success('Fixed asset registered');
      setAssetOpen(false);
      loadAll();
    } catch (e: any) { message.error(e?.response?.data?.message ?? e?.response?.data?.error ?? 'Failed'); }
    finally { setSaving(false); }
  };

  const handleRunDepreciation = async () => {
    setSaving(true);
    try {
      const res = await fixedAssetsApi.depreciation.run(depnForm);
      message.success(`Posted depreciation for ${res.count} asset(s)`);
      setDepnOpen(false);
      loadAll();
    } catch (e: any) { message.error(e?.response?.data?.error ?? 'Depreciation run failed'); }
    finally { setSaving(false); }
  };

  const handleDispose = async () => {
    if (!disposeTarget) return;
    setSaving(true);
    try {
      await fixedAssetsApi.assets.dispose(disposeTarget.id, {
        disposalDate: disposeForm.disposalDate,
        disposalAmountPaise: disposeForm.writeOff ? 0 : Math.round(Number(disposeForm.disposalAmountRupees || 0) * 100),
        disposalReason: disposeForm.disposalReason || null,
        writeOff: disposeForm.writeOff,
      });
      message.success('Asset disposed & balanced GL voucher posted');
      setDisposeTarget(null);
      loadAll();
    } catch (e: any) { message.error(e?.response?.data?.error ?? 'Disposal failed'); }
    finally { setSaving(false); }
  };

  return (
    <div className="flex flex-col gap-6 p-1 text-slate-900 dark:text-slate-100">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2 text-slate-900 dark:text-white">
            <Building2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            Fixed Assets & Depreciation
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Capitalization, SLM / WDV depreciation runs, and disposal gain/loss postings straight to the General Ledger
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setDepnOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white">
            <Play className="w-3.5 h-3.5" /> Run Depreciation
          </button>
          <button onClick={loadAll} className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Active Assets</div>
          <div className="text-2xl font-bold mt-2 text-slate-900 dark:text-white">{activeAssets.length}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{categories.length} categories</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Original Cost</div>
          <div className="text-2xl font-bold mt-2 text-indigo-600 dark:text-indigo-400"><AmountDisplay paise={totalCost} /></div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Gross block (active)</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Accum. Depreciation</div>
          <div className="text-2xl font-bold mt-2 text-amber-600 dark:text-amber-400"><AmountDisplay paise={totalAccum} /></div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Contra-asset balance</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Net Book Value</div>
          <div className="text-2xl font-bold mt-2 text-emerald-600 dark:text-emerald-400"><AmountDisplay paise={totalBook} /></div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Cost minus accum. depn</div>
        </div>
      </div>

      {/* Tabs + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl">
          {([
            ['assets', 'Asset Register', Building2],
            ['categories', 'Categories', Layers],
            ['depreciation', 'Depreciation Log', TrendingDown],
          ] as const).map(([k, label, Icon]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                tab === k
                  ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
        {tab === 'assets' && <button onClick={() => setAssetOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"><Plus className="w-4 h-4" /> Register Asset</button>}
        {tab === 'categories' && <button onClick={() => setCatOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"><Plus className="w-4 h-4" /> New Category</button>}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
        {tab === 'assets' && (
          <Table size="small" rowKey="id" dataSource={assets} loading={loading} scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Code', dataIndex: 'assetCode', render: (v) => <span className="font-mono font-semibold">{v}</span> },
              { title: 'Name', dataIndex: 'name' },
              { title: 'Category', dataIndex: 'categoryName' },
              { title: 'Method', render: (_, r) => `${r.depreciationMethod.toUpperCase()} (${r.annualRatePercent}%)` },
              { title: 'Original Cost', dataIndex: 'originalCostPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
              { title: 'Accum. Depn', dataIndex: 'accumulatedDepreciationPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
              { title: 'Book Value', dataIndex: 'currentBookValuePaise', align: 'right', render: (v) => <span className="font-bold"><AmountDisplay paise={Number(v || 0)} /></span> },
              { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s.replace(/_/g, ' ').toUpperCase()}</Tag> },
              {
                title: 'Action',
                render: (_, r) => r.status === 'active' ? (
                  <button onClick={() => setDisposeTarget(r)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40">
                    <Trash2 className="w-3 h-3" /> Dispose
                  </button>
                ) : '—',
              },
            ]}
          />
        )}

        {tab === 'categories' && (
          <Table size="small" rowKey="id" dataSource={categories} loading={loading}
            columns={[
              { title: 'Name', dataIndex: 'name', render: (v) => <span className="font-semibold">{v}</span> },
              { title: 'Method', dataIndex: 'depreciationMethod', render: (v: string) => <Tag>{v.toUpperCase()}</Tag> },
              { title: 'Annual Rate %', dataIndex: 'annualRatePercent', align: 'right' },
              { title: 'Useful Life (mo)', dataIndex: 'usefulLifeMonths', align: 'right', render: (v) => v ?? '—' },
            ]}
          />
        )}

        {tab === 'depreciation' && (
          <Table size="small" rowKey="id" dataSource={schedules} loading={loading} scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Asset', render: (_, r) => `${r.assetName} (${r.assetCode})` },
              { title: 'Period', render: (_, r) => `${r.periodStart} → ${r.periodEnd}` },
              { title: 'FY', dataIndex: 'fiscalYear' },
              { title: 'Amount', dataIndex: 'depreciationAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
              { title: 'Book Value After', dataIndex: 'bookValueAfterPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
              { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s.toUpperCase()}</Tag> },
            ]}
          />
        )}
      </div>

      {/* Category Modal */}
      <Modal title="Create Asset Category" open={catOpen} onCancel={() => setCatOpen(false)} onOk={handleCreateCategory} confirmLoading={saving}>
        <div className="flex flex-col gap-3 mt-3 text-xs">
          <input placeholder="Category Name (e.g. Plant & Machinery)" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <div className="grid grid-cols-3 gap-2">
            <select value={catForm.depreciationMethod} onChange={(e) => setCatForm({ ...catForm, depreciationMethod: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
              <option value="slm">SLM</option>
              <option value="wdv">WDV</option>
            </select>
            <input type="number" step="0.01" placeholder="Rate %" value={catForm.annualRatePercent} onChange={(e) => setCatForm({ ...catForm, annualRatePercent: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            <input type="number" placeholder="Life (months)" value={catForm.usefulLifeMonths} onChange={(e) => setCatForm({ ...catForm, usefulLifeMonths: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
          {([
            ['assetCoaAccountId', 'Asset Account (e.g. 1130)'],
            ['accumDepnCoaAccountId', 'Accumulated Depreciation (e.g. 1190)'],
            ['depnExpenseCoaAccountId', 'Depreciation Expense (e.g. 4800)'],
          ] as const).map(([field, label]) => (
            <select key={field} value={(catForm as any)[field]} onChange={(e) => setCatForm({ ...catForm, [field]: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
              <option value="">— {label} —</option>
              {accounts.filter((a) => !a.isGroup).map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
          ))}
        </div>
      </Modal>

      {/* Asset Modal */}
      <Modal title="Register Fixed Asset" open={assetOpen} onCancel={() => setAssetOpen(false)} onOk={handleCreateAsset} confirmLoading={saving}>
        <div className="flex flex-col gap-3 mt-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Asset Code (e.g. FA-0001)" value={assetForm.assetCode} onChange={(e) => setAssetForm({ ...assetForm, assetCode: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            <input type="date" value={assetForm.purchaseDate} onChange={(e) => setAssetForm({ ...assetForm, purchaseDate: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
          <input placeholder="Asset Name" value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <select value={assetForm.categoryId} onChange={(e) => setAssetForm({ ...assetForm, categoryId: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
            <option value="">— Select Category —</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.depreciationMethod.toUpperCase()} {c.annualRatePercent}%)</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" step="0.01" placeholder="Original Cost (INR)" value={assetForm.originalCostRupees} onChange={(e) => setAssetForm({ ...assetForm, originalCostRupees: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            <input type="number" step="0.01" placeholder="Salvage Value (INR)" value={assetForm.salvageValueRupees} onChange={(e) => setAssetForm({ ...assetForm, salvageValueRupees: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={assetForm.postCapitalization} onChange={(e) => setAssetForm({ ...assetForm, postCapitalization: e.target.checked })} />
            <span>Post capitalization journal entry (DR Asset / CR Bank)</span>
          </label>
        </div>
      </Modal>

      {/* Depreciation Modal */}
      <Modal title="Run Period Depreciation" open={depnOpen} onCancel={() => setDepnOpen(false)} onOk={handleRunDepreciation} confirmLoading={saving} okText="Post Depreciation GL">
        <div className="grid grid-cols-2 gap-3 mt-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Period Start</span>
            <input type="date" value={depnForm.periodStart} onChange={(e) => setDepnForm({ ...depnForm, periodStart: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Period End</span>
            <input type="date" value={depnForm.periodEnd} onChange={(e) => setDepnForm({ ...depnForm, periodEnd: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
        </div>
      </Modal>

      {/* Disposal Modal */}
      <Modal title={`Dispose Asset — ${disposeTarget?.assetCode ?? ''}`} open={!!disposeTarget} onCancel={() => setDisposeTarget(null)} onOk={handleDispose} confirmLoading={saving} okText="Confirm Disposal">
        <div className="flex flex-col gap-3 mt-3 text-xs">
          <input type="date" value={disposeForm.disposalDate} onChange={(e) => setDisposeForm({ ...disposeForm, disposalDate: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={disposeForm.writeOff} onChange={(e) => setDisposeForm({ ...disposeForm, writeOff: e.target.checked })} />
            <span>Write off (₹0 proceeds)</span>
          </label>
          {!disposeForm.writeOff && (
            <input type="number" step="0.01" placeholder="Sale Proceeds (INR)" value={disposeForm.disposalAmountRupees} onChange={(e) => setDisposeForm({ ...disposeForm, disposalAmountRupees: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          )}
          <input placeholder="Reason / Buyer Details" value={disposeForm.disposalReason} onChange={(e) => setDisposeForm({ ...disposeForm, disposalReason: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
      </Modal>
    </div>
  );
}

export default FixedAssetsPage;
