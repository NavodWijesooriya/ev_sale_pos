"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { AlertTriangle, ChevronDown, ChevronRight, Download, Handshake, Lock, LockOpen, LoaderCircle } from "lucide-react"
import {
  changeSupplierTarget,
  closeSupplierMonth,
  copyLastMonthTargets,
  editCommissionReceipt,
  getCommissionBikes,
  recordCommissionReceipt,
  reopenSupplierMonth,
  setSupplierTarget,
  voidCommissionReceipt,
  type CommissionBikeLine,
  type CommissionReceiptLine,
  type CommissionStatement,
  type CommissionStatementRow,
  type CommissionStatus,
} from "@/app/actions/supplier-commission"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"

const STATUS_LABEL: Record<CommissionStatus, string> = {
  NONE: "No commission",
  PENDING: "Pending",
  PARTLY: "Partly received",
  RECEIVED: "Received",
  OVER: "Over",
}

const STATUS_STYLE: Record<CommissionStatus, string> = {
  NONE: "border-border text-muted-foreground",
  PENDING: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  PARTLY: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-400",
  RECEIVED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  OVER: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-400",
}

const METHOD_LABEL: Record<string, string> = { Cash: "Cash", BankTransfer: "Bank transfer", CHEQUE: "Cheque" }
const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" })
const day = (iso: string) => iso.slice(0, 10)

type ReceiptDialog =
  | { kind: "record"; row: CommissionStatementRow }
  | { kind: "edit"; row: CommissionStatementRow; receipt: CommissionReceiptLine }
  | { kind: "void"; row: CommissionStatementRow; receipt: CommissionReceiptLine }

