"use server"

/**
 * Expenses (owner only): the dealership's running costs, recurring monthly costs ("Due this month") and other income.
 * Every function re-checks the owner on the server and filters by organizationId. Nothing is ever deleted: a voided
 * expense keeps its row (status VOIDED, with who and why) and counts nowhere.
 * Payroll and GRN transport are not entered here: the Profit & Loss report reads them from their own records.
 */

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { recordAudit } from "@/lib/audit"
import { requireOwner, type AuthorizedUser } from "@/lib/authorize"
import { allLimited } from "@/lib/db-concurrency"
import { colomboDateKey, colomboDayRange, colomboMonthKey, monthLabel, parseDateKey, parseMonthKey } from "@/lib/dates"
import { prisma } from "@/lib/prisma"
import {
  DEFAULT_EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_METHODS,
  type ExpenseCategoryRow,
  type ExpensePaymentMethod,
  type ExpenseRow,
  type ExpensesData,
  type ExpensesFilters,
  type OtherIncomeRow,
  type RecurringExpenseRow,
} from "@/lib/expenses"
import { PRIVATE_BUCKET, assertOwnPath, buildObjectPath, createSignedViewUrl, createUploadTarget, removeObject, verifyUploadedObject } from "@/lib/storage"
import { EXPENSE_RECEIPT_TYPE, validateUpload } from "@/lib/upload-rules"

type Result<T = object> = ({ success: true; message?: string } & T) | { success: false; error: string }

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

function fail(error: unknown, fallback: string): { success: false; error: string } {
  if (error instanceof z.ZodError) return { success: false, error: error.issues[0]?.message ?? fallback }
  return { success: false, error: error instanceof Error ? error.message : fallback }
}

function actorOf(user: AuthorizedUser) {
  return { id: user.id, name: user.name, organizationId: user.organizationId, branchId: null as string | null }
}

function refresh() {
  for (const path of ["/dashboard", "/dashboard/finance/expenses", "/dashboard/reports/profit-loss", "/dashboard/settings/expense-categories", "/dashboard/settings/recurring-expenses"]) revalidatePath(path)
}

/** "YYYY-MM-DD" -> noon UTC of that day (the same calendar day in UTC and in Sri Lanka). Future dates are refused. */
function parseDay(value: string, label: string): Date {
  const parts = parseDateKey(value)
  if (!parts) throw new Error(`Enter a valid ${label}.`)
  if (value > colomboDateKey(new Date())) throw new Error(`The ${label} cannot be in the future.`)
  return new Date(Date.UTC(parts.year, parts.month, parts.day, 12))
}

async function resolveBranch(organizationId: string, branchId: string | null | undefined) {
  if (!branchId) return { branchId: null, branchName: "All branches" }
  const branch = await prisma.branch.findFirst({ where: { id: branchId, organizationId }, select: { id: true, name: true } })
  if (!branch) throw new Error("That branch was not found.")
  return { branchId: branch.id, branchName: branch.name }
}

const amountSchema = z.number({ message: "Enter the amount." }).finite().gt(0, "The amount must be more than zero.").max(1_000_000_000, "The amount is too large.")
const text = (label: string, max: number) => z.string().trim().min(1, `Enter the ${label}.`).max(max, `The ${label} is too long.`)
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null)
const methodSchema = z.enum(EXPENSE_PAYMENT_METHODS)

// ---------------------------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------------------------

async function seedCategories(organizationId: string) {
  const count = await prisma.expenseCategory.count({ where: { organizationId } })
  if (count > 0) return
  await prisma.expenseCategory.createMany({
    data: DEFAULT_EXPENSE_CATEGORIES.map((name, index) => ({ organizationId, name, sortOrder: index })),
    skipDuplicates: true,
  })
}

/** All categories (also switched-off ones), seeding the defaults the first time. */
export async function getExpenseCategories(): Promise<ExpenseCategoryRow[]> {
  const owner = await requireOwner()
  await seedCategories(owner.organizationId)
  return prisma.expenseCategory.findMany({
    where: { organizationId: owner.organizationId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, isActive: true },
  })
}

