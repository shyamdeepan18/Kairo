import { useEffect, useState, useCallback } from 'react';
import { Modal, Table, Tag, message, Popconfirm } from 'antd';
import {
  Users, Building2, Truck, Receipt, Banknote, Plus, RefreshCw, Copy, ExternalLink, CheckCircle2, XCircle, KeyRound, Trash2,
} from 'lucide-react';
import { portalAdminApi } from '../../api/portal';
import { mastersApi, type Supplier, type Customer } from '../../api/masters';
import { usePlantStore } from '../../store/plant';
import { AmountDisplay } from '../../components/shared/AmountDisplay';

type TabKey = 'users' | 'asns' | 'invoices' | 'claims';

const STATUS_TAG: Record<string, string> = {
  submitted: 'blue',
  acknowledged: 'cyan',
  received: 'green',
  pending_review: 'orange',
  accepted: 'green',
  pending_verification: 'orange',
  verified: 'green',
  rejected: 'red',
};

export function PortalManagementPage() {
  const { company } = usePlantStore();
  const [tab, setTab] = useState<TabKey>('users');
  const [loading, setLoading] = useState(false);

  const [users, setUsers] = useState<any[]>([]);
  const [asns, setAsns] = useState<any[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [claims, setClaims] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);

  // Create user modal
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    partyType: 'supplier' as 'supplier' | 'customer',
    partyId: '',
    fullName: '',
    email: '',
    phone: '',
    password: '',
  });

  // Password reset modal
  const [resetUser, setResetUser] = useState<any>(null);
  const [newPassword, setNewPassword] = useState('');

  const loadAll = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const [u, a, s, c, sups, custs] = await Promise.all([
        portalAdminApi.users.list(),
        portalAdminApi.asns.list(),
        portalAdminApi.invoiceSubmissions.list(),
        portalAdminApi.paymentClaims.list(),
        mastersApi.listSuppliers(company.id),
        mastersApi.listCustomers(company.id),
      ]);
      setUsers(u);
      setAsns(a);
      setSubmissions(s);
      setClaims(c);
      setSuppliers(sups ?? []);
      setCustomers(custs ?? []);
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Failed to load portal management data');
    } finally {
      setLoading(false);
    }
  }, [company?.id]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const portalUrl = `${window.location.origin}/portal/login`;

  const copyPortalUrl = () => {
    navigator.clipboard?.writeText(portalUrl);
    message.success('Portal login URL copied to clipboard.');
  };

  const handleCreate = async () => {
    if (!form.partyId || !form.email.trim() || !form.fullName.trim() || form.password.length < 6) {
      message.warning('Select a partner, fill name & email, and enter a password (min 6 chars).');
      return;
    }
    setSaving(true);
    try {
      await portalAdminApi.users.create({
        partyType: form.partyType,
        partyId: form.partyId,
        email: form.email.trim(),
        fullName: form.fullName.trim(),
        phone: form.phone.trim() || undefined,
        password: form.password,
      });
      message.success('Partner portal account created.');
      setCreateOpen(false);
      setForm({ partyType: 'supplier', partyId: '', fullName: '', email: '', phone: '', password: '' });
      loadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.message ?? e?.response?.data?.error ?? 'Failed to create portal user');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (row: any) => {
    try {
      await portalAdminApi.users.update(row.id, { isActive: !row.isActive });
      message.success(`Portal user ${row.isActive ? 'disabled' : 'enabled'}.`);
      loadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Update failed');
    }
  };

  const handleResetPassword = async () => {
    if (!resetUser || newPassword.length < 6) {
      message.warning('Password must be at least 6 characters.');
      return;
    }
    setSaving(true);
    try {
      await portalAdminApi.users.update(resetUser.id, { password: newPassword });
      message.success('Password updated and existing portal sessions revoked.');
      setResetUser(null);
      setNewPassword('');
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Password reset failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await portalAdminApi.users.remove(id);
      message.success('Portal account deleted.');
      loadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Delete failed');
    }
  };

  const reviewAsn = async (id: string, status: 'acknowledged' | 'received' | 'rejected') => {
    try {
      await portalAdminApi.asns.review(id, status);
      message.success(`ASN marked ${status}.`);
      loadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Review failed');
    }
  };

  const reviewInv = async (id: string, status: 'accepted' | 'rejected') => {
    try {
      await portalAdminApi.invoiceSubmissions.review(id, status);
      message.success(`Invoice submission ${status}.`);
      loadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Review failed');
    }
  };

  const reviewClaim = async (id: string, status: 'verified' | 'rejected') => {
    try {
      await portalAdminApi.paymentClaims.review(id, status);
      message.success(`Payment claim ${status}.`);
      loadAll();
    } catch (e: any) {
      message.error(e?.response?.data?.error ?? 'Review failed');
    }
  };

  const pendingAsns = asns.filter((a) => a.status === 'submitted').length;
  const pendingInvs = submissions.filter((s) => s.status === 'pending_review').length;
  const pendingClaims = claims.filter((c) => c.status === 'pending_verification').length;

  return (
    <div className="flex flex-col gap-6 text-slate-900 dark:text-slate-100">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2 text-slate-900 dark:text-white">
            <Users className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Vendor & Customer Portal (GAP 11)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage isolated external portal accounts and review supplier ASNs, GST invoice references, and customer payment claims.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={copyPortalUrl}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Copy className="w-3.5 h-3.5" /> Copy Portal URL
          </button>
          <a
            href="/portal/login"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open Portal
          </a>
          <button
            onClick={loadAll}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            <Plus className="w-4 h-4" /> New Portal User
          </button>
        </div>
      </div>

      {/* Note on accounting discipline */}
      <div className="bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 rounded-xl px-4 py-3 text-xs text-indigo-800 dark:text-indigo-200">
        <strong>Accounting & Stock Safety:</strong> Portal submissions (ASNs, invoice references, and payment claims) enter a review queue only. Actual inventory movements and GL entries must still be posted by internal staff through GRN, Purchase Invoice, and Sales Receipt workflows.
      </div>

      {/* Tabs */}
      <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl w-fit">
        {([
          ['users', `Portal Users (${users.length})`, Building2],
          ['asns', `Supplier ASNs (${pendingAsns} pending)`, Truck],
          ['invoices', `Invoice Uploads (${pendingInvs} pending)`, Receipt],
          ['claims', `Payment Claims (${pendingClaims} pending)`, Banknote],
        ] as const).map(([k, label, Icon]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              tab === k
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* Tables */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
        {tab === 'users' && (
          <Table
            size="small"
            rowKey="id"
            dataSource={users}
            loading={loading}
            scroll={{ x: 'max-content' }}
            columns={[
              {
                title: 'Partner',
                render: (_, r) => (
                  <div>
                    <div className="font-semibold">{r.partyName}</div>
                    <div className="text-[11px] font-mono text-slate-500">{r.partyCode}</div>
                  </div>
                ),
              },
              {
                title: 'Type',
                dataIndex: 'partyType',
                render: (t: string) => <Tag color={t === 'supplier' ? 'blue' : 'green'}>{t.toUpperCase()}</Tag>,
              },
              { title: 'Contact Name', dataIndex: 'fullName' },
              { title: 'Login Email', dataIndex: 'email' },
              {
                title: 'Status',
                dataIndex: 'isActive',
                render: (a: boolean) => <Tag color={a ? 'green' : 'default'}>{a ? 'ACTIVE' : 'DISABLED'}</Tag>,
              },
              {
                title: 'Last Login',
                dataIndex: 'lastLoginAt',
                render: (v: string | null) => v ? new Date(v).toLocaleString() : 'Never',
              },
              {
                title: 'Actions',
                render: (_, r) => (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggleActive(r)}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {r.isActive ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      onClick={() => { setResetUser(r); setNewPassword(''); }}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      title="Reset Password"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                    <Popconfirm title="Delete this portal user?" onConfirm={() => handleDelete(r.id)}>
                      <button
                        className="p-1.5 rounded border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </Popconfirm>
                  </div>
                ),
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
              { title: 'Supplier', dataIndex: 'supplierName' },
              { title: 'PO #', dataIndex: 'poNumber' },
              { title: 'Dispatch', dataIndex: 'dispatchDate' },
              { title: 'Vehicle / LR', render: (_, r) => [r.vehicleNo, r.lrNumber].filter(Boolean).join(' · ') || '—' },
              { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s.toUpperCase()}</Tag> },
              {
                title: 'Review',
                render: (_, r) => (r.status === 'submitted' || r.status === 'acknowledged') ? (
                  <div className="flex items-center gap-1.5">
                    {r.status === 'submitted' && (
                      <button onClick={() => reviewAsn(r.id, 'acknowledged')} className="px-2 py-1 rounded bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-xs font-semibold">
                        Ack
                      </button>
                    )}
                    <button onClick={() => reviewAsn(r.id, 'received')} className="px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold">
                      Mark Received
                    </button>
                    <button onClick={() => reviewAsn(r.id, 'rejected')} className="px-2 py-1 rounded bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-semibold">
                      Reject
                    </button>
                  </div>
                ) : '—',
              },
            ]}
          />
        )}

        {tab === 'invoices' && (
          <Table
            size="small"
            rowKey="id"
            dataSource={submissions}
            loading={loading}
            scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Supplier', dataIndex: 'supplierName' },
              { title: 'Invoice #', dataIndex: 'supplierInvoiceNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
              { title: 'PO #', dataIndex: 'poNumber', render: (v) => v || '—' },
              { title: 'Date', dataIndex: 'supplierInvoiceDate' },
              { title: 'Amount', dataIndex: 'invoiceAmountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
              { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s.replace(/_/g, ' ').toUpperCase()}</Tag> },
              {
                title: 'Review',
                render: (_, r) => r.status === 'pending_review' ? (
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => reviewInv(r.id, 'accepted')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold">
                      <CheckCircle2 className="w-3 h-3" /> Accept
                    </button>
                    <button onClick={() => reviewInv(r.id, 'rejected')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-semibold">
                      <XCircle className="w-3 h-3" /> Reject
                    </button>
                  </div>
                ) : '—',
              },
            ]}
          />
        )}

        {tab === 'claims' && (
          <Table
            size="small"
            rowKey="id"
            dataSource={claims}
            loading={loading}
            scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Customer', dataIndex: 'customerName' },
              { title: 'Invoice #', dataIndex: 'invoiceNumber', render: (v) => v || 'On Account' },
              { title: 'Date', dataIndex: 'paymentDate' },
              { title: 'UTR / Ref #', dataIndex: 'utrReference', render: (v) => <span className="font-mono font-semibold">{v}</span> },
              { title: 'Mode', dataIndex: 'paymentMode', render: (v) => v?.toUpperCase() },
              { title: 'Amount', dataIndex: 'amountPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
              { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s.replace(/_/g, ' ').toUpperCase()}</Tag> },
              {
                title: 'Review',
                render: (_, r) => r.status === 'pending_verification' ? (
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => reviewClaim(r.id, 'verified')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold">
                      <CheckCircle2 className="w-3 h-3" /> Verify
                    </button>
                    <button onClick={() => reviewClaim(r.id, 'rejected')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-semibold">
                      <XCircle className="w-3 h-3" /> Reject
                    </button>
                  </div>
                ) : '—',
              },
            ]}
          />
        )}
      </div>

      {/* Create Portal User Modal */}
      <Modal
        title="Create Vendor / Customer Portal Account"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={handleCreate}
        confirmLoading={saving}
        okText="Create Account"
      >
        <div className="flex flex-col gap-3 mt-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            {(['supplier', 'customer'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setForm({ ...form, partyType: t, partyId: '' })}
                className={`py-2 rounded-lg font-semibold border transition-colors ${
                  form.partyType === t
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                }`}
              >
                {t === 'supplier' ? 'Supplier (Vendor)' : 'Customer'}
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Select {form.partyType === 'supplier' ? 'Supplier' : 'Customer'} *</span>
            <select
              value={form.partyId}
              onChange={(e) => {
                const pid = e.target.value;
                const found = form.partyType === 'supplier'
                  ? suppliers.find((s) => s.id === pid)
                  : customers.find((c) => c.id === pid);
                setForm({
                  ...form,
                  partyId: pid,
                  fullName: form.fullName || found?.contactPerson || found?.name || '',
                  email: form.email || found?.email || '',
                  phone: form.phone || found?.phone || '',
                });
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">— Select —</option>
              {(form.partyType === 'supplier' ? suppliers : customers).map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({form.partyType === 'supplier' ? p.supplierCode : p.customerCode})
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Contact Full Name *</span>
            <input type="text" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Login Email *</span>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Phone</span>
              <input type="text" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Initial Password (min 6 chars) *</span>
            <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </label>
        </div>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        title={`Reset Portal Password — ${resetUser?.email ?? ''}`}
        open={!!resetUser}
        onCancel={() => setResetUser(null)}
        onOk={handleResetPassword}
        confirmLoading={saving}
        okText="Update Password"
      >
        <label className="flex flex-col gap-1 text-xs mt-3">
          <span className="font-semibold">New Password (min 6 chars) *</span>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <span className="text-slate-500">All active portal sessions for this user will be revoked immediately.</span>
        </label>
      </Modal>
    </div>
  );
}
