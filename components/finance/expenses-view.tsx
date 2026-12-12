"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Download, ExternalLink, Pencil, Plus, Receipt, Repeat, Undo2 } from "lucide-react"
import {
  attachExpenseReceipt,
  createExpense,
  createOtherIncome,
  getExpenseReceiptUrl,
  prepareExpenseReceiptUpload,
  recordRecurringPayment,
  saveRecurringExpense,
  setRecurringExpenseActive,
  updateExpense,
  voidExpense,
  voidOtherIncome,
} from "@/app/actions/expenses"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { compressImage, uploadToTarget } from "@/lib/client-upload"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"
import { colomboDateKey } from "@/lib/dates"
import { EXPENSE_PAYMENT_LABELS, EXPENSE_PAYMENT_METHODS, type ExpensePaymentMethod, type ExpenseRow, type ExpensesData } from "@/lib/expenses"
import { validateUpload } from "@/lib/upload-rules"

const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"

interface FormState {
  expenseDate: string
  branchId: string
  categoryId: string
  description: string
  amount: string
  paymentMethod: ExpensePaymentMethod
  reference: string
  paidTo: string
  repeatMonthly: boolean
  reason: string
}

function emptyForm(data: ExpensesData): FormState {
  return {
    expenseDate: colomboDateKey(new Date()),
    branchId: "",
    categoryId: data.categories.find((c) => c.isActive)?.id ?? "",
    description: "",
    amount: "",
    paymentMethod: "CASH",
    reference: "",
    paidTo: "",
    repeatMonthly: false,
    reason: "",
  }
}

function formOf(row: ExpenseRow): FormState {
  return {
    expenseDate: row.expenseDate,
    branchId: row.branchId ?? "",
    categoryId: row.categoryId,
    description: row.description,
    amount: String(row.amount),
    paymentMethod: row.paymentMethod,
    reference: row.reference ?? "",
    paidTo: row.paidTo ?? "",
    repeatMonthly: false,
    reason: "",
  }
}

/** Uploads a receipt for an expense: prepare (server checks) -> browser uploads straight to storage -> attach (server re-checks). */
async function uploadReceipt(expenseId: string, original: File) {
  const file = await compressImage(original)
  const problem = validateUpload("expense-receipt", { mimeType: file.type, size: file.size })
  if (problem) throw new Error(problem)
  const target = await prepareExpenseReceiptUpload({ expenseId, mimeType: file.type, size: file.size })
  if (!target.success) throw new Error(target.error)
  await uploadToTarget(target, file)
  const done = await attachExpenseReceipt({ expenseId, path: target.path })
  if (!done.success) throw new Error(done.error)
}

