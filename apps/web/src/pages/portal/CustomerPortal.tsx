import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal, Table, Tag, message, Spin } from 'antd';
import {
  Users, LogOut, Sun, Moon, ShoppingCart, Truck, Receipt, Banknote, BookOpen, Printer, Plus, RefreshCw,
} from 'lucide-react';
import { portalClient } from '../../api/portal';
import { usePortalAuthStore } from '../../store/portalAuth';
import { useThemeStore } from '../../store/theme';
import { AmountDisplay } from '../../components/shared/AmountDisplay';

type TabKey = 'orders' | 'deliveries' | 'invoices' | 'payments' | 'statement';

const STATUS_TAG: Record<string, string> = {
  approved: 'green',
  closed: 'default',
  pending_verification: 'orange',
  verified: 'green',
  rejected: 'red',
  paid: 'green',
  partial: 'orange',
  unpaid: 'red',
};

export function CustomerPortalPage() {
  const navigate = useNavigate();
  const { accessToken, user, company, party, setSession, clearSession } = usePortalAuthStore();
  const { isDark, toggle: toggleTheme } = useThemeStore();

  const [booting, setBooting] = useState(!accessToken);
  const [tab, setTab] = useState<TabKey>('orders');
  const [loading, setLoading] = useState(false);

  const [dashboard, setDashboard] = useState<any>({});
  const [orders, setOrders] = useState<any[]>([]);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [claims, setClaims] = useState<any[]>([]);
  const [statement, setStatement] = useState<{ rows: any[]; totalDebitPaise: number; totalCreditPaise: number; closingBalancePaise: number }>({
    rows: [], totalDebitPaise: 0, totalCreditPaise: 0, closingBalancePaise: 0,
  });

  // Printable Invoice preview
  const [printInv, setPrintInv] = useState<any>(null);

  // Payment claim modal
  const [claimModal, setClaimModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [claimForm, setClaimForm] = useState({
    salesInvoiceId: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    amountRupees: '',
    paymentMode: 'neft',
    utrReference: '',
    notes: '',
  });

  useEffect(() => {
    if (accessToken && user?.partyType === 'customer') { setBooting(false); return; }
    portalClient.auth.refresh()
      .then((data) => {
        if (data.user?.partyType !== 'customer') {
          navigate('/portal/supplier', { replace: true });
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
      const [d, o, dn, inv, rec, cl, st] = await Promise.all([
        portalClient.customer.dashboard(),
        portalClient.customer.orders(),
        portalClient.customer.deliveries(),
        portalClient.customer.invoices(),
        portalClient.customer.receipts(),
        portalClient.customer.paymentClaims(),
        portalClient.customer.statement(),
      ]);
      setDashboard(d);
      setOrders(o);
      setDeliveries(dn);
      setInvoices(inv);
      setReceipts(rec);
      setClaims(cl);
      setStatement(st);
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Failed to load customer portal data');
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

  const openInvoicePreview = async (id: string) => {
    try {
      const detail = await portalClient.customer.invoiceDetail(id);
      setPrintInv(detail);
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Could not load invoice');
    }
  };

  const submitClaim = async () => {
    const amountPaise = Math.round(Number(claimForm.amountRupees) * 100);
    if (!claimForm.utrReference.trim() || !amountPaise || amountPaise <= 0) {
      message.warning('UTR / transaction reference and a positive amount are required.');
      return;
    }
    setSubmitting(true);
    try {
      await portalClient.customer.createPaymentClaim({
        salesInvoiceId: claimForm.salesInvoiceId || null,
        paymentDate: claimForm.paymentDate,
        amountPaise,
        paymentMode: claimForm.paymentMode,
        utrReference: claimForm.utrReference.trim(),
        notes: claimForm.notes.trim() || null,
      });
      message.success('Payment intimation submitted for finance verification.');
      setClaimModal(false);
      setClaimForm({
        salesInvoiceId: '',
        paymentDate: new Date().toISOString().slice(0, 10),
        amountRupees: '',
        paymentMode: 'neft',
        utrReference: '',
        notes: '',
      });
      setTab('payments');
      loadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Failed to submit payment intimation');
    } finally {
      setSubmitting(false);
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Spin size="large" tip="Loading Customer Portal..." />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <header className="no-print sticky top-0 z-20 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-600 text-white">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-slate-900 dark:text-white">{company?.name ?? 'Kairo ERP'}</h1>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                Customer Portal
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
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Open Orders</div>
            <div className="text-2xl font-bold mt-2 text-indigo-600 dark:text-indigo-400">{dashboard.openSoCount ?? 0}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{dashboard.dispatchCount ?? 0} completed dispatches</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Invoiced</div>
            <div className="text-2xl font-bold mt-2 text-slate-900 dark:text-white"><AmountDisplay paise={dashboard.totalInvoicedPaise ?? 0} /></div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Approved tax invoices</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Outstanding Balance</div>
            <div className="text-2xl font-bold mt-2 text-amber-600 dark:text-amber-400"><AmountDisplay paise={dashboard.outstandingPaise ?? 0} /></div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{dashboard.unpaidInvoiceCount ?? 0} unpaid / partial</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Credit Limit</div>
            <div className="text-2xl font-bold mt-2 text-emerald-600 dark:text-emerald-400"><AmountDisplay paise={dashboard.creditLimitPaise ?? 0} /></div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Terms: {party?.paymentTermsDays ?? 0} days</div>
          </div>
        </div>

        {/* Tabs */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl">
            {([
              ['orders', 'Sales Orders', ShoppingCart],
              ['deliveries', 'Dispatches', Truck],
              ['invoices', 'Invoices', Receipt],
              ['payments', 'Receipts & Claims', Banknote],
              ['statement', 'Ledger Statement', BookOpen],
            ] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  tab === key
                    ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            ))}
          </div>
          {tab === 'payments' && (
            <button
              onClick={() => setClaimModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs"
            >
              <Plus className="w-4 h-4" /> Submit Payment Claim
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

        {/* Panel */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          {tab === 'orders' && (
            <Table
              size="small"
              rowKey="id"
              dataSource={orders}
              loading={loading}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: 'Order #', dataIndex: 'documentNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
                { title: 'Date', dataIndex: 'postingDate' },
                { title: 'Your PO #', dataIndex: 'customerPoNumber', render: (v) => v || '—' },
                { title: 'Amount', dataIndex: 'totalAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                { title: 'Delivery', dataIndex: 'deliveryStatus', render: (s: string) => <Tag>{s?.replace(/_/g, ' ').toUpperCase()}</Tag> },
                { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s?.toUpperCase()}</Tag> },
              ]}
            />
          )}

          {tab === 'deliveries' && (
            <Table
              size="small"
              rowKey="id"
              dataSource={deliveries}
              loading={loading}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: 'DC #', dataIndex: 'documentNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
                { title: 'Order #', dataIndex: 'soNumber', render: (v) => v || '—' },
                { title: 'Dispatch Date', dataIndex: 'postingDate' },
                { title: 'Transporter / Vehicle', render: (_, r) => [r.transporterName, r.vehicleNo].filter(Boolean).join(' · ') || '—' },
                { title: 'LR #', dataIndex: 'lrNumber', render: (v) => v || '—' },
                { title: 'E-Way Bill', dataIndex: 'ewayBillNo', render: (v) => v || '—' },
                { title: 'Value', dataIndex: 'totalAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
              ]}
            />
          )}

          {tab === 'invoices' && (
            <Table
              size="small"
              rowKey="id"
              dataSource={invoices}
              loading={loading}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: 'Invoice #', dataIndex: 'documentNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
                { title: 'Date', dataIndex: 'postingDate' },
                { title: 'Due Date', dataIndex: 'dueDate', render: (v) => v || '—' },
                { title: 'Total', dataIndex: 'totalAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                { title: 'Received', dataIndex: 'receivedAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                { title: 'Status', dataIndex: 'paymentStatus', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s?.toUpperCase()}</Tag> },
                {
                  title: 'Actions',
                  render: (_, r) => (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => openInvoicePreview(r.id)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                      >
                        <Printer className="w-3 h-3" /> View / Print
                      </button>
                      {r.paymentStatus !== 'paid' && (
                        <button
                          onClick={() => {
                            const bal = Math.max(0, Number(r.totalAmountPaise || 0) - Number(r.receivedAmountPaise || 0));
                            setClaimForm((f) => ({ ...f, salesInvoiceId: r.id, amountRupees: (bal / 100).toFixed(2) }));
                            setClaimModal(true);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold hover:bg-emerald-100"
                        >
                          Pay / Report UTR
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          )}

          {tab === 'payments' && (
            <div className="flex flex-col gap-6">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Payment Intimations (Pending Finance Verification)</h2>
                <Table
                  size="small"
                  rowKey="id"
                  dataSource={claims}
                  loading={loading}
                  pagination={{ pageSize: 5 }}
                  scroll={{ x: 'max-content' }}
                  columns={[
                    { title: 'Date', dataIndex: 'paymentDate' },
                    { title: 'Invoice #', dataIndex: 'invoiceNumber', render: (v) => v || 'On Account' },
                    { title: 'Mode', dataIndex: 'paymentMode', render: (v) => v?.replace(/_/g, ' ').toUpperCase() },
                    { title: 'UTR / Ref #', dataIndex: 'utrReference', render: (v) => <span className="font-mono font-semibold">{v}</span> },
                    { title: 'Amount', dataIndex: 'amountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                    { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s?.replace(/_/g, ' ').toUpperCase()}</Tag> },
                    { title: 'Remarks', dataIndex: 'reviewRemarks', render: (v) => v || '—' },
                  ]}
                />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Posted Receipts</h2>
                <Table
                  size="small"
                  rowKey="id"
                  dataSource={receipts}
                  loading={loading}
                  pagination={{ pageSize: 10 }}
                  scroll={{ x: 'max-content' }}
                  columns={[
                    { title: 'Receipt #', dataIndex: 'documentNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
                    { title: 'Date', dataIndex: 'postingDate' },
                    { title: 'Mode', dataIndex: 'receiptMode', render: (v) => v?.replace(/_/g, ' ').toUpperCase() },
                    { title: 'Ref #', dataIndex: 'instrumentNo', render: (v) => v || '—' },
                    { title: 'Amount Received', dataIndex: 'receivedAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                  ]}
                />
              </div>
            </div>
          )}

          {tab === 'statement' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Customer Account Statement</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{party?.name} · {company?.name}</p>
                </div>
                <div className="flex gap-6 text-right text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Total Debits (Invoiced)</div>
                    <div className="font-bold text-sm"><AmountDisplay paise={statement.totalDebitPaise} /></div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Total Credits (Paid)</div>
                    <div className="font-bold text-sm"><AmountDisplay paise={statement.totalCreditPaise} /></div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Closing Receivable</div>
                    <div className="font-bold text-sm text-emerald-600 dark:text-emerald-400"><AmountDisplay paise={statement.closingBalancePaise} /></div>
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

      {/* Printable Invoice Modal */}
      <Modal
        title={`Tax Invoice — ${printInv?.documentNumber ?? ''}`}
        open={!!printInv}
        onCancel={() => setPrintInv(null)}
        onOk={() => window.print()}
        okText="Print / Save PDF"
        width={760}
      >
        {printInv && (
          <div className="flex flex-col gap-4 text-xs mt-2">
            <div className="flex justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <div>
                <div className="text-sm font-bold">{company?.legalName || company?.name}</div>
                {company?.gstin && <div>GSTIN: {company.gstin}</div>}
                {company?.address && <div>{company.address}</div>}
              </div>
              <div className="text-right">
                <div className="font-mono font-bold text-sm">{printInv.documentNumber}</div>
                <div>Date: {printInv.postingDate}</div>
                {printInv.dueDate && <div>Due: {printInv.dueDate}</div>}
              </div>
            </div>
            <Table
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={printInv.lines || []}
              columns={[
                { title: 'Item', dataIndex: 'itemName' },
                { title: 'HSN', dataIndex: 'hsnSacCode', render: (v) => v || '—' },
                { title: 'Qty', render: (_: any, r: any) => `${r.quantity} ${r.uom}`, align: 'right' },
                { title: 'Rate', dataIndex: 'ratePaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                { title: 'Tax', dataIndex: 'taxAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                { title: 'Total', dataIndex: 'totalAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
              ]}
            />
            <div className="flex justify-end gap-8 pt-2 border-t border-slate-200 dark:border-slate-700">
              <div>Net: <AmountDisplay paise={Number(printInv.netAmountPaise || 0)} /></div>
              <div>Tax: <AmountDisplay paise={Number(printInv.taxAmountPaise || 0)} /></div>
              <div className="font-bold text-sm">Grand Total: <AmountDisplay paise={Number(printInv.totalAmountPaise || 0)} /></div>
            </div>
          </div>
        )}
      </Modal>

      {/* Submit Payment Claim Modal */}
      <Modal
        title="Submit Online / Bank Payment Intimation"
        open={claimModal}
        onCancel={() => setClaimModal(false)}
        onOk={submitClaim}
        confirmLoading={submitting}
        okText="Submit Intimation"
      >
        <div className="flex flex-col gap-3 mt-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Against Invoice (optional)</span>
            <select
              value={claimForm.salesInvoiceId}
              onChange={(e) => setClaimForm({ ...claimForm, salesInvoiceId: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">— On Account / General —</option>
              {invoices.map((inv) => (
                <option key={inv.id} value={inv.id}>{inv.documentNumber}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Payment Date *</span>
              <input type="date" value={claimForm.paymentDate} onChange={(e) => setClaimForm({ ...claimForm, paymentDate: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Payment Mode *</span>
              <select value={claimForm.paymentMode} onChange={(e) => setClaimForm({ ...claimForm, paymentMode: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
                <option value="neft">NEFT</option>
                <option value="rtgs">RTGS</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
                <option value="other">Other</option>
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Amount Paid (INR) *</span>
            <input type="number" step="0.01" min="0.01" value={claimForm.amountRupees} onChange={(e) => setClaimForm({ ...claimForm, amountRupees: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">UTR / Transaction Reference *</span>
            <input type="text" value={claimForm.utrReference} onChange={(e) => setClaimForm({ ...claimForm, utrReference: e.target.value })} placeholder="e.g. HDFC261223999111" className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Notes</span>
            <textarea rows={2} value={claimForm.notes} onChange={(e) => setClaimForm({ ...claimForm, notes: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
        </div>
      </Modal>
    </div>
  );
}
