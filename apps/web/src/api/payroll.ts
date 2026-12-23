import { api } from './client';

export const payrollApi = {
  departments: {
    list: () => api.get('/payroll/departments').then((r) => r.data.data as any[]),
    create: (body: Record<string, unknown>) => api.post('/payroll/departments', body).then((r) => r.data),
  },
  employees: {
    list: () => api.get('/payroll/employees').then((r) => r.data.data as any[]),
    create: (body: Record<string, unknown>) => api.post('/payroll/employees', body).then((r) => r.data),
    update: (id: string, body: Record<string, unknown>) => api.patch(`/payroll/employees/${id}`, body).then((r) => r.data),
  },
  attendance: {
    list: (params?: { from?: string; to?: string; employeeId?: string }) =>
      api.get('/payroll/attendance', { params }).then((r) => r.data.data as any[]),
    upsert: (body: Record<string, unknown>) => api.post('/payroll/attendance', body).then((r) => r.data),
  },
  leaveTypes: {
    list: () => api.get('/payroll/leave-types').then((r) => r.data.data as any[]),
    create: (body: Record<string, unknown>) => api.post('/payroll/leave-types', body).then((r) => r.data),
  },
  leaveRequests: {
    list: () => api.get('/payroll/leave-requests').then((r) => r.data.data as any[]),
    create: (body: Record<string, unknown>) => api.post('/payroll/leave-requests', body).then((r) => r.data),
    approve: (id: string) => api.post(`/payroll/leave-requests/${id}/approve`, {}).then((r) => r.data),
    reject: (id: string, reason?: string) => api.post(`/payroll/leave-requests/${id}/reject`, { reason }).then((r) => r.data),
  },
  payPeriods: {
    list: () => api.get('/payroll/pay-periods').then((r) => r.data.data as any[]),
    create: (body: Record<string, unknown>) => api.post('/payroll/pay-periods', body).then((r) => r.data),
    generatePayslips: (id: string, body?: Record<string, unknown>) =>
      api.post(`/payroll/pay-periods/${id}/generate-payslips`, body ?? {}).then((r) => r.data),
  },
  payslips: {
    list: (payPeriodId?: string) =>
      api.get('/payroll/payslips', { params: payPeriodId ? { payPeriodId } : undefined }).then((r) => r.data.data as any[]),
    approve: (id: string) => api.post(`/payroll/payslips/${id}/approve`, {}).then((r) => r.data),
    pay: (id: string) => api.post(`/payroll/payslips/${id}/pay`, {}).then((r) => r.data),
  },
};

export const fixedAssetsApi = {
  categories: {
    list: () => api.get('/fixed-assets/categories').then((r) => r.data.data as any[]),
    create: (body: Record<string, unknown>) => api.post('/fixed-assets/categories', body).then((r) => r.data),
  },
  assets: {
    list: () => api.get('/fixed-assets/assets').then((r) => r.data.data as any[]),
    get: (id: string) => api.get(`/fixed-assets/assets/${id}`).then((r) => r.data),
    create: (body: Record<string, unknown>) => api.post('/fixed-assets/assets', body).then((r) => r.data),
    dispose: (id: string, body: Record<string, unknown>) => api.post(`/fixed-assets/assets/${id}/dispose`, body).then((r) => r.data),
  },
  depreciation: {
    schedules: () => api.get('/fixed-assets/depreciation-schedules').then((r) => r.data.data as any[]),
    run: (body: { periodStart: string; periodEnd: string; assetId?: string }) =>
      api.post('/fixed-assets/depreciation/run', body).then((r) => r.data),
  },
};
