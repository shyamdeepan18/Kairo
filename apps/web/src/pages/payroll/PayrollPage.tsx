import { useEffect, useState, useCallback } from 'react';
import { Modal, Table, Tag, message } from 'antd';
import { Users, Building2, CalendarCheck, CalendarOff, Wallet, Plus, RefreshCw, CheckCircle2, Banknote } from 'lucide-react';
import { payrollApi } from '../../api/payroll';
import { AmountDisplay } from '../../components/shared/AmountDisplay';

type TabKey = 'employees' | 'departments' | 'attendance' | 'leave' | 'payroll';

const STATUS_TAG: Record<string, string> = {
  draft: 'default',
  submitted: 'blue',
  processed: 'orange',
  approved: 'green',
  paid: 'emerald',
  rejected: 'red',
  present: 'green',
  absent: 'red',
  half_day: 'gold',
  leave: 'blue',
};

export function PayrollPage() {
  const [tab, setTab] = useState<TabKey>('employees');
  const [loading, setLoading] = useState(false);

  const [departments, setDepartments] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<any[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<any[]>([]);
  const [periods, setPeriods] = useState<any[]>([]);
  const [payslips, setPayslips] = useState<any[]>([]);

  // Modals
  const [deptOpen, setDeptOpen] = useState(false);
  const [empOpen, setEmpOpen] = useState(false);
  const [attOpen, setAttOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [deptForm, setDeptForm] = useState({ code: '', name: '', description: '' });
  const [empForm, setEmpForm] = useState({
    employeeNumber: '', firstName: '', lastName: '', email: '', designation: '',
    departmentId: '', dateOfJoining: new Date().toISOString().slice(0, 10), baseSalaryRupees: '',
    pan: '', uanNumber: '',
  });
  const [attForm, setAttForm] = useState({
    employeeId: '', date: new Date().toISOString().slice(0, 10), status: 'present', workedHours: '8',
  });
  const [leaveForm, setLeaveForm] = useState({
    employeeId: '', leaveTypeId: '', fromDate: new Date().toISOString().slice(0, 10),
    toDate: new Date().toISOString().slice(0, 10), numberOfDays: '1', reason: '',
  });
  const [periodForm, setPeriodForm] = useState({
    name: '', startDate: new Date().toISOString().slice(0, 8) + '01', endDate: new Date().toISOString().slice(0, 10),
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [d, e, a, lt, lr, pp, ps] = await Promise.all([
        payrollApi.departments.list(),
        payrollApi.employees.list(),
        payrollApi.attendance.list(),
        payrollApi.leaveTypes.list(),
        payrollApi.leaveRequests.list(),
        payrollApi.payPeriods.list(),
        payrollApi.payslips.list(),
      ]);
      setDepartments(d);
      setEmployees(e);
      setAttendance(a);
      setLeaveTypes(lt);
      setLeaveRequests(lr);
      setPeriods(pp);
      setPayslips(ps);
    } catch (err: any) {
      message.error(err?.response?.data?.error ?? 'Failed to load payroll data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const handleCreateDept = async () => {
    setSaving(true);
    try {
      await payrollApi.departments.create({ ...deptForm, description: deptForm.description || null });
      message.success('Department created');
      setDeptOpen(false);
      setDeptForm({ code: '', name: '', description: '' });
      loadAll();
    } catch (e: any) { message.error(e?.response?.data?.message ?? e?.response?.data?.error ?? 'Failed'); }
    finally { setSaving(false); }
  };

  const handleCreateEmp = async () => {
    setSaving(true);
    try {
      await payrollApi.employees.create({
        employeeNumber: empForm.employeeNumber,
        firstName: empForm.firstName,
        lastName: empForm.lastName,
        email: empForm.email || null,
        designation: empForm.designation || null,
        departmentId: empForm.departmentId || null,
        dateOfJoining: empForm.dateOfJoining,
        baseSalaryPaise: Math.round(Number(empForm.baseSalaryRupees || 0) * 100),
        pan: empForm.pan || null,
        uanNumber: empForm.uanNumber || null,
      });
      message.success('Employee created');
      setEmpOpen(false);
      loadAll();
    } catch (e: any) { message.error(e?.response?.data?.message ?? e?.response?.data?.error ?? 'Failed'); }
    finally { setSaving(false); }
  };

  const handleMarkAttendance = async () => {
    setSaving(true);
    try {
      await payrollApi.attendance.upsert({
        employeeId: attForm.employeeId,
        date: attForm.date,
        status: attForm.status,
        workedHours: Number(attForm.workedHours || 0),
      });
      message.success('Attendance saved');
      setAttOpen(false);
      loadAll();
    } catch (e: any) { message.error(e?.response?.data?.error ?? 'Failed'); }
    finally { setSaving(false); }
  };

  const handleCreateLeave = async () => {
    setSaving(true);
    try {
      await payrollApi.leaveRequests.create({
        ...leaveForm,
        numberOfDays: Number(leaveForm.numberOfDays || 1),
        reason: leaveForm.reason || null,
      });
      message.success('Leave request submitted');
      setLeaveOpen(false);
      loadAll();
    } catch (e: any) { message.error(e?.response?.data?.error ?? 'Failed'); }
    finally { setSaving(false); }
  };

  const handleCreatePeriod = async () => {
    setSaving(true);
    try {
      await payrollApi.payPeriods.create(periodForm);
      message.success('Pay period created');
      setPeriodOpen(false);
      loadAll();
    } catch (e: any) { message.error(e?.response?.data?.error ?? 'Failed'); }
    finally { setSaving(false); }
  };

  const totalNetPay = payslips.reduce((s, p) => s + Number(p.netPayPaise || 0), 0);

  return (
    <div className="flex flex-col gap-6 p-1 text-slate-900 dark:text-slate-100">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2 text-slate-900 dark:text-white">
            <Wallet className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            HR & Payroll
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Departments, employees, attendance, leave approvals, and statutory payslips (EPF / ESI / PT / TDS) with balanced GL posting
          </p>
        </div>
        <button
          onClick={loadAll}
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Employees</div>
          <div className="text-2xl font-bold mt-2 text-slate-900 dark:text-white">{employees.length}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{departments.length} departments</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Attendance Logs</div>
          <div className="text-2xl font-bold mt-2 text-emerald-600 dark:text-emerald-400">{attendance.length}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Drives automatic LOP math</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Pending Leaves</div>
          <div className="text-2xl font-bold mt-2 text-amber-600 dark:text-amber-400">{leaveRequests.filter((l) => l.status === 'submitted').length}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{leaveRequests.length} total requests</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Net Payroll</div>
          <div className="text-2xl font-bold mt-2 text-indigo-600 dark:text-indigo-400"><AmountDisplay paise={totalNetPay} /></div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{payslips.length} generated payslips</div>
        </div>
      </div>

      {/* Tabs + Primary Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl">
          {([
            ['employees', 'Employees', Users],
            ['departments', 'Departments', Building2],
            ['attendance', 'Attendance', CalendarCheck],
            ['leave', 'Leave', CalendarOff],
            ['payroll', 'Pay Periods & Payslips', Wallet],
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
        {tab === 'employees' && <button onClick={() => setEmpOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"><Plus className="w-4 h-4" /> Add Employee</button>}
        {tab === 'departments' && <button onClick={() => setDeptOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"><Plus className="w-4 h-4" /> Add Department</button>}
        {tab === 'attendance' && <button onClick={() => setAttOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"><Plus className="w-4 h-4" /> Mark Attendance</button>}
        {tab === 'leave' && <button onClick={() => setLeaveOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"><Plus className="w-4 h-4" /> Apply Leave</button>}
        {tab === 'payroll' && <button onClick={() => setPeriodOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"><Plus className="w-4 h-4" /> New Pay Period</button>}
      </div>

      {/* Content */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
        {tab === 'employees' && (
          <Table size="small" rowKey="id" dataSource={employees} loading={loading} scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Emp #', dataIndex: 'employeeNumber', render: (v) => <span className="font-mono font-semibold">{v}</span> },
              { title: 'Name', render: (_, r) => `${r.firstName} ${r.lastName}` },
              { title: 'Department', dataIndex: 'departmentName', render: (v) => v || '—' },
              { title: 'Designation', dataIndex: 'designation', render: (v) => v || '—' },
              { title: 'Joined', dataIndex: 'dateOfJoining' },
              { title: 'Base Salary', dataIndex: 'baseSalaryPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
              { title: 'Status', dataIndex: 'isActive', render: (a) => <Tag color={a ? 'green' : 'default'}>{a ? 'ACTIVE' : 'INACTIVE'}</Tag> },
            ]}
          />
        )}

        {tab === 'departments' && (
          <Table size="small" rowKey="id" dataSource={departments} loading={loading}
            columns={[
              { title: 'Code', dataIndex: 'code', render: (v) => <span className="font-mono font-semibold">{v}</span> },
              { title: 'Name', dataIndex: 'name' },
              { title: 'Description', dataIndex: 'description', render: (v) => v || '—' },
              { title: 'Status', dataIndex: 'isActive', render: (a) => <Tag color={a ? 'green' : 'default'}>{a ? 'ACTIVE' : 'INACTIVE'}</Tag> },
            ]}
          />
        )}

        {tab === 'attendance' && (
          <Table size="small" rowKey="id" dataSource={attendance} loading={loading} scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Date', dataIndex: 'date' },
              { title: 'Emp #', dataIndex: 'employeeNumber', render: (v) => <span className="font-mono">{v}</span> },
              { title: 'Employee', dataIndex: 'employeeName' },
              { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s.replace(/_/g, ' ').toUpperCase()}</Tag> },
              { title: 'Hours', dataIndex: 'workedHours', render: (v) => v ?? '—' },
            ]}
          />
        )}

        {tab === 'leave' && (
          <Table size="small" rowKey="id" dataSource={leaveRequests} loading={loading} scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Employee', dataIndex: 'employeeName' },
              { title: 'Type', dataIndex: 'leaveTypeName' },
              { title: 'From', dataIndex: 'fromDate' },
              { title: 'To', dataIndex: 'toDate' },
              { title: 'Days', dataIndex: 'numberOfDays', align: 'right' },
              { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s.toUpperCase()}</Tag> },
              {
                title: 'Action',
                render: (_, r) => r.status === 'submitted' ? (
                  <div className="flex gap-1.5">
                    <button onClick={async () => { await payrollApi.leaveRequests.approve(r.id); message.success('Leave approved'); loadAll(); }}
                      className="px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold">Approve</button>
                    <button onClick={async () => { await payrollApi.leaveRequests.reject(r.id); message.success('Leave rejected'); loadAll(); }}
                      className="px-2 py-1 rounded bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-semibold">Reject</button>
                  </div>
                ) : '—',
              },
            ]}
          />
        )}

        {tab === 'payroll' && (
          <div className="flex flex-col gap-6">
            <div>
              <h2 className="text-sm font-bold mb-2 text-slate-900 dark:text-white">Pay Periods</h2>
              <Table size="small" rowKey="id" dataSource={periods} loading={loading} pagination={{ pageSize: 5 }}
                columns={[
                  { title: 'Name', dataIndex: 'name', render: (v) => <span className="font-semibold">{v}</span> },
                  { title: 'Start', dataIndex: 'startDate' },
                  { title: 'End', dataIndex: 'endDate' },
                  { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s.toUpperCase()}</Tag> },
                  {
                    title: 'Action',
                    render: (_, r) => (
                      <button
                        onClick={async () => {
                          const res = await payrollApi.payPeriods.generatePayslips(r.id);
                          message.success(`Generated ${res.count} payslip(s)`);
                          loadAll();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold"
                      >
                        Generate Payslips
                      </button>
                    ),
                  },
                ]}
              />
            </div>

            <div>
              <h2 className="text-sm font-bold mb-2 text-slate-900 dark:text-white">Payslips & Statutory Deductions</h2>
              <Table size="small" rowKey="id" dataSource={payslips} loading={loading} scroll={{ x: 'max-content' }}
                columns={[
                  { title: 'Period', dataIndex: 'periodName' },
                  { title: 'Employee', render: (_, r) => `${r.employeeName} (${r.employeeNumber})` },
                  { title: 'LOP', dataIndex: 'lopDays', align: 'right' },
                  { title: 'Gross', dataIndex: 'totalEarningsPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                  { title: 'PF (Emp)', dataIndex: 'employeePfPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                  { title: 'ESI (Emp)', dataIndex: 'employeeEsiPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                  { title: 'PT', dataIndex: 'professionalTaxPaise', align: 'right', render: (v) => <AmountDisplay paise={Number(v || 0)} /> },
                  { title: 'Net Pay', dataIndex: 'netPayPaise', align: 'right', render: (v) => <span className="font-bold"><AmountDisplay paise={Number(v || 0)} /></span> },
                  { title: 'Status', dataIndex: 'status', render: (s: string) => <Tag color={STATUS_TAG[s] ?? 'default'}>{s.toUpperCase()}</Tag> },
                  {
                    title: 'Action',
                    render: (_, r) => r.status === 'draft' ? (
                      <button
                        onClick={async () => { await payrollApi.payslips.approve(r.id); message.success('Payslip approved & GL posted'); loadAll(); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold"
                      >
                        <CheckCircle2 className="w-3 h-3" /> Approve & Post GL
                      </button>
                    ) : r.status === 'processed' ? (
                      <button
                        onClick={async () => { await payrollApi.payslips.pay(r.id); message.success('Salary payout posted to Bank GL'); loadAll(); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-xs font-semibold"
                      >
                        <Banknote className="w-3 h-3" /> Mark Paid
                      </button>
                    ) : '—',
                  },
                ]}
              />
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <Modal title="Add Department" open={deptOpen} onCancel={() => setDeptOpen(false)} onOk={handleCreateDept} confirmLoading={saving}>
        <div className="flex flex-col gap-3 mt-3 text-xs">
          <input placeholder="Code (e.g. PROD)" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <input placeholder="Department Name" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <input placeholder="Description (optional)" value={deptForm.description} onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
      </Modal>

      <Modal title="Add Employee" open={empOpen} onCancel={() => setEmpOpen(false)} onOk={handleCreateEmp} confirmLoading={saving}>
        <div className="grid grid-cols-2 gap-3 mt-3 text-xs">
          <input placeholder="Employee # *" value={empForm.employeeNumber} onChange={(e) => setEmpForm({ ...empForm, employeeNumber: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <input type="date" value={empForm.dateOfJoining} onChange={(e) => setEmpForm({ ...empForm, dateOfJoining: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <input placeholder="First Name *" value={empForm.firstName} onChange={(e) => setEmpForm({ ...empForm, firstName: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <input placeholder="Last Name *" value={empForm.lastName} onChange={(e) => setEmpForm({ ...empForm, lastName: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <input placeholder="Designation" value={empForm.designation} onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <select value={empForm.departmentId} onChange={(e) => setEmpForm({ ...empForm, departmentId: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
            <option value="">— Department —</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <input type="number" placeholder="Monthly Base Salary (INR) *" value={empForm.baseSalaryRupees} onChange={(e) => setEmpForm({ ...empForm, baseSalaryRupees: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <input placeholder="Email (optional)" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
      </Modal>

      <Modal title="Mark Attendance" open={attOpen} onCancel={() => setAttOpen(false)} onOk={handleMarkAttendance} confirmLoading={saving}>
        <div className="flex flex-col gap-3 mt-3 text-xs">
          <select value={attForm.employeeId} onChange={(e) => setAttForm({ ...attForm, employeeId: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
            <option value="">— Select Employee —</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName} ({e.employeeNumber})</option>)}
          </select>
          <input type="date" value={attForm.date} onChange={(e) => setAttForm({ ...attForm, date: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <select value={attForm.status} onChange={(e) => setAttForm({ ...attForm, status: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
            <option value="present">Present</option>
            <option value="absent">Absent</option>
            <option value="half_day">Half Day</option>
            <option value="leave">Leave</option>
            <option value="holiday">Holiday</option>
            <option value="week_off">Week Off</option>
          </select>
        </div>
      </Modal>

      <Modal title="Apply Leave Request" open={leaveOpen} onCancel={() => setLeaveOpen(false)} onOk={handleCreateLeave} confirmLoading={saving}>
        <div className="flex flex-col gap-3 mt-3 text-xs">
          <select value={leaveForm.employeeId} onChange={(e) => setLeaveForm({ ...leaveForm, employeeId: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
            <option value="">— Select Employee —</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName}</option>)}
          </select>
          <select value={leaveForm.leaveTypeId} onChange={(e) => setLeaveForm({ ...leaveForm, leaveTypeId: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
            <option value="">— Select Leave Type —</option>
            {leaveTypes.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.code})</option>)}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input type="date" value={leaveForm.fromDate} onChange={(e) => setLeaveForm({ ...leaveForm, fromDate: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            <input type="date" value={leaveForm.toDate} onChange={(e) => setLeaveForm({ ...leaveForm, toDate: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            <input type="number" step="0.5" min="0.5" placeholder="Days" value={leaveForm.numberOfDays} onChange={(e) => setLeaveForm({ ...leaveForm, numberOfDays: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
          <input placeholder="Reason" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
      </Modal>

      <Modal title="New Pay Period" open={periodOpen} onCancel={() => setPeriodOpen(false)} onOk={handleCreatePeriod} confirmLoading={saving}>
        <div className="flex flex-col gap-3 mt-3 text-xs">
          <input placeholder="Period Name (e.g. December 2026)" value={periodForm.name} onChange={(e) => setPeriodForm({ ...periodForm, name: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <div className="grid grid-cols-2 gap-3">
            <input type="date" value={periodForm.startDate} onChange={(e) => setPeriodForm({ ...periodForm, startDate: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
            <input type="date" value={periodForm.endDate} onChange={(e) => setPeriodForm({ ...periodForm, endDate: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default PayrollPage;
