import { create } from 'zustand';

export interface PortalUser {
  id: string;
  companyId: string;
  partyType: 'supplier' | 'customer';
  partyId: string;
  email: string;
  fullName: string;
}

export interface PortalCompany {
  id: string;
  name: string;
  legalName: string | null;
  gstin: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  phone: string | null;
  email: string | null;
}

export interface PortalParty {
  id: string;
  code: string;
  name: string;
  gstin: string | null;
  email: string | null;
  phone: string | null;
  creditLimitPaise: number;
  paymentTermsDays: number;
}

interface PortalAuthState {
  accessToken: string | null;
  user: PortalUser | null;
  company: PortalCompany | null;
  party: PortalParty | null;
  isLoading: boolean;
  setSession: (data: { accessToken: string; user: PortalUser; company: PortalCompany | null; party: PortalParty | null }) => void;
  clearSession: () => void;
  setLoading: (v: boolean) => void;
}

export const usePortalAuthStore = create<PortalAuthState>((set) => ({
  accessToken: null,
  user: null,
  company: null,
  party: null,
  isLoading: true,
  setSession: ({ accessToken, user, company, party }) =>
    set({ accessToken, user, company, party, isLoading: false }),
  clearSession: () =>
    set({ accessToken: null, user: null, company: null, party: null, isLoading: false }),
  setLoading: (isLoading) => set({ isLoading }),
}));
