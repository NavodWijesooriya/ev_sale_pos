"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { LoaderCircle, ReceiptText, UserPlus } from "lucide-react"
import { toast } from "sonner"
import { createPartsSale } from "@/app/actions/parts-sales"
import type { PosCustomer } from "@/app/actions/customers"
import { QuickCustomerDialog } from "@/components/sales/quick-customer-dialog"
import { PartsPicker, draftsProblem, draftsToInput, draftsTotal, type PartDraft } from "@/components/sales/parts-picker"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatLKR } from "@/lib/currency"
import { PARTS_SALE_PAYMENT_METHODS, WALK_IN_CUSTOMER, type PosPartItem } from "@/lib/parts-sale"

const selectClass =
  "h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"

interface CustomerOption {
  id: string
  name: string
  phone: string
  nic?: string | null
}

interface PartsSaleFormProps {
  items: PosPartItem[]
  customers: CustomerOption[]
  branches: Array<{ id: string; name: string }>
  defaultBranchId: string | null
}

/** Parts & accessories only (no bike): customer optional, stock taken from one branch, paid in full now. */
export function PartsSaleForm({ items, customers: serverCustomers, branches, defaultBranchId }: PartsSaleFormProps) {
  const router = useRouter()
  const [branchId, setBranchId] = React.useState(defaultBranchId ?? branches[0]?.id ?? "")
  const [customerId, setCustomerId] = React.useState("")
  const [customerQuery, setCustomerQuery] = React.useState("")
  const [added, setAdded] = React.useState<CustomerOption[]>([])
  const [newCustomerOpen, setNewCustomerOpen] = React.useState(false)
  const [paymentMethod, setPaymentMethod] = React.useState<(typeof PARTS_SALE_PAYMENT_METHODS)[number]>("Cash")
  const [note, setNote] = React.useState("")
  const [drafts, setDrafts] = React.useState<PartDraft[]>([])
  const [busy, setBusy] = React.useState(false)

  const customers = React.useMemo(() => [...added, ...serverCustomers.filter((c) => !added.some((a) => a.id === c.id))], [added, serverCustomers])
  const visibleCustomers = React.useMemo(() => {
    const q = customerQuery.trim().toLowerCase()
    const list = q ? customers.filter((c) => [c.name, c.phone, c.nic ?? ""].some((v) => v.toLowerCase().includes(q))) : customers
    const picked = customers.find((c) => c.id === customerId)
    return picked && !list.some((c) => c.id === picked.id) ? [picked, ...list.slice(0, 99)] : list.slice(0, 100)
  }, [customers, customerQuery, customerId])

  const total = draftsTotal(drafts)
  const problem = draftsProblem(drafts, items, branchId || null)
  const branchName = branches.find((b) => b.id === branchId)?.name ?? null

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (drafts.length === 0) return toast.error("Add at least one item.")
    if (problem) return toast.error(problem)
    setBusy(true)
    try {
      const result = await createPartsSale({ customerId, branchId, paymentMethod, note, lines: draftsToInput(drafts) })
      if (!result.success) return toast.error(result.error)
      toast.success(`Sale completed. Receipt ${result.invoiceNumber} is ready.`)
      router.push(`/dashboard/sales/parts/${result.id}/invoice`)
      router.refresh()
    } catch (error) {
      console.error("Parts sale failed:", error)
      toast.error("Unable to complete this sale. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]" noValidate>
      <div className="space-y-6">
        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle>Customer &amp; branch</CardTitle>
            <CardDescription>A customer is optional. Leave it as Walk-in customer for a quick counter sale.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ps-customer-search">Customer</Label>
              <Input id="ps-customer-search" placeholder="Search name, phone or NIC" value={customerQuery} onChange={(e) => setCustomerQuery(e.target.value)} />
              <select id="ps-customer" aria-label="Customer" className={selectClass} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">{WALK_IN_CUSTOMER}</option>
                {visibleCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.phone}
                  </option>
                ))}
              </select>
              <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setNewCustomerOpen(true)}>
                <UserPlus className="size-4" /> New customer
              </Button>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ps-branch">Branch (stock is taken from here)</Label>
              <select
                id="ps-branch"
                className={selectClass}
                value={branchId}
                onChange={(e) => {
                  setBranchId(e.target.value)
                }}
                disabled={branches.length <= 1}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle>Parts &amp; accessories</CardTitle>
            <CardDescription>Search by SKU, name or category. The price defaults to the item&apos;s selling price.</CardDescription>
          </CardHeader>
          <CardContent>
            <PartsPicker items={items} branchId={branchId || null} branchName={branchName} drafts={drafts} onChange={setDrafts} disabledReason={items.length === 0 ? "No active spare parts or accessories yet. Add items under Spare Parts / Accessories." : !branchId ? "Select a branch first." : null} />
          </CardContent>
        </Card>
      </div>

      <aside className="space-y-6 xl:sticky xl:top-6 xl:self-start">
        <Card className="overflow-hidden rounded-2xl border-primary/15 shadow-md">
          <CardHeader className="bg-primary/[0.04]">
            <CardTitle>Checkout</CardTitle>
            <CardDescription>Paid in full at the counter.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Items</span>
              <span className="font-medium tabular-nums">{drafts.reduce((s, d) => s + (Number(d.quantity) || 0), 0)}</span>
            </div>
            <div className="flex items-end justify-between gap-3 border-t pt-3">
              <span className="text-sm font-semibold">Total due</span>
              <span className="text-2xl font-bold tabular-nums" data-testid="parts-sale-total">
                {formatLKR(total)}
              </span>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ps-method">Payment method</Label>
              <select id="ps-method" className={selectClass} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}>
                {PARTS_SALE_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ps-note">Note (optional)</Label>
              <Input id="ps-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
            </div>
            {problem && drafts.length > 0 && (
              <p role="alert" className="text-xs text-destructive">
                {problem}
              </p>
            )}
            <Button type="submit" className="h-11 w-full gap-2 text-sm font-semibold" disabled={busy || drafts.length === 0 || Boolean(problem)}>
              {busy ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" /> Processing sale...
                </>
              ) : (
                <>
                  <ReceiptText className="size-4" /> Complete sale
                </>
              )}
            </Button>
            <p className="text-center text-[11px] leading-relaxed text-muted-foreground">Stock is checked again, and taken from the branch, when you complete the sale.</p>
          </CardContent>
        </Card>
      </aside>
      <QuickCustomerDialog
        open={newCustomerOpen}
        onOpenChange={setNewCustomerOpen}
        onCustomer={(customer: PosCustomer) => {
          setAdded((current) => (current.some((c) => c.id === customer.id) ? current : [{ id: customer.id, name: customer.name, phone: customer.phone, nic: customer.nic }, ...current]))
          setCustomerId(customer.id)
          setCustomerQuery("")
        }}
      />
    </form>
  )
}
