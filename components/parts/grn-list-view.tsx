"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronDown, ChevronRight, Download, LoaderCircle, Plus } from "lucide-react"
import { toast } from "sonner"
import { editPartsGrn, getPartsGrns, voidPartsGrn, type PartsGrnList, type PartsGrnRow } from "@/app/actions/parts-grn"
import { formatDate, formatMoney, nativeSelectClass } from "@/components/suppliers/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { PAYABLE_STATUS_LABELS, PART_KINDS, type PartKind } from "@/lib/parts"

export function PayStatusBadge({ status }: { status: PartsGrnRow["payStatus"] }) {
  if (status === "PAID_NOW") return <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">Paid now</Badge>
  const label = PAYABLE_STATUS_LABELS[status]
  if (status === "PAID") return <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">{label}</Badge>
  if (status === "OVERDUE") return <Badge variant="destructive">{label}</Badge>
  if (status === "PARTLY_PAID") return <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400">{label}</Badge>
  return <Badge variant="secondary">{label}</Badge>
}

export function PartsGrnListView({ kind, initial }: { kind: PartKind; initial: PartsGrnList }) {
  const title = PART_KINDS[kind].title
  const [data, setData] = React.useState(initial)
  const [q, setQ] = React.useState("")
  const [sourceId, setSourceId] = React.useState("")
  const [mode, setMode] = React.useState<"" | "CREDIT" | "PAID_NOW">("")
  const [status, setStatus] = React.useState<"" | "ACTIVE" | "VOIDED">("")
  const [from, setFrom] = React.useState("")
  const [to, setTo] = React.useState("")
  const [loading, setLoading] = React.useState(false)
  const [reload, setReload] = React.useState(0)
  const [open, setOpen] = React.useState<string | null>(null)
  const [voiding, setVoiding] = React.useState<PartsGrnRow | null>(null)
  const [editing, setEditing] = React.useState<PartsGrnRow | null>(null)
  const [reason, setReason] = React.useState("")
  const [invoiceNo, setInvoiceNo] = React.useState("")
  const [date, setDate] = React.useState("")
  const [note, setNote] = React.useState("")
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      getPartsGrns(kind, { q, sourceId: sourceId || undefined, paymentMode: mode || undefined, status: status || undefined, from: from || undefined, to: to || undefined })
        .then((next) => !cancelled && setData(next))
        .catch((error) => toast.error(error instanceof Error ? error.message : "Could not load GRNs."))
        .finally(() => !cancelled && setLoading(false))
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [kind, q, sourceId, mode, status, from, to, reload])

  async function confirmVoid() {
    if (!voiding) return
    setBusy(true)
    try {
      const result = await voidPartsGrn({ kind, id: voiding.id, reason })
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

  async function saveEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    setBusy(true)
    try {
      const result = await editPartsGrn({ kind, id: editing.id, invoiceNo: invoiceNo || null, note: note || null, grnDate: date, reason })
      if (!result.success) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      setEditing(null)
      setReason("")
      setReload((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  function startEdit(g: PartsGrnRow) {
    setEditing(g)
    setInvoiceNo(g.invoiceNo ?? "")
    setNote(g.note ?? "")
    setDate(g.date)
    setReason("")
  }

  function exportCsv() {
    downloadCsv(`${kind}_grns.csv`, [
      ["GRN", "Date", "Source", "Branch", "Invoice", "Payment", "Due date", "Total", "Paid", "Balance", "Status"],
      ...data.rows.map((g) => [g.grnNumber, g.date, g.sourceName, g.branchName, g.invoiceNo ?? "", g.paymentMode === "CREDIT" ? "Credit" : `Paid now (${g.paidMethod ?? ""})`, g.dueDate ?? "", g.total, g.paid, g.balance, g.status === "VOIDED" ? "Voided" : g.payStatus]),
    ])
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}: GRNs</h1>
          <p className="text-sm text-muted-foreground">Goods received from suppliers (on credit) and outside vendors (paid now).</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={exportCsv}><Download className="size-3.5" /> CSV</Button>
          {data.canManage && (
            <Link href={`/dashboard/parts/${kind}/grn/new`} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90" data-testid="new-grn">
              <Plus className="size-4" /> New GRN
            </Link>
          )}
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="space-y-1">
            <Label htmlFor="gl-q" className="text-xs">Search</Label>
            <Input id="gl-q" className="w-52" placeholder="GRN, invoice, source" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="gl-src" className="text-xs">Source</Label>
            <select id="gl-src" className={`${nativeSelectClass} w-48`} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
              <option value="">All</option>
              <optgroup label="Suppliers">{data.sources.filter((s) => s.kind === "supplier").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
              <optgroup label="Outside vendors">{data.sources.filter((s) => s.kind === "vendor").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="gl-mode" className="text-xs">Payment</Label>
            <select id="gl-mode" className={`${nativeSelectClass} w-36`} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="">All</option><option value="CREDIT">Credit</option><option value="PAID_NOW">Paid now</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="gl-status" className="text-xs">Status</Label>
            <select id="gl-status" className={`${nativeSelectClass} w-32`} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="">All</option><option value="ACTIVE">Active</option><option value="VOIDED">Voided</option>
            </select>
          </div>
          <div className="space-y-1"><Label htmlFor="gl-from" className="text-xs">From</Label><Input id="gl-from" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="gl-to" className="text-xs">To</Label><Input id="gl-to" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          {loading && <LoaderCircle className="mb-2 size-4 animate-spin text-muted-foreground" />}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>GRN</TableHead><TableHead>Date</TableHead><TableHead>Source</TableHead><TableHead>Branch</TableHead><TableHead>Invoice</TableHead>
                <TableHead>Payment</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Balance</TableHead><TableHead>Status</TableHead>
                {data.canManage && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.length === 0 && <TableRow><TableCell colSpan={11} className="py-8 text-center text-muted-foreground">No GRNs found.</TableCell></TableRow>}
              {data.rows.map((g) => (
                <React.Fragment key={g.id}>
                  <TableRow data-testid="grn-row" className={g.status === "VOIDED" ? "opacity-60" : ""}>
                    <TableCell>
                      <button type="button" aria-label="Show lines" onClick={() => setOpen(open === g.id ? null : g.id)}>
                        {open === g.id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                      </button>
                    </TableCell>
                    <TableCell className="font-mono text-xs font-medium">{g.grnNumber}</TableCell>
                    <TableCell>{formatDate(g.date)}</TableCell>
                    <TableCell>{g.sourceName} <Badge variant="outline" className="ml-1">{g.sourceKind === "vendor" ? "Vendor" : "Supplier"}</Badge></TableCell>
                    <TableCell>{g.branchName}</TableCell>
                    <TableCell>{g.invoiceNo ?? "-"}</TableCell>
                    <TableCell>{g.paymentMode === "CREDIT" ? `Credit, due ${formatDate(g.dueDate)}` : `Paid now (${g.paidMethod ?? "-"})`}</TableCell>
                    <TableCell className="text-right">{formatMoney(g.total)}</TableCell>
                    <TableCell className="text-right">{formatMoney(g.balance)}</TableCell>
                    <TableCell>{g.status === "VOIDED" ? <Badge variant="destructive">Voided</Badge> : <PayStatusBadge status={g.payStatus} />}</TableCell>
                    {data.canManage && (
                      <TableCell className="space-x-2 text-right">
                        {g.status === "ACTIVE" && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => startEdit(g)}>Edit</Button>
                            <Button size="sm" variant="outline" onClick={() => { setVoiding(g); setReason("") }}>Void</Button>
                          </>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                  {open === g.id && (
                    <TableRow>
                      <TableCell />
                      <TableCell colSpan={10} className="bg-muted/30">
                        {g.voidReason && <p className="mb-2 text-sm text-red-600">Voided: {g.voidReason}</p>}
                        <Table>
                          <TableHeader>
                            <TableRow><TableHead>Item</TableHead><TableHead className="text-right">Qty</TableHead>{data.isOwner && <TableHead className="text-right">List</TableHead>}{data.isOwner && <TableHead className="text-right">Unit cost</TableHead>}<TableHead className="text-right">Selling price</TableHead></TableRow>
                          </TableHeader>
                          <TableBody>
                            {g.lines.map((l) => (
                              <TableRow key={l.itemId}>
                                <TableCell>{l.sku} {l.name}</TableCell>
                                <TableCell className="text-right">{l.quantity}</TableCell>
                                {data.isOwner && <TableCell className="text-right">{l.listPrice == null ? "-" : formatMoney(l.listPrice)}</TableCell>}
                                {data.isOwner && <TableCell className="text-right">{formatMoney(l.unitCost)}</TableCell>}
                                <TableCell className="text-right">{formatMoney(l.sellingPrice)}{l.updatedPrice ? " (updated)" : ""}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                        {g.note && <p className="mt-2 text-xs text-muted-foreground">Note: {g.note}</p>}
                        <p className="mt-1 text-xs text-muted-foreground">Entered by {g.createdByName}</p>
                      </TableCell>
                    </TableRow>
                  )}
                </React.Fragment>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={!!voiding} onOpenChange={(o) => !o && setVoiding(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Void {voiding?.grnNumber}?</DialogTitle>
            <DialogDescription>The received quantities are taken out of stock again. It is refused if that stock was already sold or used, or if payments were made.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="vd-reason">Reason</Label>
            <Input id="vd-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoiding(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy || reason.trim().length < 3} onClick={confirmVoid} data-testid="confirm-void">Void GRN</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit {editing?.grnNumber}</DialogTitle>
            <DialogDescription>Corrects the invoice number, date or note. To change quantities or prices, void the GRN and enter it again.</DialogDescription>
          </DialogHeader>
          <form onSubmit={saveEdit} className="space-y-4">
            <div className="space-y-2"><Label htmlFor="ed-inv">Invoice no.</Label><Input id="ed-inv" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} maxLength={60} /></div>
            <div className="space-y-2"><Label htmlFor="ed-date">Date</Label><Input id="ed-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></div>
            <div className="space-y-2"><Label htmlFor="ed-note">Note</Label><Input id="ed-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></div>
            <div className="space-y-2"><Label htmlFor="ed-reason">Reason for the change</Label><Input id="ed-reason" value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={300} /></div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={busy}>Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
