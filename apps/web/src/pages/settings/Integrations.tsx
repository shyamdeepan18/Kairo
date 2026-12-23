import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plug, CheckCircle2, Clock, AlertCircle, ArrowRight, RefreshCw, Server, Landmark, Sliders, FileCheck2, Users, Sparkles } from 'lucide-react';
import { api } from '../../api/client';

interface HealthState {
  loading: boolean;
  ok: boolean;
  latencyMs: number | null;
  timestamp: string | null;
}

export function IntegrationsPage() {
  const navigate = useNavigate();
  const [health, setHealth] = useState<HealthState>({ loading: true, ok: false, latencyMs: null, timestamp: null });

  const checkHealth = async () => {
    setHealth((prev) => ({ ...prev, loading: true }));
    const start = performance.now();
    try {
      const res = await api.get('/health');
      const latencyMs = Math.round(performance.now() - start);
      setHealth({ loading: false, ok: res.data?.status === 'ok', latencyMs, timestamp: res.data?.ts ?? null });
    } catch {
      setHealth({ loading: false, ok: false, latencyMs: null, timestamp: null });
    }
  };

  useEffect(() => { checkHealth(); }, []);

  const connectors = [
    {
      name: 'Bank Statement Feeds & Reconciliation',
      description: 'Import and auto-match HDFC, ICICI, and SBI bank statements against GL entries.',
      status: 'active' as const,
      icon: Landmark,
      actionLabel: 'Open Bank Reconciliation',
      route: '/accounting/bank-reconciliation',
    },
    {
      name: 'Dynamic Custom Fields Engine (L2)',
      description: 'Extend PO, GRN, Bill, SO, and DC documents with tenant-defined JSONB fields.',
      status: 'active' as const,
      icon: Sliders,
      actionLabel: 'Configure Custom Fields',
      route: '/settings/custom-fields',
    },
    {
      name: 'Direct E-Way Bill & E-Invoice GSP API (GAP 9)',
      description: 'One-click IRN, signed QR code, and E-Way Bill generation via certified NIC/GSP providers.',
      status: 'planned' as const,
      icon: FileCheck2,
    },
    {
      name: 'Vendor & Customer Self-Service Portal (GAP 11)',
      description: 'Isolated external portal for suppliers (POs, ASNs, invoices, payments, ledger) and customers (orders, dispatches, printable invoices, payment claims, ledger).',
      status: 'active' as const,
      icon: Users,
      actionLabel: 'Manage Portal Users',
      route: '/settings/portal-users',
    },
    {
      name: 'AI Invoice OCR & Anomaly Detection (GAP 13)',
      description: 'Automated PDF vendor bill parsing, 3-way PO matching, and pre-posting ledger anomaly checks.',
      status: 'planned' as const,
      icon: Sparkles,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Plug className="w-5 h-5 text-indigo-500" />
            Integrations & Connectivity
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live backend connectivity check, active internal connectors, and Phase 3 external integration roadmap.
          </p>
        </div>
        <button
          onClick={checkHealth}
          disabled={health.loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${health.loading ? 'animate-spin' : ''}`} />
          Re-check API
        </button>
      </div>

      {/* Live API Gateway Health */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3">
          <div className={`p-2.5 rounded-xl ${health.ok ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400' : 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'}`}>
            <Server className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              Kairo REST API Gateway (`/api/health`)
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {health.loading
                ? 'Checking live endpoint...'
                : health.ok
                  ? `Connected · ${health.latencyMs}ms latency${health.timestamp ? ` · Server time ${new Date(health.timestamp).toLocaleTimeString()}` : ''}`
                  : 'Unable to reach API health endpoint.'}
            </div>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
            health.loading
              ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              : health.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
          }`}
        >
          {health.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
          {health.loading ? 'Checking' : health.ok ? 'Healthy' : 'Offline'}
        </span>
      </div>

      {/* Connectors List */}
      <div className="grid grid-cols-1 gap-3">
        {connectors.map((c) => {
          const Icon = c.icon;
          return (
            <div
              key={c.name}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-4 flex-wrap"
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">{c.name}</span>
                    {c.status === 'active' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        <CheckCircle2 className="w-3 h-3" /> Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                        <Clock className="w-3 h-3" /> Phase 3 Planned
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{c.description}</p>
                </div>
              </div>
              {c.route && (
                <button
                  onClick={() => navigate(c.route!)}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  {c.actionLabel} <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
