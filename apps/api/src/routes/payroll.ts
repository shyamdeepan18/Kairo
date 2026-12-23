import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  db,
  departments,
  employees,
  attendanceLogs,
  leaveTypes,
  leaveRequests,
  leaveBalances,
  salaryComponents,
  employeeSalaryStructures,
  payPeriods,
  payslips,
  payslipLines,
  chartOfAccounts,
  plants,
} from '@erp/db';
import { authorize } from '../middleware/authorize.js';
import { resolveTenantContext, tenant } from '../middleware/tenant-context.js';
import { byTenantId, inTenant } from '../db/tenant-query.js';
import { stripServerOwned } from '../db/dto.js';
import { assertOwned } from '../db/fk-ownership.js';
import { fiscalPeriod } from '../services/posting-engine.js';

const departmentSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(255),
  description: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
}).strict();

const employeeSchema = z.object({
  employeeNumber: z.string().min(1).max(50),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email().optional().nullable(),
  phone: z.string().max(20).optional().nullable(),
  designation: z.string().max(100).optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  plantId: z.string().uuid().optional().nullable(),
  dateOfJoining: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  baseSalaryPaise: z.number().int().min(0),
  pan: z.string().max(10).optional().nullable(),
  uanNumber: z.string().max(22).optional().nullable(),
  esiNumber: z.string().max(17).optional().nullable(),
  pfNumber: z.string().max(30).optional().nullable(),
  bankAccountName: z.string().max(255).optional().nullable(),
  bankAccountNumber: z.string().max(50).optional().nullable(),
  ifscCode: z.string().max(20).optional().nullable(),
  bankName: z.string().max(255).optional().nullable(),
  isActive: z.boolean().optional(),
}).strict();

const attendanceUpsertSchema = z.object({
  employeeId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['present', 'absent', 'half_day', 'leave', 'holiday', 'week_off']),
  workedHours: z.number().min(0).max(24).optional().nullable(),
  remarks: z.string().optional().nullable(),
}).strict();

const leaveTypeSchema = z.object({
  code: z.string().min(1).max(10),
  name: z.string().min(1).max(100),
  annualQuota: z.number().int().min(0).default(12),
  isCarryForward: z.boolean().default(false),
  maxCarryForward: z.number().int().min(0).default(0),
  isPaidLeave: z.boolean().default(true),
}).strict();