export async function addExpenseCategory(input: { name: string }): Promise<Result> {
  try {
    const owner = await requireOwner()
    const name = text("category name", 60).parse(input.name)
    await seedCategories(owner.organizationId)
    const existing = await prisma.expenseCategory.findFirst({ where: { organizationId: owner.organizationId, name: { equals: name, mode: "insensitive" } } })
    if (existing) throw new Error("A category with that name already exists.")
    const last = await prisma.expenseCategory.aggregate({ where: { organizationId: owner.organizationId }, _max: { sortOrder: true } })
    await prisma.$transaction(async (tx) => {
      const created = await tx.expenseCategory.create({ data: { organizationId: owner.organizationId, name, sortOrder: (last._max.sortOrder ?? 0) + 1 } })
      await recordAudit(tx, actorOf(owner), { action: "EXPENSE_CATEGORIES_CHANGED", entityType: "ExpenseCategory", entityId: created.id, description: `Expense category "${name}" added` })
    })
    refresh()
    return { success: true, message: "Category added." }
  } catch (error) {
    console.error("addExpenseCategory error:", error)
    return fail(error, "Could not add the category.")
  }
}

export async function renameExpenseCategory(input: { id: string; name: string }): Promise<Result> {
  try {
    const owner = await requireOwner()
    const name = text("category name", 60).parse(input.name)
    const category = await prisma.expenseCategory.findFirst({ where: { id: input.id, organizationId: owner.organizationId } })
    if (!category) throw new Error("Category not found.")
    const clash = await prisma.expenseCategory.findFirst({ where: { organizationId: owner.organizationId, id: { not: category.id }, name: { equals: name, mode: "insensitive" } } })
    if (clash) throw new Error("A category with that name already exists.")
    await prisma.$transaction(async (tx) => {
      await tx.expenseCategory.update({ where: { id: category.id }, data: { name } })
      // Expenses keep a copy of the name for display: keep it in step.
      await tx.expense.updateMany({ where: { organizationId: owner.organizationId, categoryId: category.id }, data: { categoryName: name } })
      await recordAudit(tx, actorOf(owner), { action: "EXPENSE_CATEGORIES_CHANGED", entityType: "ExpenseCategory", entityId: category.id, description: `Expense category "${category.name}" renamed to "${name}"` })
    })
    refresh()
    return { success: true, message: "Category renamed." }
  } catch (error) {
    console.error("renameExpenseCategory error:", error)
    return fail(error, "Could not rename the category.")
  }
}

/** Switches a category off (hidden from new expenses; old expenses keep it) or back on. */
export async function setExpenseCategoryActive(input: { id: string; isActive: boolean }): Promise<Result> {
  try {
    const owner = await requireOwner()
    const category = await prisma.expenseCategory.findFirst({ where: { id: input.id, organizationId: owner.organizationId } })
    if (!category) throw new Error("Category not found.")
    await prisma.$transaction(async (tx) => {
      await tx.expenseCategory.update({ where: { id: category.id }, data: { isActive: Boolean(input.isActive) } })
      await recordAudit(tx, actorOf(owner), { action: "EXPENSE_CATEGORIES_CHANGED", entityType: "ExpenseCategory", entityId: category.id, description: `Expense category "${category.name}" ${input.isActive ? "switched on" : "switched off"}` })
    })
    refresh()
    return { success: true }
  } catch (error) {
    console.error("setExpenseCategoryActive error:", error)
    return fail(error, "Could not change the category.")
  }
}

async function findCategory(organizationId: string, categoryId: string) {
  const category = await prisma.expenseCategory.findFirst({ where: { id: categoryId, organizationId } })
  if (!category) throw new Error("Choose a category.")
  return category
}

// ---------------------------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------------------------

function toRow(e: {
  id: string; expenseDate: Date; branchId: string | null; branchName: string | null; categoryId: string; categoryName: string; description: string
  amount: number; paymentMethod: string; reference: string | null; paidTo: string | null; receiptPath: string | null; recurringId: string | null
  recurringMonth: string | null; status: string; voidReason: string | null; editReason: string | null; recordedByName: string | null
}): ExpenseRow {
  return {
    id: e.id,
    expenseDate: colomboDateKey(e.expenseDate),
    branchId: e.branchId,
    branchName: e.branchName ?? "All branches",
    categoryId: e.categoryId,
    categoryName: e.categoryName,
    description: e.description,
    amount: e.amount,
    paymentMethod: (EXPENSE_PAYMENT_METHODS as readonly string[]).includes(e.paymentMethod) ? (e.paymentMethod as ExpensePaymentMethod) : "CASH",
    reference: e.reference,
    paidTo: e.paidTo,
    hasReceipt: Boolean(e.receiptPath),
    recurringId: e.recurringId,
    recurringMonth: e.recurringMonth,
    status: e.status === "VOIDED" ? "VOIDED" : "ACTIVE",
    voidReason: e.voidReason,
    editReason: e.editReason,
    recordedByName: e.recordedByName,
  }
}