/** Owner-only: what each supplier owes the dealership per month (from the target slabs), and what has been received. */
export function SupplierCommissionView({ statement, filters }: { statement: CommissionStatement; filters: { supplierId: string; status: string } }) {
  const router = useRouter()
  const [busy, setBusy] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState<string | null>(null)
  const [bikes, setBikes] = React.useState<Record<string, CommissionBikeLine[] | "loading">>({})
  const [dialog, setDialog] = React.useState<ReceiptDialog | null>(null)
  const [targetDialog, setTargetDialog] = React.useState<CommissionStatementRow | null>(null)
  const [monthAction, setMonthAction] = React.useState<{ kind: "close" | "reopen"; row: CommissionStatementRow } | null>(null)

  // The filter controls are plain inputs; each change reloads the page with the new query string.
  function go(next: Partial<{ supplier: string; status: string; from: string; to: string }>) {
    const query = new URLSearchParams()
    const merged = { supplier: filters.supplierId, status: filters.status, from: statement.from, to: statement.to, ...next }
    for (const [key, value] of Object.entries(merged)) if (value) query.set(key, value)
    router.push(`/dashboard/suppliers/commission?${query.toString()}`)
  }

  async function run(label: string, action: () => Promise<{ success: boolean; error?: string; message?: string }>) {
    setBusy(label)
    const result = await action()
    setBusy(null)
    if (result.success) {
      if (result.message) toast.success(result.message)
      router.refresh()
    } else {
      toast.error(result.error ?? "Something went wrong.")
    }
    return result.success
  }

  async function toggle(row: CommissionStatementRow) {
    if (open === row.key) return setOpen(null)
    setOpen(row.key)
    if (!bikes[row.key]) {
      setBikes((current) => ({ ...current, [row.key]: "loading" }))
      const lines = await getCommissionBikes({ supplierId: row.supplierId, month: row.month })
      setBikes((current) => ({ ...current, [row.key]: lines }))
    }
  }

  async function saveTarget(row: CommissionStatementRow, raw: string) {
    const value = raw.trim() === "" ? 0 : Number(raw)
    if (!Number.isInteger(value) || value < 0) return toast.error("The target must be a whole number of bikes (0 or more).")
    if (value === row.targetUnits) return
    await run(`target-${row.key}`, () => setSupplierTarget({ supplierId: row.supplierId, month: row.month, targetUnits: value }))
  }

  function exportCsv() {
    downloadCsv(`supplier_commission_${statement.from}_to_${statement.to}.csv`, [
      ["Month", "Supplier", "Bikes sold", "Target", "Achievement %", "Slab", "Expected (Rs.)", "Received (Rs.)", "Difference (Rs.)", "Status", "Review", "Receipts (date / amount / method / reference)"],
      ...statement.rows.map((row) => [
        row.month,
        row.supplierName,
        row.unitsSold,
        row.targetUnits,
        row.targetUnits > 0 ? row.achievementPercent : "",
        row.slabText,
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
      ["", "TOTAL", statement.totals.unitsSold, "", "", "", statement.totals.expected, statement.totals.received, statement.totals.difference, "", "", ""],
    ])
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 border-b pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
            <Handshake className="size-5" />
          </span>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Supplier Commission</h1>
            <p className="text-sm text-muted-foreground">
              What each supplier owes the dealership each month for hitting its bike target, and what has been received. Owner only; slabs are in Settings.
            </p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={exportCsv} data-testid="export-supplier-commission">
          <Download className="size-3.5" /> CSV
        </Button>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Expected" value={formatLKR(statement.totals.expected)} hint="From the slabs, for the rows shown" testId="commission-expected" />
        <SummaryCard label="Received" value={formatLKR(statement.totals.received)} hint="Active receipts only" testId="commission-received" />
        <SummaryCard label="Still to receive" value={formatLKR(statement.totals.pending)} hint="Expected minus received, where short" testId="commission-pending" />
        <SummaryCard label="Bikes counted" value={String(statement.totals.unitsSold)} hint="Completed sales of the supplier's bikes" testId="commission-units" />
      </div>

      <Card>
        <CardHeader className="space-y-3">
          <div>
            <CardTitle>Monthly statement</CardTitle>
            <CardDescription>
              One row per supplier per month. Cancelled sales are not counted; if one is cancelled after the money was settled, the row is flagged for review and the received amounts are left alone.
            </CardDescription>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="cs-supplier" className="text-xs">Supplier</Label>
              <select id="cs-supplier" className={selectClass} value={filters.supplierId} onChange={(e) => go({ supplier: e.target.value })}>
                <option value="">All suppliers</option>
                {statement.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="cs-status" className="text-xs">Status</Label>
              <select id="cs-status" className={selectClass} value={filters.status} onChange={(e) => go({ status: e.target.value })}>
                <option value="">All</option>
                {(["PENDING", "PARTLY", "RECEIVED", "OVER", "NONE"] as CommissionStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="cs-from" className="text-xs">From month</Label>
              <Input id="cs-from" type="month" className="h-9" value={statement.from} onChange={(e) => e.target.value && go({ from: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cs-to" className="text-xs">To month</Label>
              <Input id="cs-to" type="month" className="h-9" value={statement.to} onChange={(e) => e.target.value && go({ to: e.target.value })} />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Table data-testid="supplier-commission-table">
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>Month</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead className="text-right">Sold</TableHead>
                <TableHead className="text-right">Target</TableHead>
                <TableHead className="text-right">Achieved</TableHead>
                <TableHead>Slab</TableHead>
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
                  <TableCell colSpan={12} className="py-8 text-center text-muted-foreground">
                    No supplier has sales, a target or receipts in these months.
                  </TableCell>
                </TableRow>
              )}
              {statement.rows.map((row) => {
                const expanded = open === row.key
                const lines = bikes[row.key]
                return (
                  <React.Fragment key={row.key}>
                    <TableRow data-testid="supplier-commission-row" data-supplier={row.supplierName} data-month={row.month} className={row.needsReview ? "bg-amber-500/5" : undefined}>
                      <TableCell>
                        <button type="button" aria-label={expanded ? "Hide details" : "Show details"} className="text-muted-foreground hover:text-foreground" onClick={() => toggle(row)}>
                          {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </button>
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-medium">
                        {row.monthLabel}
                        {row.closed && <Lock className="ml-1 inline size-3 text-muted-foreground" aria-label="Closed" />}
                      </TableCell>
                      <TableCell>{row.supplierName}</TableCell>
                      <TableCell className="text-right" data-testid="row-units">{row.unitsSold}</TableCell>
                      <TableCell className="text-right">
                        {row.closed || row.targetLocked ? (
                          <span className="inline-flex items-center justify-end gap-1" data-testid="row-target-locked">
                            <Lock className="size-3 text-muted-foreground" aria-label="Locked" />
                            {row.targetUnits || "-"}
                            {row.targetChanged && (
                              <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400" title="Corrected after it was first set. See the history in the details.">
                                changed
                              </span>
                            )}
                          </span>
                        ) : (
                          <Input
                            key={`${row.key}-${row.targetUnits}`}
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            aria-label={`Target for ${row.supplierName} in ${row.monthLabel}`}
                            defaultValue={row.targetUnits || ""}
                            placeholder="-"
                            className="ml-auto h-8 w-20 text-right"
                            disabled={busy !== null}
                            onBlur={(event) => saveTarget(row, event.target.value)}
                            onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
                          />
                        )}
                      </TableCell>
                      <TableCell className="text-right">{row.targetUnits > 0 ? `${row.achievementPercent}%` : "No target"}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{row.slabText}</TableCell>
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
                        <Button type="button" size="sm" variant="outline" onClick={() => setDialog({ kind: "record", row })} data-testid="record-received">
                          Record received
                        </Button>
                      </TableCell>
                    </TableRow>
                    {expanded && (
                      <TableRow className="bg-muted/20 hover:bg-muted/20">
                        <TableCell />
                        <TableCell colSpan={11} className="space-y-4 py-4 whitespace-normal">
                          {row.reviewNote && (
                            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-sm text-amber-800 dark:text-amber-300">{row.reviewNote}</p>
                          )}
                          <div>
                            <p className="mb-1 text-sm font-medium">Bikes sold in {row.monthLabel}</p>
                            {lines === "loading" || !lines ? (
                              <p className="text-sm text-muted-foreground">Loading...</p>
                            ) : lines.length === 0 ? (
                              <p className="text-sm text-muted-foreground">No sales of this supplier&apos;s bikes this month.</p>
                            ) : (
                              <ul className="space-y-0.5 text-sm" data-testid="commission-bikes">
                                {lines.map((line, index) => (
                                  <li key={`${line.saleId}-${index}`} className={line.counted ? "" : "text-muted-foreground line-through"}>
                                    {day(line.saleDate)} · {line.invoiceNumber} · {line.modelName} · {line.chassisNumber}
                                    {!line.counted && " (cancelled, not counted)"}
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
                              <ul className="space-y-1 text-sm" data-testid="commission-receipts">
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
                          <div>
                            <p className="mb-1 text-sm font-medium">Target history</p>
                            {row.targetHistory.length === 0 ? (
                              <p className="text-sm text-muted-foreground">No recorded changes.</p>
                            ) : (
                              <ul className="space-y-0.5 text-sm" data-testid="target-history">
                                {row.targetHistory.map((entry) => (
                                  <li key={entry.id}>
                                    <span className="text-muted-foreground">{new Date(entry.at).toLocaleString("en-GB", { timeZone: "Asia/Colombo" })} · {entry.userName} · </span>
                                    {entry.description}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {row.targetLocked && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={busy !== null || row.changeBlockedReason !== null}
                                title={row.changeBlockedReason ?? undefined}
                                onClick={() => setTargetDialog(row)}
                                data-testid="change-target"
                              >
                                Change target
                              </Button>
                            )}
                            {row.targetLocked && row.changeBlockedReason && (
                              <span className="text-xs text-muted-foreground">{row.changeBlockedReason}</span>
                            )}
                            {!row.closed && (
                              <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => run("copy", () => copyLastMonthTargets(row.month))}>
                                Copy last month&apos;s targets
                              </Button>
                            )}
                            {row.closed ? (
                              <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setMonthAction({ kind: "reopen", row })} data-testid="reopen-month">
                                <LockOpen className="size-3.5" /> Reopen {row.monthLabel}
                              </Button>
                            ) : (
                              <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setMonthAction({ kind: "close", row })} data-testid="close-month">
                                <Lock className="size-3.5" /> Close {row.monthLabel}
                              </Button>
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
                  <TableCell colSpan={2}>Total</TableCell>
                  <TableCell className="text-right">{statement.totals.unitsSold}</TableCell>
                  <TableCell colSpan={3} />
                  <TableCell className="text-right" data-testid="commission-total">{formatLKR(statement.totals.expected)}</TableCell>
                  <TableCell className="text-right">{formatLKR(statement.totals.received)}</TableCell>
                  <TableCell className="text-right">{statement.totals.difference === 0 ? "-" : formatLKR(statement.totals.difference)}</TableCell>
                  <TableCell colSpan={2} />
                </TableRow>
              )}
            </TableBody>
          </Table>

          <div className="mt-4 rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
            <p className="mb-1 font-medium text-foreground">Current slabs (a closed month keeps the slabs it was closed with)</p>
            <p>
              {statement.slabs.length === 0
                ? "None"
                : statement.slabs.map((slab) => `${slab.fromPercent}%+ → Rs. ${slab.amountPerUnit.toLocaleString("en-LK")}`).join("  ·  ")}
            </p>
          </div>
        </CardContent>
      </Card>

      {targetDialog && (
        <ChangeTargetDialog key={targetDialog.key} row={targetDialog} onClose={() => setTargetDialog(null)} onDone={() => { setTargetDialog(null); router.refresh() }} />
      )}

      {dialog && <ReceiptDialogs key={`${dialog.kind}-${dialog.row.key}`} dialog={dialog} onClose={() => setDialog(null)} onDone={() => { setDialog(null); router.refresh() }} />}

      <Dialog open={Boolean(monthAction)} onOpenChange={(value) => !value && setMonthAction(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{monthAction?.kind === "close" ? "Close" : "Reopen"} {monthAction?.row.monthLabel}?</DialogTitle>
            <DialogDescription>
              {monthAction?.kind === "close"
                ? "The figures and the slabs used are saved. Later changes to slabs or targets will not alter this month. You can reopen it if needed."
                : "The saved snapshot is deleted and the month is calculated live again with today's slabs and targets. The reopening is recorded in the audit log. Receipts are kept."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setMonthAction(null)}>Cancel</Button>
            <Button
              type="button"
              disabled={busy !== null}
              data-testid="confirm-month-action"
              variant={monthAction?.kind === "reopen" ? "destructive" : "default"}
              onClick={async () => {
                if (!monthAction) return
                const { kind, row } = monthAction
                if (await run(kind, () => (kind === "close" ? closeSupplierMonth(row.month) : reopenSupplierMonth(row.month)))) setMonthAction(null)
              }}
            >
              {busy !== null && <LoaderCircle className="size-4 animate-spin" />} {monthAction?.kind === "close" ? "Close month" : "Reopen month"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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

function ChangeTargetDialog({ row, onClose, onDone }: { row: CommissionStatementRow; onClose: () => void; onDone: () => void }) {
  const [value, setValue] = React.useState(String(row.targetUnits))
  const [reason, setReason] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function submit() {
    setError(null)
    const units = Number(value)
    if (!Number.isInteger(units) || units < 1) return setError("The target must be a whole number of bikes (1 or more).")
    if (units === row.targetUnits) return setError("The new target is the same as the current one.")
    if (reason.trim().length < 3) return setError("Give a reason for the change.")
    setSaving(true)
    const result = await changeSupplierTarget({ supplierId: row.supplierId, month: row.month, targetUnits: units, reason })
    setSaving(false)
    if (result.success) {
      toast.success("Target changed.")
      onDone()
    } else {
      setError(result.error ?? "Could not change the target.")
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change target</DialogTitle>
          <DialogDescription>
            {row.supplierName}, {row.monthLabel}: the target is locked at {row.targetUnits} bikes. The change is recorded in the audit log with your reason.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="ct-units">New target (bikes) *</Label>
            <Input id="ct-units" type="number" min={1} step={1} value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ct-reason">Reason *</Label>
            <Input id="ct-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is the target being changed?" />
          </div>
          {error && <p role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-600">{error}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={submit} disabled={saving} data-testid="confirm-change-target">
            {saving && <LoaderCircle className="size-4 animate-spin" />} Change target
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
      result = await voidCommissionReceipt({ receiptId: dialog.receipt.id, reason })
    } else if (dialog.kind === "edit") {
      result = await editCommissionReceipt({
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
      result = await recordCommissionReceipt({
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

  const title = dialog.kind === "record" ? "Record commission received" : dialog.kind === "edit" ? "Edit receipt" : "Void receipt"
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
                  <Label htmlFor="cr-date">Date received *</Label>
                  <Input id="cr-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cr-amount">Amount (Rs.) *</Label>
                  <Input id="cr-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => { setAmount(e.target.value); setConfirmOver(false) }} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cr-method">Method *</Label>
                <select id="cr-method" className={selectClass} value={method} onChange={(e) => setMethod(e.target.value)}>
                  <option value="Cash">Cash</option>
                  <option value="BankTransfer">Bank transfer</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cr-ref">Reference (cheque / transfer no.)</Label>
                <Input id="cr-ref" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cr-note">Note</Label>
                <Input id="cr-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </>
          )}
          {dialog.kind !== "record" && (
            <div className="space-y-1.5">
              <Label htmlFor="cr-reason">Reason *</Label>
              <Input id="cr-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={dialog.kind === "void" ? "Why is this receipt being voided?" : "Why is it being changed?"} />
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
          <Button type="button" onClick={submit} disabled={saving} variant={dialog.kind === "void" ? "destructive" : "default"} data-testid="confirm-receipt">
            {saving && <LoaderCircle className="size-4 animate-spin" />}
            {dialog.kind === "void" ? "Void receipt" : confirmOver ? "Confirm and save" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
