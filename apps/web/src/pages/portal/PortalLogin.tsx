import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Lock, Mail, ArrowRight, Sun, Moon, ShieldCheck } from 'lucide-react';
import { portalClient } from '../../api/portal';
import { usePortalAuthStore } from '../../store/portalAuth';
import { useThemeStore } from '../../store/theme';

interface CompanyChoice {
  id: string;
  name: string;
  partyType: 'supplier' | 'customer';
}

export function PortalLoginPage() {
  const navigate = useNavigate();
  const setSession = usePortalAuthStore((s) => s.setSession);
  const { isDark, toggle: toggleTheme } = useThemeStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [companies, setCompanies] = useState<CompanyChoice[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent, companyOverride?: string) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const data = await portalClient.auth.login({
        email: email.trim(),
        password,
        companyId: companyOverride || selectedCompanyId || undefined,
      });
      setSession(data);
      if (data.user.partyType === 'supplier') {
        navigate('/portal/supplier', { replace: true });
      } else {
        navigate('/portal/customer', { replace: true });
      }
    } catch (err: any) {
      if (err?.response?.status === 409 && err?.response?.data?.error === 'company_selection_required') {
        setCompanies(err.response.data.companies || []);
        setError('Your email is linked to multiple companies. Please choose one below.');
      } else {
        setError(err?.response?.data?.error ?? 'Invalid email or password');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/40 to-slate-100 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950/30 flex flex-col justify-center items-center p-4 transition-colors">
      {/* Top right theme switcher */}
      <button
        onClick={toggleTheme}
        aria-label="Toggle theme"
        className="fixed top-4 right-4 p-2.5 rounded-xl bg-white/80 dark:bg-slate-900/80 backdrop-blur border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors"
      >
        {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      <div className="w-full max-w-md bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-3 rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-500/25">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              Kairo Partner Portal
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Vendor & Customer Self-Service Access
            </p>
          </div>
        </div>

        <div className="mb-6 flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Isolated external session — strictly scoped to your account records.</span>
        </div>

        {error && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-medium">
            {error}
          </div>
        )}

        <form onSubmit={(e) => handleSubmit(e)} className="flex flex-col gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => { setEmail(e.target.value); setCompanies([]); setSelectedCompanyId(''); }}
                placeholder="partner@company.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
              />
            </div>
          </div>

          {companies.length > 0 && (
            <div className="flex flex-col gap-2 pt-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Select Company
              </label>
              {companies.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={(e) => {
                    setSelectedCompanyId(c.id);
                    handleSubmit(e as any, c.id);
                  }}
                  className="flex items-center justify-between px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-indigo-500 dark:hover:border-indigo-400 text-left transition-colors"
                >
                  <span className="text-sm font-medium text-slate-900 dark:text-white">{c.name}</span>
                  <span className="text-[11px] uppercase font-semibold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                    {c.partyType}
                  </span>
                </button>
              ))}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="mt-2 w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
          >
            {loading ? 'Signing in...' : 'Sign In to Portal'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Internal staff?</span>
          <button
            onClick={() => navigate('/login')}
            className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            Go to ERP Login →
          </button>
        </div>
      </div>
    </div>
  );
}