const leaveRequestSchema = z.object({
  employeeId: z.string().uuid(),
  leaveTypeId: z.string().uuid(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  numberOfDays: z.number().positive(),
  reason: z.string().optional().nullable(),
}).strict();

const salaryComponentSchema = z.object({
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(100),
  type: z.enum(['earning', 'deduction']),
  accountId: z.string().uuid(),
}).strict();

const salaryStructureSchema = z.object({
  lines: z.array(z.object({
    componentId: z.string().uuid(),
    amountPaise: z.number().int().min(0),
  })).min(1),
}).strict();

const payPeriodSchema = z.object({
  name: z.string().min(1).max(100),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
}).strict();

const generateSchema = z.object({
  applyPf: z.boolean().default(true),
  applyEsi: z.boolean().default(true),
  applyPt: z.boolean().default(true),
  tdsPaiseByEmployee: z.record(z.string().uuid(), z.number().int().min(0)).optional(),
}).optional();

function daysInclusive(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00`).getTime();
  const e = new Date(`${end}T00:00:00`).getTime();
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

export default async function payrollRoutes(app: FastifyInstance) {
  const baseAuth = [app.authenticate, resolveTenantContext];

  // ── Departments ────────────────────────────────────────────────────────────
  app.get('/departments', { preHandler: [...baseAuth, authorize('hr.department.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db.select().from(departments).where(inTenant(departments, companyId)).orderBy(asc(departments.code));
    return { data: rows };
  });

  app.post('/departments', { preHandler: [...baseAuth, authorize('hr.department.manage')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = departmentSchema.safeParse(stripServerOwned(request.body));
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid department data', issues: parsed.error.issues });
    const [row] = await db.insert(departments).values({
      ...parsed.data,
      companyId,
      createdBy: request.user.id,
      updatedBy: request.user.id,
    }).returning();
    return reply.code(201).send(row);
  });

  // ── Employees ──────────────────────────────────────────────────────────────
  app.get('/employees', { preHandler: [...baseAuth, authorize('payroll.employee.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db
      .select({
        id: employees.id,
        employeeNumber: employees.employeeNumber,
        firstName: employees.firstName,
        lastName: employees.lastName,
        email: employees.email,
        phone: employees.phone,
        designation: employees.designation,
        departmentId: employees.departmentId,
        departmentName: departments.name,
        plantId: employees.plantId,
        dateOfJoining: employees.dateOfJoining,
        baseSalaryPaise: employees.baseSalaryPaise,
        pan: employees.pan,
        uanNumber: employees.uanNumber,
        esiNumber: employees.esiNumber,
        pfNumber: employees.pfNumber,
        isActive: employees.isActive,
      })
      .from(employees)
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .where(inTenant(employees, companyId))
      .orderBy(asc(employees.employeeNumber));
    return { data: rows };
  });

  app.post('/employees', { preHandler: [...baseAuth, authorize('payroll.employee.manage')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = employeeSchema.safeParse(stripServerOwned(request.body));
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid employee data', issues: parsed.error.issues });
    await assertOwned(departments, parsed.data.departmentId, companyId, 'Department');
    await assertOwned(plants, parsed.data.plantId, companyId, 'Plant');
    const [row] = await db.insert(employees).values({ ...parsed.data, companyId }).returning();
    return reply.code(201).send(row);
  });

  app.patch('/employees/:id', { preHandler: [...baseAuth, authorize('payroll.employee.manage')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const parsed = employeeSchema.partial().safeParse(stripServerOwned(request.body));
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid employee update', issues: parsed.error.issues });
    await assertOwned(departments, parsed.data.departmentId, companyId, 'Department');
    await assertOwned(plants, parsed.data.plantId, companyId, 'Plant');
    const [row] = await db
      .update(employees)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(byTenantId(employees, id, companyId))
      .returning();
    if (!row) return reply.code(404).send({ error: 'Employee not found' });
    return reply.send(row);
  });

  // ── Attendance ─────────────────────────────────────────────────────────────
  app.get('/attendance', { preHandler: [...baseAuth, authorize('hr.attendance.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const q = request.query as { from?: string; to?: string; employeeId?: string };
    const conds = [eq(attendanceLogs.companyId, companyId)];
    if (q.employeeId) conds.push(eq(attendanceLogs.employeeId, q.employeeId));
    if (q.from) conds.push(gte(attendanceLogs.date, q.from));
    if (q.to) conds.push(lte(attendanceLogs.date, q.to));
    const rows = await db
      .select({
        id: attendanceLogs.id,
        employeeId: attendanceLogs.employeeId,
        employeeNumber: employees.employeeNumber,
        employeeName: sql<string>`${employees.firstName} || ' ' || ${employees.lastName}`,
        date: attendanceLogs.date,
        status: attendanceLogs.status,
        workedHours: attendanceLogs.workedHours,
        remarks: attendanceLogs.remarks,
      })
      .from(attendanceLogs)
      .innerJoin(employees, eq(attendanceLogs.employeeId, employees.id))
      .where(and(...conds))
      .orderBy(desc(attendanceLogs.date), asc(employees.employeeNumber))
      .limit(500);
    return { data: rows };
  });

  app.post('/attendance', { preHandler: [...baseAuth, authorize('hr.attendance.manage')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = attendanceUpsertSchema.safeParse(stripServerOwned(request.body));
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid attendance data', issues: parsed.error.issues });
    await assertOwned(employees, parsed.data.employeeId, companyId, 'Employee');
    const [row] = await db
      .insert(attendanceLogs)
      .values({
        companyId,
        employeeId: parsed.data.employeeId,
        date: parsed.data.date,
        status: parsed.data.status,
        workedHours: parsed.data.workedHours != null ? parsed.data.workedHours.toString() : null,
        remarks: parsed.data.remarks ?? null,
        markedBy: request.user.id,
      })
      .onConflictDoUpdate({
        target: [attendanceLogs.employeeId, attendanceLogs.date],
        set: {
          status: parsed.data.status,
          workedHours: parsed.data.workedHours != null ? parsed.data.workedHours.toString() : null,
          remarks: parsed.data.remarks ?? null,
          markedBy: request.user.id,
          updatedAt: new Date(),
        },
      })
      .returning();
    return reply.code(201).send(row);
  });

  // ── Leave Types & Requests ─────────────────────────────────────────────────
  app.get('/leave-types', { preHandler: [...baseAuth, authorize('hr.leavetype.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db.select().from(leaveTypes).where(inTenant(leaveTypes, companyId)).orderBy(asc(leaveTypes.code));
    return { data: rows };
  });

  app.post('/leave-types', { preHandler: [...baseAuth, authorize('hr.leavetype.manage')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = leaveTypeSchema.safeParse(stripServerOwned(request.body));
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid leave type', issues: parsed.error.issues });
    const [row] = await db.insert(leaveTypes).values({ ...parsed.data, companyId }).returning();
    return reply.code(201).send(row);
  });

  app.get('/leave-requests', { preHandler: [...baseAuth, authorize('hr.leave.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db
      .select({
        id: leaveRequests.id,
        employeeId: leaveRequests.employeeId,
        employeeName: sql<string>`${employees.firstName} || ' ' || ${employees.lastName}`,
        leaveTypeCode: leaveTypes.code,
        leaveTypeName: leaveTypes.name,
        fromDate: leaveRequests.fromDate,
        toDate: leaveRequests.toDate,
        numberOfDays: leaveRequests.numberOfDays,
        reason: leaveRequests.reason,
        status: leaveRequests.status,
      })
      .from(leaveRequests)
      .innerJoin(employees, eq(leaveRequests.employeeId, employees.id))
      .innerJoin(leaveTypes, eq(leaveRequests.leaveTypeId, leaveTypes.id))
      .where(inTenant(leaveRequests, companyId))
      .orderBy(desc(leaveRequests.createdAt));
    return { data: rows };
  });

  app.post('/leave-requests', { preHandler: [...baseAuth, authorize('hr.leave.apply')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = leaveRequestSchema.safeParse(stripServerOwned(request.body));
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid leave request', issues: parsed.error.issues });
    await assertOwned(employees, parsed.data.employeeId, companyId, 'Employee');
    await assertOwned(leaveTypes, parsed.data.leaveTypeId, companyId, 'Leave type');
    const [row] = await db.insert(leaveRequests).values({
      companyId,
      employeeId: parsed.data.employeeId,
      leaveTypeId: parsed.data.leaveTypeId,
      fromDate: parsed.data.fromDate,
      toDate: parsed.data.toDate,
      numberOfDays: parsed.data.numberOfDays.toString(),
      reason: parsed.data.reason ?? null,
      status: 'submitted',
    }).returning();
    return reply.code(201).send(row);
  });

  app.post('/leave-requests/:id/approve', { preHandler: [...baseAuth, authorize('hr.leave.approve')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const updated = await db.transaction(async (tx) => {
      const [lr] = await tx.select().from(leaveRequests).where(byTenantId(leaveRequests, id, companyId)).limit(1);
      if (!lr) return null;
      if (lr.status !== 'submitted' && lr.status !== 'draft') {
        throw Object.assign(new Error(`Cannot approve leave request in status '${lr.status}'`), { statusCode: 409 });
      }
      const [res] = await tx.update(leaveRequests).set({
        status: 'approved',
        approvedBy: request.user.id,
        approvedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(leaveRequests.id, id)).returning();

      // Stamp daily attendance rows as 'leave'
      const start = new Date(`${lr.fromDate}T00:00:00`);
      const end = new Date(`${lr.toDate}T00:00:00`);
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const ds = d.toISOString().slice(0, 10);
        await tx.insert(attendanceLogs).values({
          companyId,
          employeeId: lr.employeeId,
          date: ds,
          status: 'leave',
          remarks: `Approved leave ${lr.id.slice(0, 8)}`,
          markedBy: request.user.id,
        }).onConflictDoUpdate({
          target: [attendanceLogs.employeeId, attendanceLogs.date],
          set: { status: 'leave', updatedAt: new Date() },
        });
      }

      // Deduct from leave_balances if initialized for fiscal year
      const { fiscalYear } = fiscalPeriod(start);
      const [bal] = await tx.select().from(leaveBalances)
        .where(and(eq(leaveBalances.employeeId, lr.employeeId), eq(leaveBalances.leaveTypeId, lr.leaveTypeId), eq(leaveBalances.fiscalYear, fiscalYear)))
        .limit(1);
      if (bal) {
        const newUsed = Number(bal.used) + Number(lr.numberOfDays);
        const newCur = Number(bal.openingBalance) + Number(bal.credited) + Number(bal.carriedForward) - newUsed;
        await tx.update(leaveBalances).set({
          used: newUsed.toFixed(2),
          currentBalance: newCur.toFixed(2),
        }).where(eq(leaveBalances.id, bal.id));
      }
      return res;
    });
    if (!updated) return reply.code(404).send({ error: 'Leave request not found' });
    return reply.send(updated);
  });

  app.post('/leave-requests/:id/reject', { preHandler: [...baseAuth, authorize('hr.leave.approve')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const { reason } = (request.body as { reason?: string }) ?? {};
    const [updated] = await db.update(leaveRequests).set({
      status: 'rejected',
      rejectedBy: request.user.id,
      rejectedAt: new Date(),
      rejectionReason: reason ?? null,
      updatedAt: new Date(),
    }).where(byTenantId(leaveRequests, id, companyId)).returning();
    if (!updated) return reply.code(404).send({ error: 'Leave request not found' });
    return reply.send(updated);
  });

  // ── Salary Components & Employee Structures ────────────────────────────────
  app.get('/salary-components', { preHandler: [...baseAuth, authorize('payroll.salary.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db.select().from(salaryComponents).where(inTenant(salaryComponents, companyId)).orderBy(asc(salaryComponents.code));
    return { data: rows };
  });

  app.post('/salary-components', { preHandler: [...baseAuth, authorize('payroll.salary.manage')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = salaryComponentSchema.safeParse(stripServerOwned(request.body));
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid salary component', issues: parsed.error.issues });
    await assertOwned(chartOfAccounts, parsed.data.accountId, companyId, 'COA account');
    const [row] = await db.insert(salaryComponents).values({ ...parsed.data, companyId }).returning();
    return reply.code(201).send(row);
  });

  app.put('/employees/:id/salary-structure', { preHandler: [...baseAuth, authorize('payroll.salary.manage')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const parsed = salaryStructureSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid salary structure', issues: parsed.error.issues });
    await assertOwned(employees, id, companyId, 'Employee');
    for (const l of parsed.data.lines) {
      await assertOwned(salaryComponents, l.componentId, companyId, 'Salary component');
    }
    await db.transaction(async (tx) => {
      await tx.delete(employeeSalaryStructures).where(eq(employeeSalaryStructures.employeeId, id));
      await tx.insert(employeeSalaryStructures).values(
        parsed.data.lines.map((l) => ({ employeeId: id, componentId: l.componentId, amountPaise: l.amountPaise, isActive: true }))
      );
    });
    return reply.send({ ok: true });
  });

  // ── Pay Periods & Payslip Generation / Approval / Payout ───────────────────
  app.get('/pay-periods', { preHandler: [...baseAuth, authorize('payroll.payslip.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db.select().from(payPeriods).where(inTenant(payPeriods, companyId)).orderBy(desc(payPeriods.startDate));
    return { data: rows };
  });

  app.post('/pay-periods', { preHandler: [...baseAuth, authorize('payroll.payslip.create')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = payPeriodSchema.safeParse(stripServerOwned(request.body));
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid pay period', issues: parsed.error.issues });
    const [row] = await db.insert(payPeriods).values({ ...parsed.data, companyId, status: 'draft' }).returning();
    return reply.code(201).send(row);
  });

  app.post('/pay-periods/:id/generate-payslips', { preHandler: [...baseAuth, authorize('payroll.payslip.create')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const opts = generateSchema.parse(request.body) ?? { applyPf: true, applyEsi: true, applyPt: true };

    const created = await db.transaction(async (tx) => {
      const [period] = await tx.select().from(payPeriods).where(byTenantId(payPeriods, id, companyId)).limit(1);
      if (!period) return null;

      const totalWorkingDays = daysInclusive(period.startDate, period.endDate);
      const emps = await tx.select().from(employees).where(and(eq(employees.companyId, companyId), eq(employees.isActive, true)));
      const generated: any[] = [];

      for (const emp of emps) {
        // Idempotent: skip if payslip already exists for (period, employee)
        const [existing] = await tx.select({ id: payslips.id }).from(payslips)
          .where(and(eq(payslips.payPeriodId, period.id), eq(payslips.employeeId, emp.id))).limit(1);
        if (existing) continue;

        const att = await tx.select().from(attendanceLogs).where(
          and(
            eq(attendanceLogs.companyId, companyId),
            eq(attendanceLogs.employeeId, emp.id),
            gte(attendanceLogs.date, period.startDate),
            lte(attendanceLogs.date, period.endDate)
          )
        );
        const daysPresent = att.filter((a) => a.status === 'present').length;
        const daysAbsent = att.filter((a) => a.status === 'absent').length;
        const halfDays = att.filter((a) => a.status === 'half_day').length;
        const leaveDays = att.filter((a) => a.status === 'leave').length;
        const lopDays = daysAbsent + Math.floor(halfDays / 2);

        // Sum earnings from salary structure if configured, else baseSalaryPaise
        const structure = await tx
          .select({ amountPaise: employeeSalaryStructures.amountPaise, componentId: employeeSalaryStructures.componentId, type: salaryComponents.type })
          .from(employeeSalaryStructures)
          .innerJoin(salaryComponents, eq(employeeSalaryStructures.componentId, salaryComponents.id))
          .where(and(eq(employeeSalaryStructures.employeeId, emp.id), eq(employeeSalaryStructures.isActive, true)));

        const grossPaise = structure.length > 0
          ? structure.filter((s) => s.type === 'earning').reduce((sum, s) => sum + Number(s.amountPaise || 0), 0)
          : Number(emp.baseSalaryPaise || 0);

        const lopDeductionPaise = lopDays > 0 ? Math.round((grossPaise * lopDays) / totalWorkingDays) : 0;
        const proratedGrossPaise = Math.max(0, grossPaise - lopDeductionPaise);

        // Indian statutory math (integer paise)
        const pfWagePaise = Math.min(proratedGrossPaise, 1500000); // ₹15,000 EPF ceiling
        const employeePfPaise = opts.applyPf ? Math.round(pfWagePaise * 0.12) : 0;
        const employerPfPaise = opts.applyPf ? Math.round(pfWagePaise * 0.12) : 0;
        const esiEligible = proratedGrossPaise <= 2100000; // ₹21,000 ESI ceiling
        const employeeEsiPaise = opts.applyEsi && esiEligible ? Math.round(proratedGrossPaise * 0.0075) : 0;
        const employerEsiPaise = opts.applyEsi && esiEligible ? Math.round(proratedGrossPaise * 0.0325) : 0;
        const professionalTaxPaise = opts.applyPt && proratedGrossPaise > 1500000 ? 20000 : 0; // ₹200
        const tdsPaise = opts.tdsPaiseByEmployee?.[emp.id] ?? 0;

        const totalDeductionsPaise = employeePfPaise + employeeEsiPaise + professionalTaxPaise + tdsPaise;
        const netPayPaise = Math.max(0, proratedGrossPaise - totalDeductionsPaise);

        const [ps] = await tx.insert(payslips).values({
          companyId,
          payPeriodId: period.id,
          employeeId: emp.id,
          totalWorkingDays,
          daysPresent,
          daysAbsent,
          leaveDays,
          lopDays,
          totalEarningsPaise: proratedGrossPaise,
          totalDeductionsPaise,
          netPayPaise,
          employeePfPaise,
          employerPfPaise,
          employeeEsiPaise,
          employerEsiPaise,
          professionalTaxPaise,
          tdsPaise,
          status: 'draft',
        }).returning();

        if (structure.length > 0) {
          await tx.insert(payslipLines).values(
            structure.map((s) => ({ payslipId: ps.id, componentId: s.componentId, amountPaise: s.amountPaise }))
          );
        }
        generated.push(ps);
      }

      return generated;
    });

    if (!created) return reply.code(404).send({ error: 'Pay period not found' });
    return reply.code(201).send({ count: created.length, data: created });
  });

  app.get('/payslips', { preHandler: [...baseAuth, authorize('payroll.payslip.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const q = request.query as { payPeriodId?: string };
    const conds = [eq(payslips.companyId, companyId)];
    if (q.payPeriodId) conds.push(eq(payslips.payPeriodId, q.payPeriodId));
    const rows = await db
      .select({
        id: payslips.id,
        payPeriodId: payslips.payPeriodId,
        periodName: payPeriods.name,
        employeeId: payslips.employeeId,
        employeeNumber: employees.employeeNumber,
        employeeName: sql<string>`${employees.firstName} || ' ' || ${employees.lastName}`,
        totalWorkingDays: payslips.totalWorkingDays,
        daysPresent: payslips.daysPresent,
        lopDays: payslips.lopDays,
        totalEarningsPaise: payslips.totalEarningsPaise,
        totalDeductionsPaise: payslips.totalDeductionsPaise,
        netPayPaise: payslips.netPayPaise,
        employeePfPaise: payslips.employeePfPaise,
        employerPfPaise: payslips.employerPfPaise,
        employeeEsiPaise: payslips.employeeEsiPaise,
        employerEsiPaise: payslips.employerEsiPaise,
        professionalTaxPaise: payslips.professionalTaxPaise,
        tdsPaise: payslips.tdsPaise,
        journalEntryId: payslips.journalEntryId,
        status: payslips.status,
      })
      .from(payslips)
      .innerJoin(payPeriods, eq(payslips.payPeriodId, payPeriods.id))
      .innerJoin(employees, eq(payslips.employeeId, employees.id))
      .where(and(...conds))
      .orderBy(desc(payPeriods.startDate), asc(employees.employeeNumber));
    return { data: rows };
  });

  app.post('/payslips/:id/approve', { preHandler: [...baseAuth, authorize('payroll.payslip.approve')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };

    const result = await db.transaction(async (tx) => {
      const [ps] = await tx.select().from(payslips).where(byTenantId(payslips, id, companyId)).limit(1);
      if (!ps) return null;
      if (ps.status !== 'draft') {
        throw Object.assign(new Error(`Payslip is already '${ps.status}'`), { statusCode: 409 });
      }
      const [period] = await tx.select().from(payPeriods).where(eq(payPeriods.id, ps.payPeriodId)).limit(1);
      const [emp] = await tx.select().from(employees).where(eq(employees.id, ps.employeeId)).limit(1);

      let tdsAccountId: string | undefined;
      if (Number(ps.tdsPaise) > 0) {
        const [tdsAcc] = await tx.select({ id: chartOfAccounts.id }).from(chartOfAccounts)
          .where(and(eq(chartOfAccounts.companyId, companyId), eq(chartOfAccounts.code, '2420'))).limit(1);
        tdsAccountId = tdsAcc?.id;
        if (!tdsAccountId) throw new Error('TDS Payable COA account (2420) is missing');
      }

      const postingDate = new Date(`${period?.endDate ?? new Date().toISOString().slice(0, 10)}T00:00:00`);
      const { fiscalYear, period: fp } = fiscalPeriod(postingDate);

      const jeId = await app.postingEngine.post(tx, {
        companyId,
        documentType: 'payroll.payslip',
        documentId: ps.id,
        documentNumber: `PAY-${emp?.employeeNumber ?? 'EMP'}-${period?.endDate?.slice(0, 7) ?? ''}`,
        postingDate,
        fiscalYear,
        period: fp,
        header: {
          proratedGrossPaise: Number(ps.totalEarningsPaise),
          employeePfPaise: Number(ps.employeePfPaise),
          employerPfPaise: Number(ps.employerPfPaise),
          employeeEsiPaise: Number(ps.employeeEsiPaise),
          employerEsiPaise: Number(ps.employerEsiPaise),
          professionalTaxPaise: Number(ps.professionalTaxPaise),
          tdsPaise: Number(ps.tdsPaise),
          netPayPaise: Number(ps.netPayPaise),
          tdsAccountId,
        },
        lines: [],
      }, request.user.id);

      const [updated] = await tx.update(payslips).set({
        status: 'processed',
        journalEntryId: jeId,
        updatedAt: new Date(),
      }).where(eq(payslips.id, ps.id)).returning();

      return updated;
    });

    if (!result) return reply.code(404).send({ error: 'Payslip not found' });
    return reply.send(result);
  });

  app.post('/payslips/:id/pay', { preHandler: [...baseAuth, authorize('payroll.payslip.approve')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };

    const result = await db.transaction(async (tx) => {
      const [ps] = await tx.select().from(payslips).where(byTenantId(payslips, id, companyId)).limit(1);
      if (!ps) return null;
      if (ps.status !== 'processed') {
        throw Object.assign(new Error(`Only processed payslips can be paid (current: '${ps.status}')`), { statusCode: 409 });
      }
      const [emp] = await tx.select().from(employees).where(eq(employees.id, ps.employeeId)).limit(1);
      const postingDate = new Date();
      const { fiscalYear, period: fp } = fiscalPeriod(postingDate);

      await app.postingEngine.post(tx, {
        companyId,
        documentType: 'payroll.payment',
        documentId: ps.id,
        documentNumber: `SALPAY-${emp?.employeeNumber ?? 'EMP'}-${ps.id.slice(0, 6).toUpperCase()}`,
        postingDate,
        fiscalYear,
        period: fp,
        header: { netPayPaise: Number(ps.netPayPaise) },
        lines: [],
      }, request.user.id);

      const [updated] = await tx.update(payslips).set({
        status: 'paid',
        updatedAt: new Date(),
      }).where(eq(payslips.id, ps.id)).returning();

      return updated;
    });

    if (!result) return reply.code(404).send({ error: 'Payslip not found' });
    return reply.send(result);
  });
}
