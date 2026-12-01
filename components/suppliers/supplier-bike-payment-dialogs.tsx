"use client"

import * as React from "react"
import { LoaderCircle, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import {
  assignGrnSupplier,
  editBikePayment,
  recordSupplierBikePayments,
  updateBikePrice,
  voidBikePayment,
} from "@/app/actions/supplier-bike-payments"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  EPSILON,
  PAY_METHODS,
  payMethodLabel,
  round2,
  type BikePaymentLine,
  type PayMethod,
  type SupplierBikeRow,
} from "@/lib/supplier-bike-payments"
import { formatDate, formatMoney, nativeSelectClass, todayISO } from "./shared"

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
      <span>{children}</span>
    </p>
  )
}

function Confirm({ id, checked, onChange, children }: { id: string; checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-2 text-sm">
      <input id={id} type="checkbox" className="mt-1 size-4" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

const bikeLabel = (row: SupplierBikeRow) => `${row.modelName} · ${row.chassisNumber}`

// ---------------------------------------------------------------------------------------------
// Pay (one bike, or several sold bikes of one supplier)
// ---------------------------------------------------------------------------------------------

export function PayDialog({ rows, onClose, onDone }: { rows: SupplierBikeRow[]; onClose: () => void; onDone: () => void }) {
  const [amounts, setAmounts] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.payableId, String(Math.max(0, r.balance))])),
  )
  const [date, setDate] = React.useState(todayISO())
  const [method, setMethod] = React.useState<PayMethod>("BankTransfer")
  const [reference, setReference] = React.useState("")
  const [bankName, setBankName] = React.useState("")
  const [note, setNote] = React.useState("")
  const [confirmAdvance, setConfirmAdvance] = React.useState(false)
  const [confirmOverpay, setConfirmOverpay] = React.useState(false)
  const [saving, setSaving] = React.useState(false)

  const lines = rows.map((row) => {
    const amount = Number(amounts[row.payableId])
    return { row, amount: Number.isFinite(amount) ? round2(amount) : Number.NaN }
  })
  const total = round2(lines.reduce((sum, l) => sum + (Number.isFinite(l.amount) ? l.amount : 0), 0))
  const unsold = lines.filter((l) => !l.row.sale)
  const over = lines.filter((l) => l.row.sale && l.amount > l.row.balance + EPSILON)
  const invalid = lines.some((l) => !Number.isFinite(l.amount) || l.amount <= 0)
  const blocked = invalid || (unsold.length > 0 && !confirmAdvance) || (over.length > 0 && !confirmOverpay) || (method === "CHEQUE" && (!reference.trim() || !bankName.trim()))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await recordSupplierBikePayments({
        items: lines.map((l) => ({ payableId: l.row.payableId, amount: l.amount })),
        paymentDate: date,
        method,
        referenceNo: reference.trim() || undefined,
        bankName: method === "CHEQUE" ? bankName.trim() : undefined,
        note: note.trim() || undefined,
        confirmAdvance,
        confirmOverpay,
      })
      if (!result.success) return void toast.error(result.message)
      toast.success(result.message)
      onDone()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record the payment.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{rows.length > 1 ? `Pay ${rows.length} bikes` : "Pay supplier"}</DialogTitle>
          <DialogDescription>
            {rows[0]?.supplierName ?? "Supplier"}
            {rows.length > 1 ? ": one payment, saved as a separate line for each bike." : `: ${bikeLabel(rows[0])}`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            {lines.map(({ row }) => (
              <div key={row.payableId} className="grid grid-cols-[1fr_9rem] items-center gap-2">
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium">{bikeLabel(row)}</p>
                  <p className="text-xs text-muted-foreground">
                    Total {formatMoney(row.total)} · paid {formatMoney(row.paid)} · balance {formatMoney(row.balance)}
                  </p>
                </div>
                <Input
                  aria-label={`Amount for ${row.chassisNumber}`}
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amounts[row.payableId]}
                  onChange={(e) => setAmounts((prev) => ({ ...prev, [row.payableId]: e.target.value }))}
                  required
                />
              </div>
            ))}
            {rows.length > 1 && <p className="text-right text-sm font-semibold">Total payment: {formatMoney(total)}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sbp-date">{method === "CHEQUE" ? "Cheque date * (post-dated allowed)" : "Date *"}</Label>
              <Input id="sbp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sbp-method">Method *</Label>
              <select id="sbp-method" className={nativeSelectClass} value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
                {PAY_METHODS.map((m) => <option key={m} value={m}>{payMethodLabel(m)}</option>)}
              </select>
            </div>
            <div className={`space-y-1.5 ${method === "CHEQUE" ? "" : "sm:col-span-2"}`}>
              <Label htmlFor="sbp-ref">{method === "CHEQUE" ? "Cheque number *" : "Reference no."}</Label>
              <Input id="sbp-ref" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} required={method === "CHEQUE"} />
            </div>
            {method === "CHEQUE" && (
              <div className="space-y-1.5">
                <Label htmlFor="sbp-bank">Bank *</Label>
                <Input id="sbp-bank" maxLength={120} value={bankName} onChange={(e) => setBankName(e.target.value)} required />
              </div>
            )}
            {method === "CHEQUE" && (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                One cheque is issued for the whole payment{rows.length > 1 ? ` (${rows.length} bikes)` : ""}. Track it in Cheque Management; if it bounces or is cancelled, these payments are voided automatically.
              </p>
            )}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="sbp-note">Note</Label>
              <Textarea id="sbp-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>

          {unsold.length > 0 && (
            <div className="space-y-2">
              <Warning>
                {unsold.length === 1 ? "This bike has not been sold yet." : `${unsold.length} bikes have not been sold yet.`} Paying now is an advance to the supplier.
              </Warning>
              <Confirm id="sbp-advance" checked={confirmAdvance} onChange={setConfirmAdvance}>I understand, record it as an advance.</Confirm>
            </div>
          )}
          {over.length > 0 && (
            <div className="space-y-2">
              <Warning>This pays more than the balance on {over.map((l) => l.row.chassisNumber).join(", ")}.</Warning>
              <Confirm id="sbp-over" checked={confirmOverpay} onChange={setConfirmOverpay}>I confirm the overpayment.</Confirm>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving || blocked}>
              {saving && <LoaderCircle className="size-4 animate-spin" />} Record payment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------------------------
// Price / RMV
// ---------------------------------------------------------------------------------------------

export function PriceDialog({ row, canEditSoldPrice, onClose, onDone }: { row: SupplierBikeRow; canEditSoldPrice: boolean; onClose: () => void; onDone: () => void }) {
  const [unitPrice, setUnitPrice] = React.useState(String(row.unitPrice))
  const [rmv, setRmv] = React.useState(String(row.rmvCharge))
  const [reason, setReason] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const newTotal = round2((Number(unitPrice) || 0) + (Number(rmv) || 0))
  const belowPaid = row.paid > newTotal + EPSILON
  // Already sold: the invoice never changes; only the owner may change the supplier price (the server enforces it too).
  const sold = Boolean(row.sale)
  const unitLocked = sold && !canEditSoldPrice

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await updateBikePrice({
        payableId: row.payableId,
        unitPrice: Number(unitPrice),
        rmvCharge: Number(rmv),
        expectedVersion: row.version,
        reason: reason.trim() || undefined,
        confirmSold: sold ? true : undefined,
      })
      if (!result.success) return void toast.error(result.message)
      toast.success(result.message)
      onDone()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the price.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Unit price and RMV charge</DialogTitle>
          <DialogDescription>{bikeLabel(row)}. The change is recorded in the audit log.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sbp-unit">Unit price (Rs.)</Label>
              <Input id="sbp-unit" type="number" min="0" step="0.01" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required readOnly={unitLocked} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sbp-rmv">RMV charges (Rs.)</Label>
              <Input id="sbp-rmv" type="number" min="0" step="0.01" value={rmv} onChange={(e) => setRmv(e.target.value)} required />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">Total value: <span className="font-semibold text-foreground">{formatMoney(newTotal)}</span> · paid {formatMoney(row.paid)}</p>
          <div className="space-y-1.5">
            <Label htmlFor="sbp-reason">Reason {belowPaid ? "*" : "(optional)"}</Label>
            <Input id="sbp-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} required={belowPaid} />
          </div>
          {sold && (
            <Warning>
              <span data-testid="sold-warning">
                This bike is already sold at {formatMoney(row.soldPrice ?? 0)} — the customer invoice will not change.
                {unitLocked ? " Only the owner can change its unit price." : " Changing the unit price only changes what the supplier is paid."}
              </span>
            </Warning>
          )}
          {!sold && <p className="text-xs text-muted-foreground">POS sells this bike at its unit price while it is in stock.</p>}
          {belowPaid && <Warning>The new total is lower than what has already been paid for this bike.</Warning>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving && <LoaderCircle className="size-4 animate-spin" />} Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------------------------
// Edit / void a payment
// ---------------------------------------------------------------------------------------------

export function EditPaymentDialog({ row, payment, onClose, onDone }: { row: SupplierBikeRow; payment: BikePaymentLine; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = React.useState(String(payment.amount))
  const [date, setDate] = React.useState(payment.paymentDate.slice(0, 10))
  // Cheques are created by recording a new payment, so an edit never moves a payment onto CHEQUE.
  const [method, setMethod] = React.useState<PayMethod>(payment.method === "CHEQUE" ? "BankTransfer" : (payment.method as PayMethod))
  const [reference, setReference] = React.useState(payment.referenceNo ?? "")
  const [note, setNote] = React.useState(payment.note ?? "")
  const [reason, setReason] = React.useState("")
  const [confirmOverpay, setConfirmOverpay] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const newPaid = round2(row.paid - payment.amount + (Number(amount) || 0))
  const overpay = !!row.sale && newPaid > row.total + EPSILON

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await editBikePayment({
        paymentId: payment.id,
        amount: Number(amount),
        paymentDate: date,
        method,
        referenceNo: reference.trim() || undefined,
        note: note.trim() || undefined,
        reason: reason.trim(),
        confirmOverpay,
      })
      if (!result.success) return void toast.error(result.message)
      toast.success(result.message)
      onDone()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the payment.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit payment</DialogTitle>
          <DialogDescription>{bikeLabel(row)}. A reason is required and the change is audit logged.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ep-amount">Amount (Rs.)</Label>
              <Input id="ep-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ep-date">Date</Label>
              <Input id="ep-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ep-method">Method</Label>
              <select id="ep-method" className={nativeSelectClass} value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
                {PAY_METHODS.filter((m) => m !== "CHEQUE").map((m) => <option key={m} value={m}>{payMethodLabel(m)}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ep-ref">Reference no.</Label>
              <Input id="ep-ref" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ep-note">Note</Label>
            <Input id="ep-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ep-reason">Reason for the change *</Label>
            <Input id="ep-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} />
          </div>
          {overpay && (
            <div className="space-y-2">
              <Warning>This pays more than the total value of the bike ({formatMoney(row.total)}).</Warning>
              <Confirm id="ep-over" checked={confirmOverpay} onChange={setConfirmOverpay}>I confirm the overpayment.</Confirm>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving || (overpay && !confirmOverpay)}>{saving && <LoaderCircle className="size-4 animate-spin" />} Save changes</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function VoidPaymentDialog({ row, payment, onClose, onDone }: { row: SupplierBikeRow; payment: BikePaymentLine; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await voidBikePayment({ paymentId: payment.id, reason: reason.trim() })
      if (!result.success) return void toast.error(result.message)
      toast.success(result.message)
      onDone()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not void the payment.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Void payment</DialogTitle>
          <DialogDescription>
            {bikeLabel(row)}: {formatMoney(payment.amount)} on {formatDate(payment.paymentDate)}. It stays in the history but no longer counts as paid.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="vp-reason">Reason *</Label>
            <Input id="vp-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="destructive" disabled={saving}>{saving && <LoaderCircle className="size-4 animate-spin" />} Void payment</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------------------------
// Supplier of a GRN
// ---------------------------------------------------------------------------------------------

export function AssignSupplierDialog({
  row,
  suppliers,
  onClose,
  onDone,
}: {
  row: SupplierBikeRow
  suppliers: Array<{ id: string; name: string }>
  onClose: () => void
  onDone: () => void
}) {
  const [supplierId, setSupplierId] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await assignGrnSupplier({ grnId: row.grnId, supplierId })
      if (!result.success) return void toast.error(result.message)
      toast.success(result.message)
      onDone()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not set the supplier.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Supplier of GRN {row.grnNumber}</DialogTitle>
          <DialogDescription>Applies to every bike on this GRN.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <select aria-label="Supplier" className={nativeSelectClass} value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
            <option value="">Select a supplier</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving || !supplierId}>{saving && <LoaderCircle className="size-4 animate-spin" />} Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
