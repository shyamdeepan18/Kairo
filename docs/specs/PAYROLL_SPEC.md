# Payroll & HR Module Specification (`payroll.ts`)

**Status:** Implementing (Schema & COA/Permissions already seeded)  
**Schema:** [packages/db/src/schema/payroll.ts](file:///Users/shyam18/SEGA/ERP/packages/db/src/schema/payroll.ts)  
**Permissions:** `hr.*`, `payroll.*` (pre-seeded in `packages/db/src/seeds/permissions.ts`)

---

## 1. Domain Scope

Covers HR masters, daily attendance, leave workflow, salary structures, monthly pay periods, payslip generation (with attendance-driven LOP & Indian statutory deductions), approval/GL posting, and salary payout settlement.

## 2. Core Entities & API Prefix (`/api/payroll`)

| Entity | Table(s) | Operations |
|---|---|---|
| Departments | `departments` | List, Create, Update |
| Employees | `employees` | List, Get, Create, Update (PII/bank fields gated by `payroll.employee.manage`) |
| Attendance | `attendance_logs` | List by month/employee, Bulk/Single Upsert |
| Leave Types & Requests | `leave_types`, `leave_requests`, `leave_balances` | Create types, Apply, Submit, Approve/Reject (auto-marks attendance `leave` & deducts balance) |
| Salary Components | `salary_components` | List, Create (maps to COA account) |
| Employee Salary Structures | `employee_salary_structures` | List per employee, Upsert |
| Pay Periods | `pay_periods` | List, Create, Generate Payslips |
| Payslips | `payslips`, `payslip_lines` | List, Get Detail, Approve & Post GL, Mark Paid (Posts DR Salary Payable / CR Bank) |

## 3. Statutory Math (Integer Paise — Zero Floats)

- **Daily Rate:** `Math.round(monthlyGrossPaise / totalWorkingDays)` (days in pay period).
- **LOP Deduction:** `Math.round((grossPaise * lopDays) / totalWorkingDays)`; `proratedGrossPaise = grossPaise - lopDeductionPaise`.
- **EPF (Employee & Employer):** Configurable flag (default enabled): 12% of Basic (capped at ₹15,000 wage ceiling = 1,500,000 paise → max ₹1,800 = 180,000 paise/mo unless overridden).
- **ESI (Employee 0.75%, Employer 3.25%):** Applies when prorated gross ≤ ₹21,000 (2,100,000 paise). Rounded to nearest integer paisa.
- **Professional Tax (PT):** Configurable integer paise (default ₹200 = 20,000 paise when gross > ₹15,000, or 0 if exempt).
- **TDS:** Explicit integer paise passed at generation or 0.
- **Net Pay:** `proratedGrossPaise - employeePfPaise - employeeEsiPaise - professionalTaxPaise - tdsPaise`.

## 4. GL Posting Templates (Strict Double-Entry $\sum \text{Dr} = \sum \text{Cr}$)

### `payroll.payslip` (On Approve)
- **DR** `4210` Factory Wages / Salary Expense (`salary_expense`) = `proratedGrossPaise`
- **DR** `4230` PF Employer Contribution (`pf_employer_contribution`) = `employerPfPaise` (if > 0)
- **DR** `4240` ESI Employer Contribution (`esi_employer_contribution`) = `employerEsiPaise` (if > 0)
- **CR** `2430` Salaries Payable (`salary_payable`) = `netPayPaise`
- **CR** `2440` PF Payable (`pf_payable`) = `employeePfPaise + employerPfPaise` (if > 0)
- **CR** `2450` ESI Payable (`esi_payable`) = `employeeEsiPaise + employerEsiPaise` (if > 0)
- **CR** `2460` Professional Tax Payable (`professional_tax_payable`) = `professionalTaxPaise` (if > 0)
- **CR** `2420` TDS Payable = `tdsPaise` (if > 0)

*(Balance proof: `proratedGross + employerPf + employerEsi === (proratedGross - empPf - empEsi - pt - tds) + (empPf + employerPf) + (empEsi + employerEsi) + pt + tds` — mathematically exact to 0 paise!)*

### `payroll.payment` (On Mark Paid)
- **DR** `2430` Salaries Payable (`salary_payable`) = `netPayPaise`
- **CR** `1520` Bank Account (`bank`) = `netPayPaise`

## 5. Lifecycle & Invariants

- Leave Request: `draft → submitted → approved | rejected | cancelled`.
- Payslip: `draft → processed` (posts accrual GL inside single DB tx) `→ paid` (posts settlement GL inside single DB tx).
- Posted journal entries are immutable; never deleted or edited.
- Strict tenant scoping (`companyId`) and FK ownership validation (`assertOwned`) on every endpoint.