function monthRange(key: string) {
  const parsed = parseMonthKey(key)!
  return {
    start: colomboDayRange(parsed.year, parsed.month, 1).start,
    end: colomboDayRange(parsed.year, parsed.month + 1, 0).end,
  }
}

export async function getExpensesData(filters: ExpensesFilters = {}): Promise<ExpensesData> {
  const owner = await requireOwner()
  const organizationId = owner.organizationId
  const dueMonth = colomboMonthKey(new Date())
  const month = parseMonthKey(filters.month) ? (filters.month as string) : dueMonth
  const { start, end } = monthRange(month)
  const parsed = parseMonthKey(month)!

  await seedCategories(organizationId)

  const [branches, categories, expenses, recurring, duePayments, otherIncome] = await allLimited([
    () => prisma.branch.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    () => prisma.expenseCategory.findMany({ where: { organizationId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, isActive: true } }),
    () => prisma.expense.findMany({
      where: {
        organizationId,
        expenseDate: { gte: start, lte: end },
        ...(filters.includeVoided ? {} : { status: "ACTIVE" }),
        ...(filters.branch === "shared" ? { branchId: null } : filters.branch ? { branchId: filters.branch } : {}),
        ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      },
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      take: 1000,
    }),
    () => prisma.recurringExpense.findMany({ where: { organizationId }, orderBy: [{ isActive: "desc" }, { description: "asc" }], include: { category: { select: { name: true } } } }),
    // Active payments of the current month: one query for every recurring item (no per-item lookups).
    () => prisma.expense.findMany({
      where: { organizationId, status: "ACTIVE", recurringId: { not: null }, recurringMonth: dueMonth },
      select: { recurringId: true, amount: true },
    }),
    () => prisma.otherIncome.findMany({
      where: { organizationId, incomeDate: { gte: start, lte: end } },
      orderBy: [{ incomeDate: "desc" }, { createdAt: "desc" }],
      take: 500,
    }),
  ])

  const rows = expenses.map(toRow)
  const active = rows.filter((r) => r.status === "ACTIVE")
  const byCategoryMap = new Map<string, { categoryId: string; categoryName: string; total: number; count: number }>()
  for (const row of active) {
    const entry = byCategoryMap.get(row.categoryId) ?? { categoryId: row.categoryId, categoryName: row.categoryName, total: 0, count: 0 }
    entry.total = round2(entry.total + row.amount)
    entry.count += 1
    byCategoryMap.set(row.categoryId, entry)
  }
  const paidBy = new Map(duePayments.map((p) => [p.recurringId as string, p.amount]))

  const recurringRows: RecurringExpenseRow[] = recurring.map((r) => ({
    id: r.id,
    branchId: r.branchId,
    branchName: r.branchName ?? "All branches",
    categoryId: r.categoryId,
    categoryName: r.category.name,
    description: r.description,
    amount: r.amount,
    paymentMethod: (EXPENSE_PAYMENT_METHODS as readonly string[]).includes(r.paymentMethod) ? (r.paymentMethod as ExpensePaymentMethod) : "BANK",
    paidTo: r.paidTo,
    isActive: r.isActive,
    month: dueMonth,
    paidThisMonth: paidBy.has(r.id),
    paidAmount: paidBy.get(r.id) ?? null,
  }))

  const incomeRows: OtherIncomeRow[] = otherIncome.map((i) => ({
    id: i.id,
    incomeDate: colomboDateKey(i.incomeDate),
    branchId: i.branchId,
    branchName: i.branchName ?? "All branches",
    description: i.description,
    amount: i.amount,
    reference: i.reference,
    status: i.status === "VOIDED" ? "VOIDED" : "ACTIVE",
    voidReason: i.voidReason,
  }))

  return {
    month,
    monthLabel: monthLabel(parsed.year, parsed.month),
    branches,
    categories,
    rows,
    total: round2(active.reduce((sum, r) => sum + r.amount, 0)),
    byCategory: [...byCategoryMap.values()].sort((a, b) => b.total - a.total),
    recurring: recurringRows,
    dueMonth,
    otherIncome: incomeRows,
    otherIncomeTotal: round2(incomeRows.filter((i) => i.status === "ACTIVE").reduce((sum, i) => sum + i.amount, 0)),
  }
}

