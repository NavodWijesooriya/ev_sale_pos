"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { AlertTriangle, ChevronDown, ChevronRight, Download, LoaderCircle } from "lucide-react"
import {
  editPartsCommissionReceipt,
  getPartsCommissionLines,
  recordPartsCommissionReceipt,
  voidPartsCommissionReceipt,
  type PartsCommissionLineRow,
} from "@/app/actions/parts-commission"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"
import type { PartsCommissionReceiptLine, PartsCommissionRow, PartsCommissionStatement, PartsCommissionStatus } from "@/lib/parts-commission-server"

const STATUS_LABEL: Record<PartsCommissionStatus, string> = {
  NONE: "No commission",
  PENDING: "Pending",
  PARTLY: "Partly received",
  RECEIVED: "Received",
  OVER: "Over",
}

const STATUS_STYLE: Record<PartsCommissionStatus, string> = {
  NONE: "border-border text-muted-foreground",
  PENDING: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  PARTLY: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-400",
  RECEIVED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  OVER: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-400",
}

const BASIS_LABEL = { SOLD: "Sold", PURCHASED: "Purchased", MIXED: "Sold + purchased" } as const
const METHOD_LABEL: Record<string, string> = { Cash: "Cash", BankTransfer: "Bank transfer", CHEQUE: "Cheque" }
const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" })
const day = (iso: string) => iso.slice(0, 10)

type ReceiptDialog =
  | { kind: "record"; row: PartsCommissionRow }
  | { kind: "edit"; row: PartsCommissionRow; receipt: PartsCommissionReceiptLine }
  | { kind: "void"; row: PartsCommissionRow; receipt: PartsCommissionReceiptLine }

