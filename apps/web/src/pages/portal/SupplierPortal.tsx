import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal, Table, Tag, message, Spin } from 'antd';
import {
  Building2, LogOut, Sun, Moon, FileSignature, Truck, Receipt, CreditCard, BookOpen, Plus, Printer, RefreshCw,
} from 'lucide-react';
import { portalClient } from '../../api/portal';
import { usePortalAuthStore } from '../../store/portalAuth';
import { useThemeStore } from '../../store/theme';
import { AmountDisplay } from '../../components/shared/AmountDisplay';

type TabKey = 'pos' | 'asns' | 'invoices' | 'payments' | 'statement';

const STATUS_TAG: Record<string, string> = {
  approved: 'green',
  closed: 'default',
  submitted: 'blue',
  acknowledged: 'cyan',
  received: 'green',
  pending_review: 'orange',
  accepted: 'green',
  rejected: 'red',
  paid: 'green',
  partial: 'orange',
  unpaid: 'red',
};

export function SupplierPortalPage() {
  const navigate = useNavigate();
  const { accessToken, user, company, party, setSession, clearSession } = usePortalAuthStore();
  const { isDark, toggle: toggleTheme } = useThemeStore();

  const [booting, setBooting] = useState(!accessToken);
  const [tab, setTab] = useState<TabKey>('pos');
  const [loading, setLoading] = useState(false);

  const [dashboard, setDashboard] = useState<any>({});
  const [pos, setPos] = useState<any[]>([]);
  const [asns, setAsns] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [statement, setStatement] = useState<{ rows: any[]; totalDebitPaise: number; totalCreditPaise: number; closingBalancePaise: number }>({
    rows: [], totalDebitPaise: 0, totalCreditPaise: 0, closingBalancePaise: 0,
  });

  // ASN modal state
  const [asnModal, setAsnModal] = useState(false);
  const [selectedPo, setSelectedPo] = useState<any>(null);
  const [asnForm, setAsnForm] = useState({
    dispatchDate: new Date().toISOString().slice(0, 10),
    expectedArrivalDate: '',
    transporterName: '',
    vehicleNo: '',
    lrNumber: '',
    invoiceRefNo: '',
    remarks: '',
  });
  const [asnQty, setAsnQty] = useState<Record<string, { qty: number; batchNumber: string; expiryDate: string }>>({});
  const [submitting, setSubmitting] = useState(false);

  // Invoice submission modal state
  const [invModal, setInvModal] = useState(false);
  const [invForm, setInvForm] = useState({
    poId: '',
    supplierInvoiceNumber: '',
    supplierInvoiceDate: new Date().toISOString().slice(0, 10),
    invoiceAmountRupees: '',
    supplierIrn: '',
    attachmentUrl: '',
    notes: '',
  });

  // Bootstrap session from httpOnly portal refresh cookie if page refreshed
  useEffect(() => {
    if (accessToken && user?.partyType === 'supplier') { setBooting(false); return; }
    portalClient.auth.refresh()
      .then((data) => {
        if (data.user?.partyType !== 'supplier') {
          navigate('/portal/customer', { replace: true });
          return;
        }
        setSession(data);
        setBooting(false);
      })
      .catch(() => {
        clearSession();
        navigate('/portal/login', { replace: true });
      });
  }, []);

  const loadAll = useCallback(async () => {
    if (booting) return;
    setLoading(true);
    try {
      const [d, p, a, i, s, pay, st] = await Promise.all([
        portalClient.supplier.dashboard(),
        portalClient.supplier.purchaseOrders(),
        portalClient.supplier.asns(),
        portalClient.supplier.invoices(),
        portalClient.supplier.invoiceSubmissions(),
        portalClient.supplier.payments(),
        portalClient.supplier.statement(),
      ]);
      setDashboard(d);
      setPos(p);
      setAsns(a);
      setInvoices(i);
      setSubmissions(s);
      setPayments(pay);
      setStatement(st);
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Failed to load supplier portal data');
    } finally {
      setLoading(false);
    }
  }, [booting]);

  useEffect(() => { if (!booting) loadAll(); }, [booting, loadAll]);

  const handleLogout = async () => {
    await portalClient.auth.logout().catch(() => {});
    clearSession();
    navigate('/portal/login', { replace: true });
  };

  const openAsnModal = async (poId: string) => {
    try {
      const detail = await portalClient.supplier.purchaseOrderDetail(poId);
      setSelectedPo(detail);
      const initial: Record<string, { qty: number; batchNumber: string; expiryDate: string }> = {};
      for (const l of detail.lines || []) {
        const rem = Math.max(0, Number(l.quantity) - Number(l.receivedQty || 0));
        if (rem > 0) initial[l.id] = { qty: rem, batchNumber: '', expiryDate: '' };
      }
      setAsnQty(initial);
      setAsnModal(true);
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Could not load PO details');
    }
  };

  const submitAsn = async () => {
    if (!selectedPo) return;
    const lines = Object.entries(asnQty)
      .filter(([, v]) => v.qty > 0)
      .map(([poLineId, v]) => ({
        poLineId,
        shippedQty: Number(v.qty),
        batchNumber: v.batchNumber || null,
        expiryDate: v.expiryDate || null,
      }));
    if (lines.length === 0) {
      message.warning('Enter shipped quantity for at least one PO line.');
      return;
    }
    setSubmitting(true);
    try {
      await portalClient.supplier.createAsn({
        poId: selectedPo.id,
        dispatchDate: asnForm.dispatchDate,
        expectedArrivalDate: asnForm.expectedArrivalDate || null,
        transporterName: asnForm.transporterName || null,
        vehicleNo: asnForm.vehicleNo || null,
        lrNumber: asnForm.lrNumber || null,
        invoiceRefNo: asnForm.invoiceRefNo || null,
        remarks: asnForm.remarks || null,
        lines,
      });
      message.success('Advance Shipping Notice (ASN) submitted for warehouse review.');
      setAsnModal(false);
      setTab('asns');
      loadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Failed to submit ASN');
    } finally {
      setSubmitting(false);
    }
  };

  const submitInvoice = async () => {
    const amountPaise = Math.round(Number(invForm.invoiceAmountRupees) * 100);
    if (!invForm.supplierInvoiceNumber.trim() || !amountPaise || amountPaise <= 0) {
      message.warning('Invoice number and a positive amount are required.');
      return;
    }
    setSubmitting(true);
    try {
      await portalClient.supplier.createInvoiceSubmission({
        poId: invForm.poId || null,
        supplierInvoiceNumber: invForm.supplierInvoiceNumber.trim(),
        supplierInvoiceDate: invForm.supplierInvoiceDate,
        invoiceAmountPaise: amountPaise,
        supplierIrn: invForm.supplierIrn.trim() || null,
        attachmentUrl: invForm.attachmentUrl.trim() || null,
        notes: invForm.notes.trim() || null,
      });
      message.success('GST invoice metadata submitted for AP review.');
      setInvModal(false);
      setInvForm({
        poId: '',
        supplierInvoiceNumber: '',
        supplierInvoiceDate: new Date().toISOString().slice(0, 10),
        invoiceAmountRupees: '',
        supplierIrn: '',
        attachmentUrl: '',
        notes: '',
      });
      setTab('invoices');
      loadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Failed to submit invoice');
    } finally {
      setSubmitting(false);
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Spin size="large" tip="Loading Vendor Portal..." />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Header */}
      <header className="no-print sticky top-0 z-20 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-600 text-white">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-slate-900 dark:text-white">{company?.name ?? 'Kairo ERP'}</h1>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                Vendor Portal
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {party?.name} ({party?.code}) · Signed in as {user?.fullName}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={loadAll} className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800" title="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button onClick={toggleTheme} className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800" title="Toggle theme">
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6 flex flex-col gap-6">
        {/* KPI Row */}
        <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Open Purchase Orders</div>
            <div className="text-2xl font-bold mt-2 text-indigo-600 dark:text-indigo-400">{dashboard.openPoCount ?? 0}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1"><AmountDisplay paise={dashboard.openPoValuePaise ?? 0} /> open value</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Active ASNs</div>
            <div className="text-2xl font-bold mt-2 text-sky-600 dark:text-sky-400">{dashboard.pendingAsnCount ?? 0}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Submitted / acknowledged</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Paid</div>
            <div className="text-2xl font-bold mt-2 text-emerald-600 dark:text-emerald-400"><AmountDisplay paise={dashboard.totalPaidPaise ?? 0} /></div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Across approved settlements</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Outstanding Payable</div>
            <div className="text-2xl font-bold mt-2 text-amber-600 dark:text-amber-400"><AmountDisplay paise={dashboard.outstandingPaise ?? 0} /></div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{dashboard.unpaidInvoiceCount ?? 0} unpaid / partial bills</div>
          </div>
        </div>

        {/* Segmented Tabs */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl">
            {([
              ['pos', 'Purchase Orders', FileSignature],
              ['asns', 'ASNs (Dispatches)', Truck],
              ['invoices', 'Invoices & Uploads', Receipt],
              ['payments', 'Payments', CreditCard],
              ['statement', 'Ledger Statement', BookOpen],
            ] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  tab === key
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            ))}
          </div>
          {tab === 'invoices' && (
            <button
              onClick={() => setInvModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs"
            >
              <Plus className="w-4 h-4" /> Submit Invoice Ref
            </button>
          )}
          {tab === 'statement' && (
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Printer className="w-4 h-4" /> Print Statement
            </button>
          )}
        </div>

        {/* Content Panels */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          {tab === 'pos' && (
            <Table
              size="small"
              rowKey="id"
              dataSource={pos}
              loading={loading}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: 'PO #', dataIndex: 'documentNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
                { title: 'Date', dataIndex: 'postingDate' },
                { title: 'Expected Delivery', dataIndex: 'expectedDeliveryDate', render: (v) => v || '—' },
                { title: 'Amount', dataIndex: 'totalAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                { title: 'Receipt', dataIndex: 'receiptStatus', render: (s: string) => <Tag>{s?.replace(/_/g, ' ').toUpperCase()}</Tag> },
                { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s?.toUpperCase()}</Tag> },
                {
                  title: 'Action',
                  render: (_, r) => r.status === 'approved' && r.receiptStatus !== 'fully_received' ? (
                    <button
                      onClick={() => openAsnModal(r.id)}
                      className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-900"
                    >
                      Submit ASN
                    </button>
                  ) : '—',
                },
              ]}
            />
          )}

          {tab === 'asns' && (
            <Table
              size="small"
              rowKey="id"
              dataSource={asns}
              loading={loading}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: 'ASN #', dataIndex: 'asnNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
                { title: 'PO #', dataIndex: 'poNumber' },
                { title: 'Dispatch Date', dataIndex: 'dispatchDate' },
                { title: 'Transporter / Vehicle', render: (_, r) => [r.transporterName, r.vehicleNo].filter(Boolean).join(' · ') || '—' },
                { title: 'LR #', dataIndex: 'lrNumber', render: (v) => v || '—' },
                { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s?.toUpperCase()}</Tag> },
                { title: 'Review Notes', dataIndex: 'reviewRemarks', render: (v) => v || '—' },
              ]}
            />
          )}

          {tab === 'invoices' && (
            <div className="flex flex-col gap-6">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Pending / Submitted Invoice Uploads</h2>
                <Table
                  size="small"
                  rowKey="id"
                  dataSource={submissions}
                  loading={loading}
                  pagination={{ pageSize: 5 }}
                  scroll={{ x: 'max-content' }}
                  columns={[
                    { title: 'Supplier Inv #', dataIndex: 'supplierInvoiceNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
                    { title: 'PO #', dataIndex: 'poNumber', render: (v) => v || '—' },
                    { title: 'Date', dataIndex: 'supplierInvoiceDate' },
                    { title: 'Amount', dataIndex: 'invoiceAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                    { title: 'IRN', dataIndex: 'supplierIrn', render: (v) => v ? <span className="font-mono text-xs">{v.slice(0, 14)}...</span> : '—' },
                    { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s?.replace(/_/g, ' ').toUpperCase()}</Tag> },
                  ]}
                />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Posted Invoices in ERP</h2>
                <Table
                  size="small"
                  rowKey="id"
                  dataSource={invoices}
                  loading={loading}
                  pagination={{ pageSize: 10 }}
                  scroll={{ x: 'max-content' }}
                  columns={[
                    { title: 'ERP Bill #', dataIndex: 'documentNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
                    { title: 'Your Inv #', dataIndex: 'supplierInvoiceNumber' },
                    { title: 'Date', dataIndex: 'postingDate' },
                    { title: 'Due Date', dataIndex: 'dueDate', render: (v) => v || '—' },
                    { title: 'Total', dataIndex: 'totalAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                    { title: 'Paid', dataIndex: 'paidAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                    { title: 'Payment', dataIndex: 'paymentStatus', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s?.toUpperCase()}</Tag> },
                  ]}
                />
              </div>
            </div>
          )}

          {tab === 'payments' && (
            <Table
              size="small"
              rowKey="id"
              dataSource={payments}
              loading={loading}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: 'Voucher #', dataIndex: 'documentNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
                { title: 'Date', dataIndex: 'postingDate' },
                { title: 'Mode', dataIndex: 'paymentMode', render: (v) => v?.replace(/_/g, ' ').toUpperCase() },
                { title: 'UTR / Ref #', dataIndex: 'instrumentNo', render: (v) => v || '—' },
                { title: 'TDS', dataIndex: 'tdsAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                { title: 'Amount Paid', dataIndex: 'paidAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
              ]}
            />
          )}

          {tab === 'statement' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Supplier Account Statement</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{party?.name} · {company?.name}</p>
                </div>
                <div className="flex gap-6 text-right text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Total Debits (Paid)</div>
                    <div className="font-bold text-sm"><AmountDisplay paise={statement.totalDebitPaise} /></div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Total Credits (Billed)</div>
                    <div className="font-bold text-sm"><AmountDisplay paise={statement.totalCreditPaise} /></div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Closing Payable</div>
                    <div className="font-bold text-sm text-indigo-600 dark:text-indigo-400"><AmountDisplay paise={statement.closingBalancePaise} /></div>
                  </div>
                </div>
              </div>
              <Table
                size="small"
                rowKey="id"
                dataSource={statement.rows}
                pagination={false}
                scroll={{ x: 'max-content' }}
                columns={[
                  { title: 'Date', dataIndex: 'date' },
                  { title: 'Ref #', dataIndex: 'ref', render: (v) => <span className="font-mono">{v}</span> },
                  { title: 'Type', dataIndex: 'type' },
                  { title: 'Description', dataIndex: 'desc' },
                  { title: 'Debit', dataIndex: 'debitPaise', align: 'right', render: (v) => v ? <AmountDisplay paise={v} /> : '—' },
                  { title: 'Credit', dataIndex: 'creditPaise', align: 'right', render: (v) => v ? <AmountDisplay paise={v} /> : '—' },
                  { title: 'Balance', dataIndex: 'balancePaise', align: 'right', render: (v) => <AmountDisplay paise={v} /> },
                ]}
              />
            </div>
          )}
        </div>
      </main>

      {/* Submit ASN Modal */}
      <Modal
        title={`Submit Advance Shipping Notice — ${selectedPo?.documentNumber ?? ''}`}
        open={asnModal}
        onCancel={() => setAsnModal(false)}
        onOk={submitAsn}
        confirmLoading={submitting}
        okText="Submit ASN"
        width={680}
      >
        <div className="flex flex-col gap-3 mt-3">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Dispatch Date *</span>
              <input type="date" value={asnForm.dispatchDate} onChange={(e) => setAsnForm({ ...asnForm, dispatchDate: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Expected Arrival</span>
              <input type="date" value={asnForm.expectedArrivalDate} onChange={(e) => setAsnForm({ ...asnForm, expectedArrivalDate: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Transporter</span>
              <input type="text" value={asnForm.transporterName} onChange={(e) => setAsnForm({ ...asnForm, transporterName: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Vehicle No</span>
              <input type="text" value={asnForm.vehicleNo} onChange={(e) => setAsnForm({ ...asnForm, vehicleNo: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">LR / Docket #</span>
              <input type="text" value={asnForm.lrNumber} onChange={(e) => setAsnForm({ ...asnForm, lrNumber: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Invoice Ref #</span>
              <input type="text" value={asnForm.invoiceRefNo} onChange={(e) => setAsnForm({ ...asnForm, invoiceRefNo: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
          </div>
          <div className="border-t border-slate-200 dark:border-slate-700 pt-3">
            <div className="text-xs font-semibold mb-2">Line Quantities to Ship</div>
            <div className="flex flex-col gap-2">
              {(selectedPo?.lines || []).map((l: any) => {
                const rem = Math.max(0, Number(l.quantity) - Number(l.receivedQty || 0));
                if (rem <= 0) return null;
                const entry = asnQty[l.id] || { qty: 0, batchNumber: '', expiryDate: '' };
                return (
                  <div key={l.id} className="grid grid-cols-12 gap-2 items-center text-xs bg-slate-50 dark:bg-slate-800 p-2 rounded-lg">
                    <div className="col-span-5">
                      <div className="font-semibold">{l.itemName}</div>
                      <div className="text-slate-500">Remaining: {rem} {l.uom}</div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={rem}
                      value={entry.qty}
                      onChange={(e) => setAsnQty({ ...asnQty, [l.id]: { ...entry, qty: Number(e.target.value) } })}
                      className="col-span-3 px-2 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                      placeholder="Ship Qty"
                    />
                    <input
                      type="text"
                      value={entry.batchNumber}
                      onChange={(e) => setAsnQty({ ...asnQty, [l.id]: { ...entry, batchNumber: e.target.value } })}
                      className="col-span-4 px-2 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                      placeholder="Batch # (optional)"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Modal>

      {/* Submit Invoice Metadata Modal */}
      <Modal
        title="Submit GST Invoice Reference for Review"
        open={invModal}
        onCancel={() => setInvModal(false)}
        onOk={submitInvoice}
        confirmLoading={submitting}
        okText="Submit Invoice"
      >
        <div className="flex flex-col gap-3 mt-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Linked PO (optional)</span>
            <select
              value={invForm.poId}
              onChange={(e) => setInvForm({ ...invForm, poId: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">— None —</option>
              {pos.map((p) => (
                <option key={p.id} value={p.id}>{p.documentNumber}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Supplier Invoice # *</span>
              <input type="text" value={invForm.supplierInvoiceNumber} onChange={(e) => setInvForm({ ...invForm, supplierInvoiceNumber: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Invoice Date *</span>
              <input type="date" value={invForm.supplierInvoiceDate} onChange={(e) => setInvForm({ ...invForm, supplierInvoiceDate: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Invoice Amount (INR) *</span>
            <input type="number" step="0.01" min="0.01" value={invForm.invoiceAmountRupees} onChange={(e) => setInvForm({ ...invForm, invoiceAmountRupees: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">E-Invoice IRN (optional)</span>
            <input type="text" value={invForm.supplierIrn} onChange={(e) => setInvForm({ ...invForm, supplierIrn: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Invoice Document URL (optional)</span>
            <input type="url" placeholder="https://..." value={invForm.attachmentUrl} onChange={(e) => setInvForm({ ...invForm, attachmentUrl: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Notes</span>
            <textarea rows={2} value={invForm.notes} onChange={(e) => setInvForm({ ...invForm, notes: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
        </div>
      </Modal>
    </div>
  );
}