const expenseSchema = z.object({
  expenseDate: z.string(),
  branchId: z.string().nullable().optional(),
  categoryId: z.string().min(1, "Choose a category."),
  description: text("description", 300),
  amount: amountSchema,
  paymentMethod: methodSchema,
  reference: optionalText(100),
  paidTo: optionalText(120),
  /** Also list it under "Due this month" every month from now on (this payment counts as the first). */
  repeatMonthly: z.boolean().optional(),
})
export type ExpenseInput = z.input<typeof expenseSchema>

export async function createExpense(input: ExpenseInput): Promise<Result<{ id: string }>> {
  try {
    const owner = await requireOwner()
    const data = expenseSchema.parse(input)
    const date = parseDay(data.expenseDate, "date")
    const [category, branch] = await Promise.all([findCategory(owner.organizationId, data.categoryId), resolveBranch(owner.organizationId, data.branchId)])
    if (!category.isActive) throw new Error("That category is switched off.")
    const amount = round2(data.amount)
    const id = await prisma.$transaction(async (tx) => {
      const recurring = data.repeatMonthly
        ? await tx.recurringExpense.create({
            data: { organizationId: owner.organizationId, branchId: branch.branchId, branchName: branch.branchName, categoryId: category.id, description: data.description, amount, paymentMethod: data.paymentMethod, paidTo: data.paidTo },
          })
        : null
      const created = await tx.expense.create({
        data: {
          organizationId: owner.organizationId,
          branchId: branch.branchId,
          branchName: branch.branchName,
          categoryId: category.id,
          categoryName: category.name,
          expenseDate: date,
          description: data.description,
          amount,
          paymentMethod: data.paymentMethod,
          reference: data.reference,
          paidTo: data.paidTo,
          recurringId: recurring?.id ?? null,
          recurringMonth: recurring ? colomboMonthKey(date) : null,
          recordedById: owner.id,
          recordedByName: owner.name,
        },
      })
      await recordAudit(tx, actorOf(owner), {
        action: "EXPENSE_RECORDED",
        entityType: "Expense",
        entityId: created.id,
        branchId: branch.branchId,
        description: `${category.name}: ${data.description} - Rs. ${amount} (${data.paymentMethod}) on ${data.expenseDate}, ${branch.branchName}${recurring ? " (repeats monthly)" : ""}`,
      })
      return created.id
    })
    refresh()
    return { success: true, id, message: "Expense recorded." }
  } catch (error) {
    console.error("createExpense error:", error)
    return fail(error, "Could not record the expense.")
  }
}

export async function updateExpense(input: { id: string; reason: string } & ExpenseInput): Promise<Result> {
  try {
    const owner = await requireOwner()
    const reason = text("reason for the change", 300).parse(input.reason)
    const data = expenseSchema.parse(input)
    const existing = await prisma.expense.findFirst({ where: { id: input.id, organizationId: owner.organizationId } })
    if (!existing) throw new Error("Expense not found.")
    if (existing.status !== "ACTIVE") throw new Error("A voided expense cannot be edited.")
    const date = parseDay(data.expenseDate, "date")
    const [category, branch] = await Promise.all([findCategory(owner.organizationId, data.categoryId), resolveBranch(owner.organizationId, data.branchId)])
    if (!category.isActive && category.id !== existing.categoryId) throw new Error("That category is switched off.")
    const amount = round2(data.amount)
    await prisma.$transaction(async (tx) => {
      await tx.expense.update({
        where: { id: existing.id },
        data: {
          branchId: branch.branchId,
          branchName: branch.branchName,
          categoryId: category.id,
          categoryName: category.name,
          expenseDate: date,
          description: data.description,
          amount,
          paymentMethod: data.paymentMethod,
          reference: data.reference,
          paidTo: data.paidTo,
          editReason: reason,
        },
      })
      await recordAudit(tx, actorOf(owner), {
        action: "EXPENSE_EDITED",
        entityType: "Expense",
        entityId: existing.id,
        branchId: branch.branchId,
        description: `${existing.categoryName} Rs. ${existing.amount} (${colomboDateKey(existing.expenseDate)}) changed to ${category.name} Rs. ${amount} (${data.expenseDate}), ${branch.branchName}. Reason: ${reason}`,
      })
    })
    refresh()
    return { success: true, message: "Expense updated." }
  } catch (error) {
    console.error("updateExpense error:", error)
    return fail(error, "Could not update the expense.")
  }
}

