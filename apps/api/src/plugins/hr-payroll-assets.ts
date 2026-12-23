import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import type { PostingTemplateFn, RawJournalLine } from '../services/posting-engine.js';
import { StatusEngine } from '../services/status-engine.js';

/**
 * Registers posting templates & status transitions for HR/Payroll & Fixed Assets
 * without mutating core posting-templates.ts or status-engine.ts.
 */

const payrollPayslipTemplate: PostingTemplateFn = (ctx, _accountMap) => {
  const h = ctx.header as Record<string, any>;
  const proratedGross = Number(h.proratedGrossPaise || 0);
  const empPf = Number(h.employeePfPaise || 0);
  const erPf = Number(h.employerPfPaise || 0);
  const empEsi = Number(h.employeeEsiPaise || 0);
  const erEsi = Number(h.employerEsiPaise || 0);
  const pt = Number(h.professionalTaxPaise || 0);
  const tds = Number(h.tdsPaise || 0);
  const netPay = Number(h.netPayPaise || 0);
  const tdsAccountId = h.tdsAccountId as string | undefined;

  const lines: RawJournalLine[] = [];
  if (proratedGross > 0) {
    lines.push({ accountCategory: 'salary_expense', debitPaise: proratedGross, creditPaise: 0, narration: `Gross Salary (${ctx.documentNumber})` });
  }
  if (erPf > 0) {
    lines.push({ accountCategory: 'pf_employer_contribution', debitPaise: erPf, creditPaise: 0, narration: `Employer PF (${ctx.documentNumber})` });
  }
  if (erEsi > 0) {
    lines.push({ accountCategory: 'esi_employer_contribution', debitPaise: erEsi, creditPaise: 0, narration: `Employer ESI (${ctx.documentNumber})` });
  }
  if (netPay > 0) {
    lines.push({ accountCategory: 'salary_payable', debitPaise: 0, creditPaise: netPay, narration: `Net Salary Payable (${ctx.documentNumber})` });
  }
  if (empPf + erPf > 0) {
    lines.push({ accountCategory: 'pf_payable', debitPaise: 0, creditPaise: empPf + erPf, narration: `PF Payable (${ctx.documentNumber})` });
  }
  if (empEsi + erEsi > 0) {
    lines.push({ accountCategory: 'esi_payable', debitPaise: 0, creditPaise: empEsi + erEsi, narration: `ESI Payable (${ctx.documentNumber})` });
  }
  if (pt > 0) {
    lines.push({ accountCategory: 'professional_tax_payable', debitPaise: 0, creditPaise: pt, narration: `PT Payable (${ctx.documentNumber})` });
  }
  if (tds > 0) {
    lines.push({
      accountId: tdsAccountId,
      debitPaise: 0,
      creditPaise: tds,
      narration: `Salary TDS Payable (${ctx.documentNumber})`,
    });
  }
  return lines;
};

const payrollPaymentTemplate: PostingTemplateFn = (ctx, _accountMap) => {
  const netPay = Number((ctx.header as any).netPayPaise || 0);
  if (netPay <= 0) return [];
  return [
    { accountCategory: 'salary_payable', debitPaise: netPay, creditPaise: 0, narration: `Salary Payout (${ctx.documentNumber})` },
    { accountCategory: 'bank', debitPaise: 0, creditPaise: netPay, narration: `Salary Bank Transfer (${ctx.documentNumber})` },
  ];
};

const fixedAssetCapitalizeTemplate: PostingTemplateFn = (ctx, _accountMap) => {
  const h = ctx.header as Record<string, any>;
  const cost = Number(h.originalCostPaise || 0);
  if (cost <= 0) return [];
  return [
    { accountId: h.assetCoaAccountId as string, debitPaise: cost, creditPaise: 0, narration: `Capitalize Asset (${ctx.documentNumber})` },
    {
      accountCategory: (h.creditCategory as any) || 'bank',
      accountId: h.creditAccountId as string | undefined,
      debitPaise: 0,
      creditPaise: cost,
      narration: `Asset Acquisition (${ctx.documentNumber})`,
    },
  ];
};

const fixedAssetDepreciationTemplate: PostingTemplateFn = (ctx, _accountMap) => {
  const h = ctx.header as Record<string, any>;
  const amount = Number(h.depreciationAmountPaise || 0);
  if (amount <= 0) return [];
  return [
    { accountId: h.depnExpenseCoaAccountId as string, debitPaise: amount, creditPaise: 0, narration: `Depreciation Expense (${ctx.documentNumber})` },
    { accountId: h.accumDepnCoaAccountId as string, debitPaise: 0, creditPaise: amount, narration: `Accumulated Depreciation (${ctx.documentNumber})` },
  ];
};

const fixedAssetDisposalTemplate: PostingTemplateFn = (ctx, _accountMap) => {
  const h = ctx.header as Record<string, any>;
  const cost = Number(h.originalCostPaise || 0);
  const accum = Number(h.accumulatedDepreciationPaise || 0);
  const proceeds = Number(h.disposalAmountPaise || 0);
  const bookValue = cost - accum;
  const gainOrLoss = proceeds - bookValue;

  const lines: RawJournalLine[] = [];
  if (accum > 0) {
    lines.push({ accountId: h.accumDepnCoaAccountId as string, debitPaise: accum, creditPaise: 0, narration: `Reverse Accum. Depn (${ctx.documentNumber})` });
  }
  if (proceeds > 0) {
    lines.push({ accountCategory: 'bank', debitPaise: proceeds, creditPaise: 0, narration: `Disposal Proceeds (${ctx.documentNumber})` });
  }
  if (gainOrLoss < 0) {
    lines.push({ accountId: h.lossAccountId as string, debitPaise: Math.abs(gainOrLoss), creditPaise: 0, narration: `Loss on Disposal (${ctx.documentNumber})` });
  }
  if (cost > 0) {
    lines.push({ accountId: h.assetCoaAccountId as string, debitPaise: 0, creditPaise: cost, narration: `Derecognize Asset (${ctx.documentNumber})` });
  }
  if (gainOrLoss > 0) {
    lines.push({ accountId: h.gainAccountId as string, debitPaise: 0, creditPaise: gainOrLoss, narration: `Gain on Disposal (${ctx.documentNumber})` });
  }
  return lines;
};

export default fp(async (app: FastifyInstance) => {
  app.postingEngine.register('payroll.payslip', payrollPayslipTemplate);
  app.postingEngine.register('payroll.payment', payrollPaymentTemplate);
  app.postingEngine.register('fixed_asset.capitalize', fixedAssetCapitalizeTemplate);
  app.postingEngine.register('fixed_asset.depreciation', fixedAssetDepreciationTemplate);
  app.postingEngine.register('fixed_asset.disposal', fixedAssetDisposalTemplate);

  StatusEngine.register('hr.leave_request', {
    draft: ['submitted', 'cancelled'],
    submitted: ['approved', 'rejected', 'cancelled'],
    approved: ['cancelled'],
    rejected: ['draft'],
    cancelled: [],
  });
});
