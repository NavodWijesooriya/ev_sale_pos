"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { saveRecurringExpense, setRecurringExpenseActive } from "@/app/actions/expenses"
import { SettingsPageHeader } from "@/components/settings/settings-page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatLKR } from "@/lib/currency"
import { EXPENSE_PAYMENT_LABELS, EXPENSE_PAYMENT_METHODS, type ExpenseCategoryRow, type ExpensePaymentMethod, type RecurringExpenseRow } from "@/lib/expenses"

const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"

interface Form {
  id?: string
  branchId: string
  categoryId: string
  description: string
  amount: string
  paymentMethod: ExpensePaymentMethod
  paidTo: string
}

/** Owner only. Configuration of monthly costs; paying them happens on the Expenses page ("Due this month"). */
export function RecurringExpensesManager({ recurring, categories, branches }: { recurring: RecurringExpenseRow[]; categories: ExpenseCategoryRow[]; branches: Array<{ id: string; name: string }> }) {
  const router = useRouter()
  const blank = (): Form => ({ branchId: "", categoryId: categories.find((c) => c.isActive)?.id ?? "", description: "", amount: "", paymentMethod: "BANK", paidTo: "" })
  const [form, setForm] = React.useState<Form | null>(null)
  const [busy, setBusy] = React.useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!form) return
    setBusy(true)
    try {
      const result = await saveRecurringExpense({ id: form.id, branchId: form.branchId || null, categoryId: form.categoryId, description: form.description, amount: Number(form.amount), paymentMethod: form.paymentMethod, paidTo: form.paidTo })
      if (result.success) {
        toast.success(result.message ?? "Saved.")
        setForm(null)
        router.refresh()
      } else toast.error(result.error)
    } finally {
      setBusy(false)
    }
  }

  async function toggle(id: string, isActive: boolean) {
    const result = await setRecurringExpenseActive({ id, isActive })
    if (result.success) router.refresh()
    else toast.error(result.error)
  }

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => (f ? { ...f, [key]: value } : f))

  return (
    <div className="space-y-6">
      <SettingsPageHeader page="recurring-expenses" actions={<Button type="button" onClick={() => setForm(blank())}>Add monthly expense</Button>} />
      {form && (
        <Card>
          <CardHeader><CardTitle>{form.id ? "Edit monthly expense" : "New monthly expense"}</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1 sm:col-span-2 lg:col-span-3"><Label htmlFor="rx-desc" className="text-xs">Description</Label><Input id="rx-desc" required maxLength={200} placeholder="e.g. Showroom rent" value={form.description} onChange={(e) => set("description", e.target.value)} /></div>
              <div className="space-y-1">
                <Label htmlFor="rx-cat" className="text-xs">Category</Label>
                <select id="rx-cat" className={selectClass} required value={form.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                  {categories.filter((c) => c.isActive || c.id === form.categoryId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rx-branch" className="text-xs">Branch</Label>
                <select id="rx-branch" className={selectClass} value={form.branchId} onChange={(e) => set("branchId", e.target.value)}>
                  <option value="">All branches</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div className="space-y-1"><Label htmlFor="rx-amount" className="text-xs">Usual amount (Rs.)</Label><Input id="rx-amount" type="number" min="0" step="0.01" required value={form.amount} onChange={(e) => set("amount", e.target.value)} /></div>
              <div className="space-y-1">
                <Label htmlFor="rx-method" className="text-xs">Usual payment method</Label>
                <select id="rx-method" className={selectClass} value={form.paymentMethod} onChange={(e) => set("paymentMethod", e.target.value as ExpensePaymentMethod)}>
                  {EXPENSE_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{EXPENSE_PAYMENT_LABELS[m]}</option>)}
                </select>
              </div>
              <div className="space-y-1"><Label htmlFor="rx-paid" className="text-xs">Paid to</Label><Input id="rx-paid" maxLength={120} value={form.paidTo} onChange={(e) => set("paidTo", e.target.value)} /></div>
              <div className="flex items-end gap-2">
                <Button type="submit" disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
                <Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Monthly expenses</CardTitle>
          <CardDescription>These only appear under &quot;Due this month&quot; on the Expenses page. Nothing is recorded until you press Record payment there.</CardDescription>
        </CardHeader>
        <CardContent>
          {recurring.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No monthly expenses yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {recurring.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className={r.isActive ? "" : "text-muted-foreground"}>
                    <div className="font-medium">{r.description}{!r.isActive && " (stopped)"}</div>
                    <div className="text-xs text-muted-foreground">{r.categoryName} · {r.branchName} · {formatLKR(r.amount)} · {EXPENSE_PAYMENT_LABELS[r.paymentMethod]}{r.paidTo ? ` · ${r.paidTo}` : ""}</div>
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => setForm({ id: r.id, branchId: r.branchId ?? "", categoryId: r.categoryId, description: r.description, amount: String(r.amount), paymentMethod: r.paymentMethod, paidTo: r.paidTo ?? "" })}>Edit</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => void toggle(r.id, !r.isActive)}>{r.isActive ? "Stop" : "Resume"}</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