export async function voidExpense(input: { id: string; reason: string }): Promise<Result> {
  try {
    const owner = await requireOwner()
    const reason = text("reason", 300).parse(input.reason)
    const existing = await prisma.expense.findFirst({ where: { id: input.id, organizationId: owner.organizationId } })
    if (!existing) throw new Error("Expense not found.")
    if (existing.status === "VOIDED") throw new Error("This expense is already voided.")
    await prisma.$transaction(async (tx) => {
      await tx.expense.update({
        where: { id: existing.id },
        data: { status: "VOIDED", voidedAt: new Date(), voidedById: owner.id, voidedByName: owner.name, voidReason: reason },
      })
      await recordAudit(tx, actorOf(owner), {
        action: "EXPENSE_VOIDED",
        entityType: "Expense",
        entityId: existing.id,
        branchId: existing.branchId,
        description: `${existing.categoryName}: ${existing.description} - Rs. ${existing.amount} (${colomboDateKey(existing.expenseDate)}) voided. Reason: ${reason}`,
      })
    })
    refresh()
    return { success: true, message: "Expense voided." }
  } catch (error) {
    console.error("voidExpense error:", error)
    return fail(error, "Could not void the expense.")
  }
}

// ---------------------------------------------------------------------------------------------
// Receipt (private bucket: image or PDF, opened only through a short-lived link made here)
// ---------------------------------------------------------------------------------------------

const receiptPrepareSchema = z.object({ expenseId: z.string().min(1), mimeType: z.string().max(100), size: z.number().int() })

export async function prepareExpenseReceiptUpload(input: z.infer<typeof receiptPrepareSchema>): Promise<Result<{ bucket: string; path: string; token: string }>> {
  try {
    const owner = await requireOwner()
    const data = receiptPrepareSchema.parse(input)
    const problem = validateUpload("expense-receipt", { mimeType: data.mimeType, size: data.size })
    if (problem) return { success: false, error: problem }
    const expense = await prisma.expense.findFirst({ where: { id: data.expenseId, organizationId: owner.organizationId }, select: { id: true, status: true } })
    if (!expense || expense.status !== "ACTIVE") throw new Error("Expense not found.")
    const path = buildObjectPath("expense-receipt", owner.organizationId, EXPENSE_RECEIPT_TYPE, expense.id, data.mimeType)
    return { success: true, ...(await createUploadTarget(PRIVATE_BUCKET, path)) }
  } catch (error) {
    console.error("prepareExpenseReceiptUpload error:", error)
    return fail(error, "Could not prepare the upload.")
  }
}

export async function attachExpenseReceipt(input: { expenseId: string; path: string }): Promise<Result> {
  let uploaded: string | null = null
  try {
    const owner = await requireOwner()
    const expense = await prisma.expense.findFirst({ where: { id: input.expenseId, organizationId: owner.organizationId } })
    if (!expense || expense.status !== "ACTIVE") throw new Error("Expense not found.")
    assertOwnPath(owner.organizationId, input.path, EXPENSE_RECEIPT_TYPE)
    if (input.path.split("/")[2] !== expense.id) throw new Error("That file belongs to a different expense.")
    uploaded = input.path
    await verifyUploadedObject("expense-receipt", input.path)
    const previous = expense.receiptPath
    await prisma.$transaction(async (tx) => {
      await tx.expense.update({ where: { id: expense.id }, data: { receiptPath: input.path } })
      await recordAudit(tx, actorOf(owner), {
        action: "EXPENSE_RECEIPT_CHANGED",
        entityType: "Expense",
        entityId: expense.id,
        branchId: expense.branchId,
        description: `${expense.categoryName}: ${expense.description} - receipt ${previous ? "replaced" : "uploaded"}`,
      })
    })
    if (previous && previous !== input.path) await removeObject(PRIVATE_BUCKET, previous)
    refresh()
    return { success: true, message: "Receipt saved." }
  } catch (error) {
    if (uploaded) await removeObject(PRIVATE_BUCKET, uploaded)
    console.error("attachExpenseReceipt error:", error)
    return fail(error, "Could not save the receipt.")
  }
}

