"use client"

import * as React from "react"
import { ChevronDown, ChevronRight, LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { getPartsPayables, payPartsGrns, voidPartsPayment, type PartsPayableRow, type PartsPayablesOverview } from "@/app/actions/parts-payments"
import { formatDate, formatMoney, nativeSelectClass, todayISO } from "@/components/suppliers/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PAYABLE_STATUS_LABELS, round2 } from "@/lib/parts"

function StatusBadge({ status }: { status: PartsPayableRow["status"] }) {
  const label = PAYABLE_STATUS_LABELS[status]
  if (status === "PAID") return <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">{label}</Badge>
  if (status === "OVERDUE") return <Badge variant="destructive">{label}</Badge>
  if (status === "PARTLY_PAID") return <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400">{label}</Badge>
  return <Badge variant="secondary">{label}</Badge>
}

const PARTS_FILTERS_KEY = "parts-supplier-payments-filters"

export function PartsPaymentsView({ initial }: { initial: PartsPayablesOverview }) {
  const [data, setData] = React.useState(initial)
  const [supplierId, setSupplierId] = React.useState("")
  const [type, setType] = React.useState<"" | "SPARE_PART" | "ACCESSORY">("")
  const [status, setStatus] = React.useState<"" | PartsPayableRow["status"] | "OPEN">("OPEN")
  const [from, setFrom] = React.useState("")
  const [to, setTo] = React.useState("")
  const [loading, setLoading] = React.useState(false)
  const [reload, setReload] = React.useState(0)
  const [selected, setSelected] = React.useState<Record<string, string>>({}) // grnId -> amount
  const [open, setOpen] = React.useState<string | null>(null)
  const [paying, setPaying] = React.useState(false)
  const [method, setMethod] = React.useState<"Cash" | "BankTransfer" | "CHEQUE">("Cash")
  const [date, setDate] = React.useState(todayISO())
  const [reference, setReference] = React.useState("")
  const [bank, setBank] = React.useState("")
  const [note, setNote] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [voiding, setVoiding] = React.useState<{ id: string; label: string } | null>(null)
  const [reason, setReason] = React.useState("")

  // Last filters are remembered for the browser session; "Reset filters" returns to the default (open GRNs, no dates).
  const restored = React.useRef(false)
  React.useEffect(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(PARTS_FILTERS_KEY) ?? "null") as Record<string, string> | null
      if (saved) {
        setSupplierId(saved.supplierId ?? "")
        setType((saved.type ?? "") as typeof type)
        setStatus((saved.status ?? "OPEN") as typeof status)
        setFrom(saved.from ?? "")
        setTo(saved.to ?? "")
      }
    } catch {
      // storage unavailable: default view
    }
    restored.current = true
  }, [])
  React.useEffect(() => {
    if (!restored.current) return
    try {
      window.sessionStorage.setItem(PARTS_FILTERS_KEY, JSON.stringify({ supplierId, type, status, from, to }))
    } catch {
      // ignore
    }
  }, [supplierId, type, status, from, to])
  const isDefault = !supplierId && !type && status === "OPEN" && !from && !to
  function resetFilters() {
    setSupplierId("")
    setType("")
    setStatus("OPEN")
    setFrom("")
    setTo("")
    setSelected({})
  }

  React.useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      getPartsPayables({ supplierId: supplierId || undefined, type: type || undefined, status: status || "ALL", from: from || undefined, to: to || undefined })
        .then((next) => !cancelled && setData(next))
        .catch((error) => toast.error(error instanceof Error ? error.message : "Could not load payables."))
        .finally(() => !cancelled && setLoading(false))
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [supplierId, type, status, from, to, reload])

  const selectedRows = data.rows.filter((r) => r.grnId in selected)
  const selectedSupplier = selectedRows[0]?.supplierId
  const selectedTotal = round2(selectedRows.reduce((s, r) => s + (Number(selected[r.grnId]) || 0), 0))

  function toggle(row: PartsPayableRow) {
    setSelected((cur) => {
      const next = { ...cur }
      if (row.grnId in next) delete next[row.grnId]
      else {
        if (selectedSupplier && selectedSupplier !== row.supplierId) {
          toast.error("Select GRNs of one supplier at a time.")
          return cur
        }
        next[row.grnId] = String(row.balance)
      }
      return next
    })
  }

  async function pay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedSupplier) return
    setBusy(true)
    try {
      const result = await payPartsGrns({
        supplierId: selectedSupplier,
        items: selectedRows.map((r) => ({ grnId: r.grnId, amount: Number(selected[r.grnId]) })),
        method,
        paymentDate: date,
        referenceNo: reference || undefined,
        bankName: method === "CHEQUE" ? bank : undefined,
        note: note || undefined,
      })
      if (!result.success) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      setPaying(false)
      setSelected({})
      setReference("")
      setBank("")
      setNote("")
      setReload((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  async function confirmVoid() {
    if (!voiding) return
    setBusy(true)
    try {
      const result = await voidPartsPayment({ paymentId: voiding.id, reason })
      if (!result.success) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      setVoiding(null)
      setReason("")
      setReload((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Parts supplier payments</h1>
        <p className="text-sm text-muted-foreground">Credit GRNs for spare parts and accessories. Pay one GRN, or several of one supplier together.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card><CardContent className="space-y-1 p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Outstanding</p><p className="text-2xl font-semibold" data-testid="parts-outstanding">{formatMoney(data.totals.outstanding)}</p></CardContent></Card>
        <Card><CardContent className="space-y-1 p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Overdue</p><p className="text-2xl font-semibold text-red-600">{formatMoney(data.totals.overdue)}</p><p className="text-xs text-muted-foreground">{data.totals.overdueCount} GRN(s)</p></CardContent></Card>
        <Card><CardContent className="space-y-1 p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Due in 7 days</p><p className="text-2xl font-semibold">{formatMoney(data.totals.dueThisWeek)}</p></CardContent></Card>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="space-y-1">
            <Label htmlFor="pp-sup" className="text-xs">Supplier</Label>
            <select id="pp-sup" className={`${nativeSelectClass} w-52`} value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setSelected({}) }}>
              <option value="">All suppliers</option>
              {data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pp-type" className="text-xs">Section</Label>
            <select id="pp-type" className={`${nativeSelectClass} w-40`} value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              <option value="">Both</option><option value="SPARE_PART">Spare parts</option><option value="ACCESSORY">Accessories</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pp-status" className="text-xs">Status</Label>
            <select id="pp-status" className={`${nativeSelectClass} w-40`} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="OPEN">Open (owing)</option><option value="OVERDUE">Overdue</option><option value="UNPAID">Unpaid</option><option value="PARTLY_PAID">Partly paid</option><option value="PAID">Paid</option><option value="">All</option>
            </select>
          </div>
          <div className="space-y-1"><Label htmlFor="pp-from" className="text-xs">GRN from</Label><Input id="pp-from" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="pp-to" className="text-xs">GRN to</Label><Input id="pp-to" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <Button type="button" variant="outline" onClick={resetFilters} disabled={isDefault}>Reset filters</Button>
          {loading && <LoaderCircle className="mb-2 size-4 animate-spin text-muted-foreground" />}
          <div className="ml-auto">
            <Button disabled={selectedRows.length === 0} onClick={() => setPaying(true)} data-testid="pay-selected">Pay selected ({selectedRows.length})</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" /><TableHead className="w-8" />
                <TableHead>GRN</TableHead><TableHead>Supplier</TableHead><TableHead>Section</TableHead><TableHead>GRN date</TableHead><TableHead>Due</TableHead>
                <TableHead className="text-right">Total</TableHead><TableHead className="text-right">Paid</TableHead><TableHead className="text-right">Balance</TableHead><TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.length === 0 && <TableRow><TableCell colSpan={11} className="py-8 text-center text-muted-foreground"><div className="space-y-3"><p>No credit GRNs match these filters</p><Button type="button" size="sm" variant="outline" onClick={resetFilters}>Reset filters</Button></div></TableCell></TableRow>}
              {data.rows.map((r) => (
                <React.Fragment key={r.grnId}>
                  <TableRow data-testid="payable-row">
                    <TableCell><input type="checkbox" aria-label={`Select ${r.grnNumber}`} disabled={r.balance <= 0} checked={r.grnId in selected} onChange={() => toggle(r)} /></TableCell>
                    <TableCell>
                      <button type="button" aria-label="Show payments" onClick={() => setOpen(open === r.grnId ? null : r.grnId)}>{open === r.grnId ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</button>
                    </TableCell>
                    <TableCell className="font-mono text-xs font-medium">{r.grnNumber}</TableCell>
                    <TableCell>{r.supplierName}</TableCell>
                    <TableCell>{r.type === "SPARE_PART" ? "Spare parts" : "Accessories"}</TableCell>
                    <TableCell>{formatDate(r.grnDate)}</TableCell>
                    <TableCell>{formatDate(r.dueDate)}</TableCell>
                    <TableCell className="text-right">{formatMoney(r.total)}</TableCell>
                    <TableCell className="text-right">{formatMoney(r.paid)}</TableCell>
                    <TableCell className="text-right font-medium" data-testid="payable-balance">{formatMoney(r.balance)}</TableCell>
                    <TableCell data-testid="payable-status"><StatusBadge status={r.status} /></TableCell>
                  </TableRow>
                  {open === r.grnId && (
                    <TableRow>
                      <TableCell colSpan={2} />
                      <TableCell colSpan={9} className="bg-muted/30">
                        {r.payments.length === 0 && <p className="text-sm text-muted-foreground">No payments yet.</p>}
                        {r.payments.map((p) => (
                          <div key={p.id} className="flex flex-wrap items-center gap-3 py-1 text-sm">
                            <span>{formatDate(p.date)}</span>
                            <span className="font-medium">{formatMoney(p.amount)}</span>
                            <span>{p.method}{p.chequeNumber ? ` ${p.chequeNumber}` : p.reference ? ` (${p.reference})` : ""}</span>
                            {p.status === "VOIDED" ? <Badge variant="destructive">Voided{p.voidReason ? `: ${p.voidReason}` : ""}</Badge> : !p.chequeNumber && (
                              <Button size="sm" variant="outline" onClick={() => { setVoiding({ id: p.id, label: `${formatMoney(p.amount)} on ${r.grnNumber}` }); setReason("") }}>Void</Button>
                            )}
                          </div>
                        ))}
                      </TableCell>
                    </TableRow>
                  )}
                </React.Fragment>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={paying} onOpenChange={setPaying}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Pay {selectedRows[0]?.supplierName}</DialogTitle>
            <DialogDescription>{selectedRows.length} GRN(s). Each amount is capped at its balance.</DialogDescription>
          </DialogHeader>
          <form onSubmit={pay} className="space-y-4">
            <div className="space-y-2">
              {selectedRows.map((r) => (
                <div key={r.grnId} className="flex items-center justify-between gap-3">
                  <span className="text-sm">{r.grnNumber} <span className="text-muted-foreground">(balance {formatMoney(r.balance)})</span></span>
                  <Input aria-label={`Amount for ${r.grnNumber}`} type="number" min={0.01} step="0.01" max={r.balance} className="w-36 text-right" value={selected[r.grnId]} onChange={(e) => setSelected((cur) => ({ ...cur, [r.grnId]: e.target.value }))} required />
                </div>
              ))}
              <p className="text-right text-sm font-semibold">Total {formatMoney(selectedTotal)}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="py-method">Method</Label>
                <select id="py-method" className={nativeSelectClass} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                  <option value="Cash">Cash</option><option value="BankTransfer">Bank transfer</option><option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="py-date">{method === "CHEQUE" ? "Cheque date" : "Payment date"}</Label>
                <Input id="py-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              {method !== "Cash" && (
                <div className="space-y-2">
                  <Label htmlFor="py-ref">{method === "CHEQUE" ? "Cheque number" : "Bank reference"}</Label>
                  <Input id="py-ref" value={reference} onChange={(e) => setReference(e.target.value)} required={method === "CHEQUE"} maxLength={120} />
                </div>
              )}
              {method === "CHEQUE" && (
                <div className="space-y-2">
                  <Label htmlFor="py-bank">Bank</Label>
                  <Input id="py-bank" value={bank} onChange={(e) => setBank(e.target.value)} required maxLength={120} />
                </div>
              )}
            </div>
            <div className="space-y-2"><Label htmlFor="py-note">Note (optional)</Label><Input id="py-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPaying(false)}>Cancel</Button>
              <Button type="submit" disabled={busy || selectedTotal <= 0} data-testid="confirm-pay">{busy && <LoaderCircle className="size-4 animate-spin" />} Record payment</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!voiding} onOpenChange={(o) => !o && setVoiding(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Void payment {voiding?.label}?</DialogTitle><DialogDescription>The GRN balance goes back up.</DialogDescription></DialogHeader>
          <div className="space-y-2"><Label htmlFor="vp-reason">Reason</Label><Input id="vp-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoiding(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy || reason.trim().length < 3} onClick={confirmVoid}>Void payment</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
