import { useNavigate } from 'react-router-dom';
import { Printer, FileText, ArrowRight, CheckCircle2, Building2 } from 'lucide-react';
import { usePlantStore } from '../../store/plant';

const PRINT_TEMPLATES = [
  { key: 'purchase_order', label: 'Purchase Order (PO)', module: 'Purchase', route: '/purchase/orders', docType: 'purchase_order' },
  { key: 'purchase_requisition', label: 'Purchase Requisition (PR)', module: 'Purchase', route: '/purchase/requisitions', docType: 'purchase_requisition' },
  { key: 'grn', label: 'Goods Receipt Note (GRN)', module: 'Purchase', route: '/purchase/grn', docType: 'grn' },
  { key: 'purchase_invoice', label: 'Purchase Invoice / Bill', module: 'Purchase', route: '/purchase/invoices', docType: 'purchase_invoice' },
  { key: 'quotation', label: 'Sales Quotation', module: 'Sales', route: '/sales/quotations', docType: 'quotation' },
  { key: 'sales_order', label: 'Sales Order (SO)', module: 'Sales', route: '/sales/orders', docType: 'sales_order' },
  { key: 'sales_invoice', label: 'Sales Tax Invoice', module: 'Sales', route: '/sales/invoices', docType: 'sales_invoice' },
];

export function PrintTemplatesPage() {
  const navigate = useNavigate();
  const { company, plant } = usePlantStore();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <Printer className="w-5 h-5 text-indigo-500" />
          Print Templates
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Standard printable layouts wired to the Kairo Print Engine (`/print/:docType/:id`). Use the Print action inside any document screen to generate a PDF or print copy.
        </p>
      </div>

      {/* Company Letterhead Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Active Letterhead Header
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                {company?.name ?? 'No company selected'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Plant: {plant?.name ?? 'All Plants'} · Managed in Company Settings
              </div>
            </div>
          </div>
          <button
            onClick={() => navigate('/settings/company')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
          >
            Edit Company Header <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Templates Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {PRINT_TEMPLATES.map((tpl) => (
          <div
            key={tpl.key}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {tpl.label}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                  <span>{tpl.module}</span>
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-3 h-3" /> Active
                  </span>
                  <code className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    /print/{tpl.docType}/:id
                  </code>
                </div>
              </div>
            </div>
            <button
              onClick={() => navigate(tpl.route)}
              className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Open <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>

      <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
        Custom drag-and-drop template editing and per-tenant PDF branding storage are not yet backed by a database table. All listed standard layouts are live and print directly via browser print / Save as PDF.
      </div>
    </div>
  );
}
