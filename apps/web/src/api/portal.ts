import axios from 'axios';
import { api } from './client';
import { usePortalAuthStore, type PortalCompany, type PortalParty, type PortalUser } from '../store/portalAuth';

/**
 * Isolated axios client for the external Vendor & Customer Self-Service Portal.
 * Never shares tokens or cookies with internal ERP `api`.
 */
export const portalHttp = axios.create({
  baseURL: '/api/portal',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

portalHttp.interceptors.request.use((config) => {
  const token = usePortalAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let isRefreshing = false;
let queue: Array<{ resolve: (t: string) => void; reject: (e: unknown) => void }> = [];

portalHttp.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    const isAuthEndpoint =
      original?.url?.includes('/auth/login') ||
      original?.url?.includes('/auth/refresh') ||
      original?.url?.includes('/auth/logout');

    if (error.response?.status !== 401 || original?._retry || isAuthEndpoint) {
      return Promise.reject(error);
    }

    if (isRefreshing) {
      return new Promise<string>((resolve, reject) => queue.push({ resolve, reject })).then((t) => {
        original.headers.Authorization = `Bearer ${t}`;
        return portalHttp(original);
      });
    }

    original._retry = true;
    isRefreshing = true;

    try {
      const res = await portalHttp.post<{
        accessToken: string;
        user: PortalUser;
        company: PortalCompany | null;
        party: PortalParty | null;
      }>('/auth/refresh');
      usePortalAuthStore.getState().setSession(res.data);
      queue.splice(0).forEach((p) => p.resolve(res.data.accessToken));
      original.headers.Authorization = `Bearer ${res.data.accessToken}`;
      return portalHttp(original);
    } catch (refreshErr) {
      queue.splice(0).forEach((p) => p.reject(refreshErr));
      usePortalAuthStore.getState().clearSession();
      if (window.location.pathname !== '/portal/login') {
        window.location.href = '/portal/login';
      }
      return Promise.reject(refreshErr);
    } finally {
      isRefreshing = false;
    }
  }
);

export const portalClient = {
  auth: {
    login: (payload: { email: string; password: string; companyId?: string }) =>
      portalHttp.post('/auth/login', payload).then((r) => r.data),
    refresh: () => portalHttp.post('/auth/refresh').then((r) => r.data),
    logout: () => portalHttp.post('/auth/logout').then((r) => r.data),
    me: () => portalHttp.get('/auth/me').then((r) => r.data),
  },
  supplier: {
    dashboard: () => portalHttp.get('/supplier/dashboard').then((r) => r.data),
    purchaseOrders: () => portalHttp.get('/supplier/purchase-orders').then((r) => r.data.data as any[]),
    purchaseOrderDetail: (id: string) => portalHttp.get(`/supplier/purchase-orders/${id}`).then((r) => r.data),
    asns: () => portalHttp.get('/supplier/asns').then((r) => r.data.data as any[]),
    createAsn: (body: Record<string, unknown>) => portalHttp.post('/supplier/asns', body).then((r) => r.data),
    invoices: () => portalHttp.get('/supplier/invoices').then((r) => r.data.data as any[]),
    invoiceSubmissions: () => portalHttp.get('/supplier/invoice-submissions').then((r) => r.data.data as any[]),
    createInvoiceSubmission: (body: Record<string, unknown>) =>
      portalHttp.post('/supplier/invoice-submissions', body).then((r) => r.data),
    payments: () => portalHttp.get('/supplier/payments').then((r) => r.data.data as any[]),
    statement: () => portalHttp.get('/supplier/statement').then((r) => r.data),
  },
  customer: {
    dashboard: () => portalHttp.get('/customer/dashboard').then((r) => r.data),
    orders: () => portalHttp.get('/customer/orders').then((r) => r.data.data as any[]),
    deliveries: () => portalHttp.get('/customer/deliveries').then((r) => r.data.data as any[]),
    deliveryDetail: (id: string) => portalHttp.get(`/customer/deliveries/${id}`).then((r) => r.data),
    invoices: () => portalHttp.get('/customer/invoices').then((r) => r.data.data as any[]),
    invoiceDetail: (id: string) => portalHttp.get(`/customer/invoices/${id}`).then((r) => r.data),
    receipts: () => portalHttp.get('/customer/receipts').then((r) => r.data.data as any[]),
    paymentClaims: () => portalHttp.get('/customer/payment-claims').then((r) => r.data.data as any[]),
    createPaymentClaim: (body: Record<string, unknown>) =>
      portalHttp.post('/customer/payment-claims', body).then((r) => r.data),
    statement: () => portalHttp.get('/customer/statement').then((r) => r.data),
  },
};

/** Internal ERP staff API client for managing portal users & reviewing submissions. */
export const portalAdminApi = {
  users: {
    list: () => api.get('/portal/admin/users').then((r) => r.data.data as any[]),
    create: (body: {
      partyType: 'supplier' | 'customer';
      partyId: string;
      email: string;
      fullName: string;
      phone?: string;
      password: string;
    }) => api.post('/portal/admin/users', body).then((r) => r.data),
    update: (id: string, body: { fullName?: string; phone?: string | null; isActive?: boolean; password?: string }) =>
      api.patch(`/portal/admin/users/${id}`, body).then((r) => r.data),
    remove: (id: string) => api.delete(`/portal/admin/users/${id}`).then((r) => r.data),
  },
  asns: {
    list: () => api.get('/portal/admin/asns').then((r) => r.data.data as any[]),
    review: (id: string, status: 'acknowledged' | 'received' | 'rejected', reviewRemarks?: string) =>
      api.post(`/portal/admin/asns/${id}/review`, { status, reviewRemarks }).then((r) => r.data),
  },
  invoiceSubmissions: {
    list: () => api.get('/portal/admin/invoice-submissions').then((r) => r.data.data as any[]),
    review: (id: string, status: 'accepted' | 'rejected', reviewRemarks?: string) =>
      api.post(`/portal/admin/invoice-submissions/${id}/review`, { status, reviewRemarks }).then((r) => r.data),
  },
  paymentClaims: {
    list: () => api.get('/portal/admin/payment-claims').then((r) => r.data.data as any[]),
    review: (id: string, status: 'verified' | 'rejected', reviewRemarks?: string) =>
      api.post(`/portal/admin/payment-claims/${id}/review`, { status, reviewRemarks }).then((r) => r.data),
  },
};