export async function getExpenseReceiptUrl(expenseId: string): Promise<Result<{ url: string }>> {
  try {
    const owner = await requireOwner()
    const expense = await prisma.expense.findFirst({ where: { id: expenseId, organizationId: owner.organizationId }, select: { receiptPath: true } })
    if (!expense?.receiptPath) throw new Error("There is no receipt for this expense.")
    assertOwnPath(owner.organizationId, expense.receiptPath, EXPENSE_RECEIPT_TYPE)
    return { success: true, url: await createSignedViewUrl(expense.receiptPath, 60) }
  } catch (error) {
    console.error("getExpenseReceiptUrl error:", error)
    return fail(error, "Could not open the receipt.")
  }
}

// ---------------------------------------------------------------------------------------------
// Recurring monthly expenses: a list of things due each month. Nothing is ever recorded automatically.
// ---------------------------------------------------------------------------------------------

const recurringSchema = z.object({
  id: z.string().optional(),
  branchId: z.string().nullable().optional(),
  categoryId: z.string().min(1, "Choose a category."),
  description: text("description", 200),
  amount: amountSchema,
  paymentMethod: methodSchema,
  paidTo: optionalText(120),
})

export async function saveRecurringExpense(input: z.input<typeof recurringSchema>): Promise<Result> {
  try {
    const owner = await requireOwner()
    const data = recurringSchema.parse(input)
    const [category, branch] = await Promise.all([findCategory(owner.organizationId, data.categoryId), resolveBranch(owner.organizationId, data.branchId)])
    const amount = round2(data.amount)
    const values = { branchId: branch.branchId, branchName: branch.branchName, categoryId: category.id, description: data.description, amount, paymentMethod: data.paymentMethod, paidTo: data.paidTo }
    await prisma.$transaction(async (tx) => {
      let id = data.id
      if (id) {
        const existing = await tx.recurringExpense.findFirst({ where: { id, organizationId: owner.organizationId } })
        if (!existing) throw new Error("Recurring expense not found.")
        await tx.recurringExpense.update({ where: { id }, data: values })
      } else {
        id = (await tx.recurringExpense.create({ data: { organizationId: owner.organizationId, ...values } })).id
      }
      await recordAudit(tx, actorOf(owner), {
        action: "RECURRING_EXPENSE_SAVED",
        entityType: "RecurringExpense",
        entityId: id,
        branchId: branch.branchId,
        description: `Monthly ${category.name}: ${data.description} - Rs. ${amount} (${branch.branchName}) ${data.id ? "changed" : "added"}`,
      })
    })
    refresh()
    return { success: true, message: "Saved." }
  } catch (error) {
    console.error("saveRecurringExpense error:", error)
    return fail(error, "Could not save the recurring expense.")
  }
}

export async function setRecurringExpenseActive(input: { id: string; isActive: boolean }): Promise<Result> {
  try {
    const owner = await requireOwner()
    const existing = await prisma.recurringExpense.findFirst({ where: { id: input.id, organizationId: owner.organizationId } })
    if (!existing) throw new Error("Recurring expense not found.")
    await prisma.$transaction(async (tx) => {
      await tx.recurringExpense.update({ where: { id: existing.id }, data: { isActive: Boolean(input.isActive) } })
      await recordAudit(tx, actorOf(owner), {
        action: "RECURRING_EXPENSE_SAVED",
        entityType: "RecurringExpense",
        entityId: existing.id,
        branchId: existing.branchId,
        description: `Monthly "${existing.description}" ${input.isActive ? "switched on" : "stopped"}`,
      })
    })
    refresh()
    return { success: true }
  } catch (error) {
    console.error("setRecurringExpenseActive error:", error)
    return fail(error, "Could not change the recurring expense.")
  }
}

const recordRecurringSchema = z.object({
  recurringId: z.string().min(1),
  expenseDate: z.string(),
  amount: amountSchema,
  paymentMethod: methodSchema,
  reference: optionalText(100),
})