/** Owner only: the commission each supplier owes on the parts and accessories bought from it, per month, and what was received. */
export function PartsCommissionView({ statement, filters }: { statement: PartsCommissionStatement; filters: { supplierId: string; status: string } }) {
  const router = useRouter()
  const [open, setOpen] = React.useState<string | null>(null)
  const [lines, setLines] = React.useState<Record<string, PartsCommissionLineRow[] | "loading">>({})
  const [dialog, setDialog] = React.useState<ReceiptDialog | null>(null)

  function go(next: Partial<{ supplier: string; status: string; from: string; to: string }>) {
    const query = new URLSearchParams({ tab: "parts" })
    const merged = { supplier: filters.supplierId, status: filters.status, from: statement.from, to: statement.to, ...next }
    for (const [key, value] of Object.entries(merged)) if (value) query.set(key, value)
    router.push(`/dashboard/suppliers/commission?${query.toString()}`)
  }

  async function toggle(row: PartsCommissionRow) {
    if (open === row.key) return setOpen(null)
    setOpen(row.key)
    if (!lines[row.key]) {
      setLines((current) => ({ ...current, [row.key]: "loading" }))
      const found = await getPartsCommissionLines({ supplierId: row.supplierId, month: row.month })
      setLines((current) => ({ ...current, [row.key]: found }))
    }
  }

  function exportCsv() {
    downloadCsv(`parts_commission_${statement.from}_to_${statement.to}.csv`, [
      ["Month", "Supplier", "Based on", "Value (Rs.)", "Commission %", "Expected (Rs.)", "Received (Rs.)", "Difference (Rs.)", "Status", "Review", "Receipts (date / amount / method / reference)"],
      ...statement.rows.map((row) => [
        row.month,
        row.supplierName,
        BASIS_LABEL[row.basis],
        row.base,
        row.percent,
        row.expected,
        row.received,
        row.difference,
        STATUS_LABEL[row.status],
        row.reviewNote ?? "",
        row.receipts
          .filter((r) => r.status === "ACTIVE")
          .map((r) => `${day(r.receivedAt)} / ${r.amount} / ${METHOD_LABEL[r.method ?? ""] ?? "-"} / ${r.reference ?? ""}`)
          .join(" | "),
      ]),
      ["", "TOTAL", "", statement.totals.base, "", statement.totals.expected, statement.totals.received, statement.totals.difference, "", "", ""],
    ])
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">
          Spare parts and accessories are bought from a supplier at the full list price and sold at it. The supplier pays you a commission on them each month. Owner only; the % and the basis are in Settings, Spare Parts, and on each supplier.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={exportCsv} data-testid="export-parts-commission">
          <Download className="size-3.5" /> CSV
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Expected" value={formatLKR(statement.totals.expected)} hint="For the rows shown" testId="parts-commission-expected" />
        <SummaryCard label="Received" value={formatLKR(statement.totals.received)} hint="Active receipts only" testId="parts-commission-received" />
        <SummaryCard label="Still to receive" value={formatLKR(statement.totals.pending)} hint="Expected minus received, where short" testId="parts-commission-pending" />
        <SummaryCard label="Value counted" value={formatLKR(statement.totals.base)} hint="Parts sold and / or purchased" testId="parts-commission-base" />
      </div>

      <Card>
        <CardHeader className="space-y-3">
          <div>
            <CardTitle>Monthly parts commission</CardTitle>
            <CardDescription>
              One row per supplier per month. Cancelled sales are not counted; if one is cancelled after money was received, the row is flagged for review and the received amounts are left alone.
            </CardDescription>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="pc-supplier" className="text-xs">Supplier</Label>
              <select id="pc-supplier" className={selectClass} value={filters.supplierId} onChange={(e) => go({ supplier: e.target.value })}>
                <option value="">All suppliers</option>
                {statement.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pc-status" className="text-xs">Status</Label>
              <select id="pc-status" className={selectClass} value={filters.status} onChange={(e) => go({ status: e.target.value })}>
                <option value="">All</option>
                {(["PENDING", "PARTLY", "RECEIVED", "OVER", "NONE"] as PartsCommissionStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pc-from" className="text-xs">From month</Label>
              <Input id="pc-from" type="month" className="h-9" value={statement.from} onChange={(e) => e.target.value && go({ from: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pc-to" className="text-xs">To month</Label>
              <Input id="pc-to" type="month" className="h-9" value={statement.to} onChange={(e) => e.target.value && go({ to: e.target.value })} />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Table data-testid="parts-commission-table">
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>Month</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Based on</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead className="text-right">%</TableHead>
                <TableHead className="text-right">Expected</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right">Difference</TableHead>
                <TableHead>Status</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {statement.rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={11} className="py-8 text-center text-muted-foreground">
                    No parts were sold or bought on supplier commission in these months.
                  </TableCell>
                </TableRow>
              )}
              {statement.rows.map((row) => {
                const expanded = open === row.key
                const detail = lines[row.key]
                return (
                  <React.Fragment key={row.key}>
                    <TableRow data-testid="parts-commission-row" data-supplier={row.supplierName} data-month={row.month} className={row.needsReview ? "bg-amber-500/5" : undefined}>
                      <TableCell>
                        <button type="button" aria-label={expanded ? "Hide details" : "Show details"} className="text-muted-foreground hover:text-foreground" onClick={() => toggle(row)}>
                          {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </button>
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-medium">{row.monthLabel}</TableCell>
                      <TableCell>{row.supplierName}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{BASIS_LABEL[row.basis]}</TableCell>
                      <TableCell className="text-right" data-testid="row-base">{formatLKR(row.base)}</TableCell>
                      <TableCell className="text-right">{row.percent}%{row.mixedPercent ? " (blended)" : ""}</TableCell>
                      <TableCell className="text-right font-semibold" data-testid="row-expected">{formatLKR(row.expected)}</TableCell>
                      <TableCell className="text-right" data-testid="row-received">{formatLKR(row.received)}</TableCell>
                      <TableCell className={`text-right ${row.difference < -0.005 ? "text-amber-600" : row.difference > 0.005 ? "text-violet-600" : "text-muted-foreground"}`}>
                        {row.difference === 0 ? "-" : formatLKR(row.difference)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <span data-testid="row-status" className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[row.status]}`}>
                            {STATUS_LABEL[row.status]}
                          </span>
                          {row.needsReview && (
                            <span data-testid="row-review" title={row.reviewNote ?? ""} className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              <AlertTriangle className="size-3" /> Review
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button type="button" size="sm" variant="outline" onClick={() => setDialog({ kind: "record", row })} data-testid="record-parts-received">
                          Record received
                        </Button>
                      </TableCell>
                    </TableRow>
                    {expanded && (
                      <TableRow className="bg-muted/20 hover:bg-muted/20">
                        <TableCell />
                        <TableCell colSpan={10} className="space-y-4 py-4 whitespace-normal">
                          {row.reviewNote && <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-sm text-amber-800 dark:text-amber-300">{row.reviewNote}</p>}
                          <div>
                            <p className="mb-1 text-sm font-medium">Lines counted in {row.monthLabel}</p>
                            {detail === "loading" || !detail ? (
                              <p className="text-sm text-muted-foreground">Loading...</p>
                            ) : detail.length === 0 ? (
                              <p className="text-sm text-muted-foreground">No lines.</p>
                            ) : (
                              <ul className="space-y-0.5 text-sm" data-testid="parts-commission-lines">
                                {detail.map((line, index) => (
                                  <li key={`${line.reference}-${line.sku}-${index}`} className={line.counted ? "" : "text-muted-foreground line-through"}>
                                    {day(line.date)} · {line.kind === "SOLD" ? "Sold" : "GRN"} {line.reference} · {line.sku} {line.itemName} · {line.quantity} × → {formatLKR(line.value)} at {line.percent}% = {formatLKR(line.commission)}
                                    {!line.counted && " (sale cancelled, not counted)"}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div>
                            <p className="mb-1 text-sm font-medium">Receipts</p>
                            {row.receipts.length === 0 ? (
                              <p className="text-sm text-muted-foreground">Nothing received yet.</p>
                            ) : (
                              <ul className="space-y-1 text-sm" data-testid="parts-commission-receipts">
                                {row.receipts.map((receipt) => (
                                  <li key={receipt.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${receipt.status === "VOIDED" ? "text-muted-foreground line-through" : ""}`}>
                                    <span className="font-medium">{formatLKR(receipt.amount)}</span>
                                    <span>{day(receipt.receivedAt)}</span>
                                    <span>{METHOD_LABEL[receipt.method ?? ""] ?? "-"}</span>
                                    {receipt.reference && <span>Ref {receipt.reference}</span>}
                                    {receipt.note && <span className="text-muted-foreground">{receipt.note}</span>}
                                    {receipt.editReason && receipt.status === "ACTIVE" && <span className="text-xs text-muted-foreground no-underline">Edited: {receipt.editReason}</span>}
                                    {receipt.status === "VOIDED" ? (
                                      <span className="text-xs no-underline">Voided: {receipt.voidReason}</span>
                                    ) : (
                                      <span className="flex gap-2 text-xs">
                                        <button type="button" className="text-primary hover:underline" onClick={() => setDialog({ kind: "edit", row, receipt })}>Edit</button>
                                        <button type="button" className="text-red-600 hover:underline" onClick={() => setDialog({ kind: "void", row, receipt })}>Void</button>
                                      </span>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                )
              })}
              {statement.rows.length > 0 && (
                <TableRow className="bg-muted/30 font-semibold">
                  <TableCell />
                  <TableCell colSpan={3}>Total</TableCell>
                  <TableCell className="text-right">{formatLKR(statement.totals.base)}</TableCell>
                  <TableCell />
                  <TableCell className="text-right" data-testid="parts-commission-total">{formatLKR(statement.totals.expected)}</TableCell>
                  <TableCell className="text-right">{formatLKR(statement.totals.received)}</TableCell>
                  <TableCell className="text-right">{statement.totals.difference === 0 ? "-" : formatLKR(statement.totals.difference)}</TableCell>
                  <TableCell colSpan={2} />
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {dialog && <ReceiptDialogs key={`${dialog.kind}-${dialog.row.key}`} dialog={dialog} onClose={() => setDialog(null)} onDone={() => { setDialog(null); router.refresh() }} />}
    </div>
  )
}

function SummaryCard({ label, value, hint, testId }: { label: string; value: string; hint: string; testId: string }) {
  return (
    <Card>
      <CardContent className="space-y-1 p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-2xl font-semibold" data-testid={testId}>{value}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  )
}

function ReceiptDialogs({ dialog, onClose, onDone }: { dialog: ReceiptDialog; onClose: () => void; onDone: () => void }) {
  const { row } = dialog
  const receipt = dialog.kind === "record" ? null : dialog.receipt
  const remaining = Math.max(0, row.expected - row.received)
  const [amount, setAmount] = React.useState(receipt ? String(receipt.amount) : remaining > 0 ? String(remaining) : "")
  const [date, setDate] = React.useState(receipt ? day(receipt.receivedAt) : today())
  const [method, setMethod] = React.useState(receipt?.method ?? "BankTransfer")
  const [reference, setReference] = React.useState(receipt?.reference ?? "")
  const [note, setNote] = React.useState(receipt?.note ?? "")
  const [reason, setReason] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [confirmOver, setConfirmOver] = React.useState(false)

  async function submit() {
    setError(null)
    setSaving(true)
    let result: { success: boolean; error?: string; message?: string; needsConfirm?: boolean }
    if (dialog.kind === "void") {
      result = await voidPartsCommissionReceipt({ receiptId: dialog.receipt.id, reason })
    } else if (dialog.kind === "edit") {
      result = await editPartsCommissionReceipt({
        receiptId: dialog.receipt.id,
        receivedAt: date,
        amount: Number(amount),
        method: method as "Cash" | "BankTransfer" | "CHEQUE",
        reference,
        note,
        reason,
        confirmOver,
      })
    } else {
      result = await recordPartsCommissionReceipt({
        supplierId: row.supplierId,
        month: row.month,
        receivedAt: date,
        amount: Number(amount),
        method: method as "Cash" | "BankTransfer" | "CHEQUE",
        reference,
        note,
        confirmOver,
      })
    }
    setSaving(false)
    if (result.success) {
      toast.success(result.message ?? "Saved.")
      onDone()
    } else {
      setError(result.error ?? "Could not save.")
      if (result.needsConfirm) setConfirmOver(true)
    }
  }

  const title = dialog.kind === "record" ? "Record parts commission received" : dialog.kind === "edit" ? "Edit receipt" : "Void receipt"
  return (
    <Dialog open onOpenChange={(value) => !value && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {row.supplierName}, {row.monthLabel}: expected {formatLKR(row.expected)}, received {formatLKR(row.received)}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {dialog.kind !== "void" && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="pr-date">Date received *</Label>
                  <Input id="pr-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pr-amount">Amount (Rs.) *</Label>
                  <Input id="pr-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => { setAmount(e.target.value); setConfirmOver(false) }} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pr-method">Method *</Label>
                <select id="pr-method" className={selectClass} value={method} onChange={(e) => setMethod(e.target.value)}>
                  <option value="Cash">Cash</option>
                  <option value="BankTransfer">Bank transfer</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pr-ref">Reference (cheque / transfer no.)</Label>
                <Input id="pr-ref" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pr-note">Note</Label>
                <Input id="pr-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </>
          )}
          {dialog.kind !== "record" && (
            <div className="space-y-1.5">
              <Label htmlFor="pr-reason">Reason *</Label>
              <Input id="pr-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={dialog.kind === "void" ? "Why is this receipt being voided?" : "Why is it being changed?"} />
            </div>
          )}
          {dialog.kind === "void" && dialog.receipt && (
            <p className="text-sm text-muted-foreground">
              Voiding {formatLKR(dialog.receipt.amount)} received on {day(dialog.receipt.receivedAt)} takes it out of the received total. It stays in the history.
            </p>
          )}
          {error && <p role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-600">{error}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={submit} disabled={saving} variant={dialog.kind === "void" ? "destructive" : "default"} data-testid="confirm-parts-receipt">
            {saving && <LoaderCircle className="size-4 animate-spin" />}
            {dialog.kind === "void" ? "Void receipt" : confirmOver ? "Confirm and save" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