/** Owner only: record, edit and void expenses; monthly (recurring) expenses; other income; totals per category; CSV. */
export function ExpensesView({ data, filters }: { data: ExpensesData; filters: { branch: string; categoryId: string } }) {
  const router = useRouter()
  const [form, setForm] = React.useState<FormState>(() => emptyForm(data))
  const [editing, setEditing] = React.useState<ExpenseRow | null>(null)
  const [showForm, setShowForm] = React.useState(false)
  const [file, setFile] = React.useState<File | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [dueAmounts, setDueAmounts] = React.useState<Record<string, string>>({})
  const [income, setIncome] = React.useState({ incomeDate: colomboDateKey(new Date()), branchId: "", description: "", amount: "", reference: "" })
  const today = colomboDateKey(new Date())
  const activeCategories = data.categories.filter((c) => c.isActive || c.id === editing?.categoryId)
  const due = data.recurring.filter((r) => r.isActive)

  function go(next: Partial<{ month: string; branch: string; category: string }>) {
    const query = new URLSearchParams()
    const merged = { month: data.month, branch: filters.branch, category: filters.categoryId, ...next }
    for (const [key, value] of Object.entries(merged)) if (value) query.set(key, value)
    router.push(`/dashboard/settings/expenses?${query.toString()}`)
  }

  function startAdd() {
    setEditing(null)
    setForm(emptyForm(data))
    setFile(null)
    setShowForm(true)
  }

  function startEdit(row: ExpenseRow) {
    setEditing(row)
    setForm(formOf(row))
    setFile(null)
    setShowForm(true)
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const payload = {
        expenseDate: form.expenseDate,
        branchId: form.branchId || null,
        categoryId: form.categoryId,
        description: form.description,
        amount: Number(form.amount),
        paymentMethod: form.paymentMethod,
        reference: form.reference,
        paidTo: form.paidTo,
      }
      let expenseId: string
      let message: string | undefined
      if (editing) {
        const result = await updateExpense({ ...payload, id: editing.id, reason: form.reason })
        if (!result.success) return void toast.error(result.error)
        expenseId = editing.id
        message = result.message
      } else {
        const result = await createExpense({ ...payload, repeatMonthly: form.repeatMonthly })
        if (!result.success) return void toast.error(result.error)
        expenseId = result.id
        message = result.message
      }
      if (file) {
        try {
          await uploadReceipt(expenseId, file)
        } catch (error) {
          toast.error(`The expense was saved, but the receipt was not: ${error instanceof Error ? error.message : "upload failed"}`)
        }
      }
      toast.success(message ?? "Saved.")
      setShowForm(false)
      setEditing(null)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  async function onVoid(row: ExpenseRow) {
    const reason = window.prompt(`Void "${row.description}" (${formatLKR(row.amount)})?\nWhy is it being voided?`)
    if (!reason?.trim()) return
    const result = await voidExpense({ id: row.id, reason })
    if (result.success) {
      toast.success(result.message ?? "Voided.")
      router.refresh()
    } else toast.error(result.error)
  }

  async function openReceipt(row: ExpenseRow) {
    const result = await getExpenseReceiptUrl(row.id)
    if (result.success) window.open(result.url, "_blank", "noopener,noreferrer")
    else toast.error(result.error)
  }

  async function recordDue(id: string, fallback: number, method: ExpensePaymentMethod) {
    const amount = Number(dueAmounts[id] ?? fallback)
    const result = await recordRecurringPayment({ recurringId: id, expenseDate: today, amount, paymentMethod: method })
    if (result.success) {
      toast.success(result.message ?? "Payment recorded.")
      router.refresh()
    } else toast.error(result.error)
  }

  async function changeDefaultAmount(id: string) {
    const r = data.recurring.find((item) => item.id === id)
    if (!r) return
    const answer = window.prompt(`New monthly amount for "${r.description}"`, String(r.amount))
    if (answer === null) return
    const result = await saveRecurringExpense({ id, branchId: r.branchId, categoryId: r.categoryId, description: r.description, amount: Number(answer), paymentMethod: r.paymentMethod, paidTo: r.paidTo })
    if (result.success) router.refresh()
    else toast.error(result.error)
  }

  async function toggleRecurring(id: string, isActive: boolean) {
    const result = await setRecurringExpenseActive({ id, isActive })
    if (result.success) router.refresh()
    else toast.error(result.error)
  }

  async function addIncome(event: React.FormEvent) {
    event.preventDefault()
    const result = await createOtherIncome({ ...income, branchId: income.branchId || null, amount: Number(income.amount) })
    if (result.success) {
      toast.success(result.message ?? "Recorded.")
      setIncome({ ...income, description: "", amount: "", reference: "" })
      router.refresh()
    } else toast.error(result.error)
  }

  async function onVoidIncome(id: string, description: string) {
    const reason = window.prompt(`Void "${description}"?\nWhy is it being voided?`)
    if (!reason?.trim()) return
    const result = await voidOtherIncome({ id, reason })
    if (result.success) {
      toast.success(result.message ?? "Voided.")
      router.refresh()
    } else toast.error(result.error)
  }

  function exportCsv() {
    downloadCsv(`expenses_${data.month}`, [
      ["Date", "Branch", "Category", "Description", "Paid to", "Payment method", "Reference", "Amount (Rs.)", "Status", "Void reason"],
      ...data.rows.map((r) => [r.expenseDate, r.branchName, r.categoryName, r.description, r.paidTo ?? "", EXPENSE_PAYMENT_LABELS[r.paymentMethod], r.reference ?? "", r.amount, r.status, r.voidReason ?? ""]),
      [],
      ["Totals per category", "", "", "", "", "", "Entries", "Amount (Rs.)"],
      ...data.byCategory.map((c) => [c.categoryName, "", "", "", "", "", c.count, c.total]),
      ["Total", "", "", "", "", "", data.byCategory.reduce((s, c) => s + c.count, 0), data.total],
    ])
  }

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }))

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 border-b pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><Receipt className="size-6 text-primary" /> Expenses</h1>
          <p className="text-sm text-muted-foreground">
            The dealership&apos;s running costs. Staff pay and GRN transport are not entered here: the Profit &amp; Loss reads them from payroll and the GRNs. Owner only.
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={exportCsv} data-testid="export-expenses"><Download className="size-3.5" /> CSV</Button>
          <Button type="button" size="sm" onClick={startAdd} data-testid="add-expense"><Plus className="size-3.5" /> Add expense</Button>
        </div>
      </header>

      {due.length > 0 && (
        <Card data-testid="due-this-month">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Repeat className="size-4" /> Due this month</CardTitle>
            <CardDescription>Monthly costs. Nothing is recorded until you press Record payment.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead>Expense</TableHead><TableHead>Category</TableHead><TableHead>Branch</TableHead>
                    <TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {due.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.description}{r.paidTo ? <span className="block text-xs font-normal text-muted-foreground">{r.paidTo}</span> : null}</TableCell>
                      <TableCell>{r.categoryName}</TableCell>
                      <TableCell>{r.branchName}</TableCell>
                      <TableCell className="text-right">
                        {r.paidThisMonth ? (
                          <span className="tabular-nums">{formatLKR(r.paidAmount ?? r.amount)}</span>
                        ) : (
                          <Input aria-label={`Amount for ${r.description}`} type="number" min="0" step="0.01" className="ml-auto h-8 w-32 text-right" value={dueAmounts[r.id] ?? String(r.amount)} onChange={(e) => setDueAmounts({ ...dueAmounts, [r.id]: e.target.value })} />
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {r.paidThisMonth ? (
                          <Badge variant="secondary">Paid this month</Badge>
                        ) : (
                          <div className="flex justify-end gap-1">
                            <Button type="button" size="sm" onClick={() => void recordDue(r.id, r.amount, r.paymentMethod)} data-testid="record-recurring">Record payment</Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => void changeDefaultAmount(r.id)}>Change amount</Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => void toggleRecurring(r.id, false)}>Stop</Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {showForm && (
        <Card data-testid="expense-form">
          <CardHeader><CardTitle>{editing ? "Edit expense" : "Add expense"}</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1"><Label htmlFor="ex-date" className="text-xs">Date</Label><Input id="ex-date" type="date" max={today} required value={form.expenseDate} onChange={(e) => set("expenseDate", e.target.value)} /></div>
              <div className="space-y-1">
                <Label htmlFor="ex-branch" className="text-xs">Branch</Label>
                <select id="ex-branch" className={selectClass} value={form.branchId} onChange={(e) => set("branchId", e.target.value)}>
                  <option value="">All branches</option>
                  {data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ex-cat" className="text-xs">Category</Label>
                <select id="ex-cat" className={selectClass} required value={form.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                  {activeCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="space-y-1"><Label htmlFor="ex-amount" className="text-xs">Amount (Rs.)</Label><Input id="ex-amount" type="number" min="0" step="0.01" required value={form.amount} onChange={(e) => set("amount", e.target.value)} /></div>
              <div className="space-y-1 sm:col-span-2"><Label htmlFor="ex-desc" className="text-xs">Description</Label><Input id="ex-desc" required maxLength={300} value={form.description} onChange={(e) => set("description", e.target.value)} /></div>
              <div className="space-y-1">
                <Label htmlFor="ex-method" className="text-xs">Payment method</Label>
                <select id="ex-method" className={selectClass} value={form.paymentMethod} onChange={(e) => set("paymentMethod", e.target.value as ExpensePaymentMethod)}>
                  {EXPENSE_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{EXPENSE_PAYMENT_LABELS[m]}</option>)}
                </select>
              </div>
              <div className="space-y-1"><Label htmlFor="ex-ref" className="text-xs">Reference (cheque / slip no.)</Label><Input id="ex-ref" maxLength={100} value={form.reference} onChange={(e) => set("reference", e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="ex-paid" className="text-xs">Paid to</Label><Input id="ex-paid" maxLength={120} value={form.paidTo} onChange={(e) => set("paidTo", e.target.value)} /></div>
              <div className="space-y-1">
                <Label htmlFor="ex-file" className="text-xs">Receipt photo (optional)</Label>
                <Input id="ex-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </div>
              {editing ? (
                <div className="space-y-1 sm:col-span-2"><Label htmlFor="ex-reason" className="text-xs">Reason for the change</Label><Input id="ex-reason" required maxLength={300} value={form.reason} onChange={(e) => set("reason", e.target.value)} /></div>
              ) : (
                <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={form.repeatMonthly} onChange={(e) => set("repeatMonthly", e.target.checked)} /> Repeats every month (e.g. rent): list it under &quot;Due this month&quot;</label>
              )}
              <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
                <Button type="submit" disabled={busy}>{busy ? "Saving..." : editing ? "Save changes" : "Record expense"}</Button>
                <Button type="button" variant="ghost" onClick={() => { setShowForm(false); setEditing(null) }}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-4">
          <div className="space-y-1"><Label htmlFor="exf-month" className="text-xs">Month</Label><Input id="exf-month" type="month" className="h-9" value={data.month} onChange={(e) => e.target.value && go({ month: e.target.value })} /></div>
          <div className="space-y-1">
            <Label htmlFor="exf-branch" className="text-xs">Branch</Label>
            <select id="exf-branch" className={selectClass} value={filters.branch} onChange={(e) => go({ branch: e.target.value })}>
              <option value="">All</option>
              <option value="shared">All-branches expenses only</option>
              {data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="exf-cat" className="text-xs">Category</Label>
            <select id="exf-cat" className={selectClass} value={filters.categoryId} onChange={(e) => go({ category: e.target.value })}>
              <option value="">All</option>
              {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="flex items-end text-sm text-muted-foreground">Total for {data.monthLabel}: <span className="ml-1 font-semibold text-foreground" data-testid="expenses-total">{formatLKR(data.total)}</span></div>
        </CardContent>
      </Card>

      {data.byCategory.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {data.byCategory.map((c) => (
            <div key={c.categoryId} className="rounded-lg border bg-card p-3">
              <div className="text-xs text-muted-foreground">{c.categoryName} ({c.count})</div>
              <div className="text-lg font-semibold tabular-nums">{formatLKR(c.total)}</div>
            </div>
          ))}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead>Date</TableHead><TableHead>Category</TableHead><TableHead>Description</TableHead><TableHead>Branch</TableHead>
              <TableHead>Method</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">No expenses for these filters.</TableCell></TableRow>
            ) : data.rows.map((r) => (
              <TableRow key={r.id} className={r.status === "VOIDED" ? "text-muted-foreground line-through" : undefined}>
                <TableCell className="whitespace-nowrap">{r.expenseDate}</TableCell>
                <TableCell>{r.categoryName}</TableCell>
                <TableCell>
                  {r.description}
                  {(r.paidTo || r.reference) && <span className="block text-xs text-muted-foreground">{[r.paidTo, r.reference ? `ref ${r.reference}` : null].filter(Boolean).join(" · ")}</span>}
                  {r.status === "VOIDED" && <span className="block text-xs no-underline">Voided: {r.voidReason}</span>}
                </TableCell>
                <TableCell>{r.branchName}</TableCell>
                <TableCell>{EXPENSE_PAYMENT_LABELS[r.paymentMethod]}</TableCell>
                <TableCell className="text-right tabular-nums">{formatLKR(r.amount)}</TableCell>
                <TableCell className="text-right">
                  {r.status === "ACTIVE" && (
                    <div className="flex justify-end gap-1">
                      {r.hasReceipt && <Button type="button" size="sm" variant="ghost" title="View receipt" onClick={() => void openReceipt(r)}><ExternalLink className="size-3.5" /></Button>}
                      <Button type="button" size="sm" variant="ghost" title="Edit" onClick={() => startEdit(r)}><Pencil className="size-3.5" /></Button>
                      <Button type="button" size="sm" variant="ghost" title="Void" onClick={() => void onVoid(r)}><Undo2 className="size-3.5" /></Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {data.recurring.some((r) => !r.isActive) && (
        <Card>
          <CardHeader><CardTitle className="text-base">Stopped monthly expenses</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {data.recurring.filter((r) => !r.isActive).map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 rounded border px-3 py-1.5">
                <span>{r.description} ({formatLKR(r.amount)}, {r.categoryName})</span>
                <Button type="button" size="sm" variant="outline" onClick={() => void toggleRecurring(r.id, true)}>Resume</Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card data-testid="other-income">
        <CardHeader>
          <CardTitle>Other income - {data.monthLabel}</CardTitle>
          <CardDescription>Optional. Money that is not from sales or commissions (interest, scrap sales ...). It is added to the Profit &amp; Loss. Total {formatLKR(data.otherIncomeTotal)}.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={addIncome} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <Input aria-label="Date" type="date" max={today} required value={income.incomeDate} onChange={(e) => setIncome({ ...income, incomeDate: e.target.value })} />
            <select aria-label="Branch" className={selectClass} value={income.branchId} onChange={(e) => setIncome({ ...income, branchId: e.target.value })}>
              <option value="">All branches</option>
              {data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <Input aria-label="Description" className="lg:col-span-2" placeholder="Description" required maxLength={300} value={income.description} onChange={(e) => setIncome({ ...income, description: e.target.value })} />
            <Input aria-label="Amount" type="number" min="0" step="0.01" placeholder="Amount (Rs.)" required value={income.amount} onChange={(e) => setIncome({ ...income, amount: e.target.value })} />
            <Button type="submit">Add income</Button>
          </form>
          {data.otherIncome.length > 0 && (
            <ul className="divide-y rounded-lg border text-sm">
              {data.otherIncome.map((i) => (
                <li key={i.id} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${i.status === "VOIDED" ? "text-muted-foreground line-through" : ""}`}>
                  <span>{i.incomeDate} · {i.description} · {i.branchName}{i.status === "VOIDED" ? ` (voided: ${i.voidReason})` : ""}</span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums">{formatLKR(i.amount)}</span>
                    {i.status === "ACTIVE" && <Button type="button" size="sm" variant="ghost" onClick={() => void onVoidIncome(i.id, i.description)}><Undo2 className="size-3.5" /></Button>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