/** The one-click "Record payment" on a due item: creates one expense for this month, once. */
export async function recordRecurringPayment(input: z.input<typeof recordRecurringSchema>): Promise<Result<{ id: string }>> {
  try {
    const owner = await requireOwner()
    const data = recordRecurringSchema.parse(input)
    const date = parseDay(data.expenseDate, "date")
    const month = colomboMonthKey(new Date())
    const recurring = await prisma.recurringExpense.findFirst({ where: { id: data.recurringId, organizationId: owner.organizationId }, include: { category: true } })
    if (!recurring || !recurring.isActive) throw new Error("Recurring expense not found.")
    const amount = round2(data.amount)
    const id = await prisma.$transaction(async (tx) => {
      const already = await tx.expense.findFirst({ where: { organizationId: owner.organizationId, recurringId: recurring.id, recurringMonth: month, status: "ACTIVE" }, select: { id: true } })
      if (already) throw new Error("This month's payment is already recorded.")
      const created = await tx.expense.create({
        data: {
          organizationId: owner.organizationId,
          branchId: recurring.branchId,
          branchName: recurring.branchName ?? "All branches",
          categoryId: recurring.categoryId,
          categoryName: recurring.category.name,
          expenseDate: date,
          description: recurring.description,
          amount,
          paymentMethod: data.paymentMethod,
          reference: data.reference,
          paidTo: recurring.paidTo,
          recurringId: recurring.id,
          recurringMonth: month,
          recordedById: owner.id,
          recordedByName: owner.name,
        },
      })
      await recordAudit(tx, actorOf(owner), {
        action: "EXPENSE_RECORDED",
        entityType: "Expense",
        entityId: created.id,
        branchId: recurring.branchId,
        description: `Monthly ${recurring.category.name}: ${recurring.description} for ${month} - Rs. ${amount} (${data.paymentMethod}) on ${data.expenseDate}`,
      })
      return created.id
    })
    refresh()
    return { success: true, id, message: "Payment recorded." }
  } catch (error) {
    console.error("recordRecurringPayment error:", error)
    return fail(error, "Could not record the payment.")
  }
}

// ---------------------------------------------------------------------------------------------
// Other income (optional manual entries that appear in the Profit & Loss)
// ---------------------------------------------------------------------------------------------

const otherIncomeSchema = z.object({
  incomeDate: z.string(),
  branchId: z.string().nullable().optional(),
  description: text("description", 300),
  amount: amountSchema,
  reference: optionalText(100),
})

export async function createOtherIncome(input: z.input<typeof otherIncomeSchema>): Promise<Result> {
  try {
    const owner = await requireOwner()
    const data = otherIncomeSchema.parse(input)
    const date = parseDay(data.incomeDate, "date")
    const branch = await resolveBranch(owner.organizationId, data.branchId)
    const amount = round2(data.amount)
    await prisma.$transaction(async (tx) => {
      const created = await tx.otherIncome.create({
        data: { organizationId: owner.organizationId, branchId: branch.branchId, branchName: branch.branchName, incomeDate: date, description: data.description, amount, reference: data.reference, recordedById: owner.id, recordedByName: owner.name },
      })
      await recordAudit(tx, actorOf(owner), {
        action: "OTHER_INCOME_RECORDED",
        entityType: "OtherIncome",
        entityId: created.id,
        branchId: branch.branchId,
        description: `${data.description} - Rs. ${amount} on ${data.incomeDate}, ${branch.branchName}`,
      })
    })
    refresh()
    return { success: true, message: "Income recorded." }
  } catch (error) {
    console.error("createOtherIncome error:", error)
    return fail(error, "Could not record the income.")
  }
}

export async function voidOtherIncome(input: { id: string; reason: string }): Promise<Result> {
  try {
    const owner = await requireOwner()
    const reason = text("reason", 300).parse(input.reason)
    const existing = await prisma.otherIncome.findFirst({ where: { id: input.id, organizationId: owner.organizationId } })
    if (!existing) throw new Error("Income entry not found.")
    if (existing.status === "VOIDED") throw new Error("This entry is already voided.")
    await prisma.$transaction(async (tx) => {
      await tx.otherIncome.update({ where: { id: existing.id }, data: { status: "VOIDED", voidedAt: new Date(), voidedByName: owner.name, voidReason: reason } })
      await recordAudit(tx, actorOf(owner), {
        action: "OTHER_INCOME_VOIDED",
        entityType: "OtherIncome",
        entityId: existing.id,
        branchId: existing.branchId,
        description: `${existing.description} - Rs. ${existing.amount} (${colomboDateKey(existing.incomeDate)}) voided. Reason: ${reason}`,
      })
    })
    refresh()
    return { success: true, message: "Income voided." }
  } catch (error) {
    console.error("voidOtherIncome error:", error)
    return fail(error, "Could not void the income.")
  }
}
