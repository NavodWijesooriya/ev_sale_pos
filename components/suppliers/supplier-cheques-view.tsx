"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { ChevronDown, ChevronRight, Download, LoaderCircle, TriangleAlert } from "lucide-react"
import {
  getBikeCheques,
  transitionBikeCheque,
  type BikeChequeFilters,
  type BikeChequeOverview,
  type BikeChequeRow,
  type BikeChequeStatusKey,
} from "@/app/actions/supplier-bike-cheques"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatMoney, nativeSelectClass, StatusBadge } from "./shared"

const LABEL: Record<BikeChequeStatusKey, string> = { ISSUED: "Issued", PRESENTED: "Presented", CLEARED: "Cleared", BOUNCED: "Bounced", CANCELLED: "Cancelled" }
const dmy = (key: string) => key.split("-").reverse().join("/")

type Pending = { row: BikeChequeRow; to: "BOUNCED" | "CANCELLED" }

/** Cheques given to suppliers for bike payments. Bounced or cancelled cheques void their payments automatically. */
export function SupplierChequesView({ initial, initialStatus = "ALL" }: { initial: BikeChequeOverview; initialStatus?: BikeChequeFilters["status"] }) {
  const router = useRouter()
  const [data, setData] = React.useState(initial)
  const [filters, setFilters] = React.useState<BikeChequeFilters>({ status: initialStatus })
  const [loading, setLoading] = React.useState(false)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState<string | null>(null)
  const [pending, setPending] = React.useState<Pending | null>(null)
  const [reason, setReason] = React.useState("")
  const firstLoad = React.useRef(true)

  const reload = React.useCallback(async (next: BikeChequeFilters) => {
    setLoading(true)
    try {
      setData(await getBikeCheques(next))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load the cheques.")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false
      return
    }
    void reload(filters)
  }, [filters, reload])

  async function change(row: BikeChequeRow, to: "PRESENTED" | "CLEARED" | "BOUNCED" | "CANCELLED", why?: string) {
    setBusyId(row.id)
    const result = await transitionBikeCheque({ chequeId: row.id, to, reason: why })
    setBusyId(null)
    if (!result.success) {
      toast.error(result.message)
      return false
    }
    toast.success(result.message)
    await reload(filters)
    router.refresh()
    return true
  }

  function exportCsv() {
    downloadCsv("supplier_cheques.csv", [
      ["Cheque no", "Bank", "Cheque date", "Supplier", "Amount (Rs.)", "Status", "Reason", "Bikes", "Issued by"],
      ...data.rows.map((r) => [
        r.chequeNumber, r.bankName, r.chequeDate, r.supplierName, r.amount, LABEL[r.status], r.statusReason ?? "",
        r.lines.map((l) => `${l.chassisNumber} ${l.amount}`).join(" | "), r.createdByName,
      ]),
    ])
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Cheque Management</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Cheques given to suppliers for bike payments. If a cheque bounces or is cancelled, every payment it covered is voided and the balances go back up.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={exportCsv} data-testid="export-cheques">
          <Download className="size-3.5" /> Export CSV
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardContent className="space-y-1 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Open cheques</p>
          <p className="text-2xl font-semibold" data-testid="cheques-open">{data.counts.ISSUED + data.counts.PRESENTED}</p>
          <p className="text-xs text-muted-foreground">{data.counts.ISSUED} issued · {data.counts.PRESENTED} presented</p>
        </CardContent></Card>
        <Card className={data.dueThisWeek.count > 0 ? "border-amber-500/40" : ""}><CardContent className="space-y-1 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Due this week</p>
          <p className="text-2xl font-semibold" data-testid="cheques-due">{formatMoney(data.dueThisWeek.amount)}</p>
          <p className="text-xs text-muted-foreground">{data.dueThisWeek.count} open cheque(s) dated in the next 7 days or already past</p>
        </CardContent></Card>
        <Card><CardContent className="space-y-1 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Cleared</p>
          <p className="text-2xl font-semibold">{data.counts.CLEARED}</p>
          <p className="text-xs text-muted-foreground">cheques</p>
        </CardContent></Card>
        <Card><CardContent className="space-y-1 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Bounced / cancelled</p>
          <p className="text-2xl font-semibold">{data.counts.BOUNCED + data.counts.CANCELLED}</p>
          <p className="text-xs text-muted-foreground">{data.counts.BOUNCED} bounced · {data.counts.CANCELLED} cancelled</p>
        </CardContent></Card>
      </div>

      <Card>
        <CardHeader className="space-y-3">
          <div>
            <CardTitle>Cheques</CardTitle>
            <CardDescription>Issued → Presented → Cleared, Bounced or Cancelled.</CardDescription>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <Label htmlFor="ch-status" className="text-xs">Status</Label>
              <select id="ch-status" className={nativeSelectClass} value={filters.status ?? "ALL"} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as BikeChequeFilters["status"], dueThisWeek: false }))}>
                <option value="ALL">All</option>
                <option value="OPEN">Open (issued + presented)</option>
                {(Object.keys(LABEL) as BikeChequeStatusKey[]).map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="ch-supplier" className="text-xs">Supplier</Label>
              <select id="ch-supplier" className={nativeSelectClass} value={filters.supplierId ?? ""} onChange={(e) => setFilters((f) => ({ ...f, supplierId: e.target.value || undefined }))}>
                <option value="">All suppliers</option>
                {data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="ch-from" className="text-xs">Cheque date from</Label>
              <Input id="ch-from" type="date" value={filters.from ?? ""} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value || undefined }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ch-to" className="text-xs">Cheque date to</Label>
              <Input id="ch-to" type="date" value={filters.to ?? ""} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value || undefined }))} />
            </div>
            <div className="flex items-end">
              <Button
                type="button"
                variant={filters.dueThisWeek ? "default" : "outline"}
                className="w-full"
                data-testid="due-this-week"
                onClick={() => setFilters((f) => ({ ...f, dueThisWeek: !f.dueThisWeek, status: "ALL", from: undefined, to: undefined }))}
              >
                Due this week
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}>
            <Table data-testid="cheques-table">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Cheque no</TableHead>
                  <TableHead>Bank</TableHead>
                  <TableHead>Cheque date</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Covers</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.length === 0 && (
                  <TableRow><TableCell colSpan={9} className="py-8 text-center text-muted-foreground">No cheques match these filters.</TableCell></TableRow>
                )}
                {data.rows.map((row) => {
                  const expanded = open === row.id
                  const busy = busyId === row.id
                  return (
                    <React.Fragment key={row.id}>
                      <TableRow data-testid="cheque-row" data-cheque={row.chequeNumber}>
                        <TableCell>
                          <button type="button" aria-label={expanded ? "Hide history" : "Show history"} className="text-muted-foreground hover:text-foreground" onClick={() => setOpen(expanded ? null : row.id)}>
                            {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                          </button>
                        </TableCell>
                        <TableCell className="font-medium">{row.chequeNumber}</TableCell>
                        <TableCell>{row.bankName}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          {dmy(row.chequeDate)}
                          {row.dueThisWeek && <Badge className="ml-2 bg-amber-500/15 text-amber-700">due</Badge>}
                        </TableCell>
                        <TableCell>{row.supplierName}</TableCell>
                        <TableCell className="text-right font-semibold">{formatMoney(row.amount)}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{row.lines.length} bike(s): {row.lines.map((l) => l.chassisNumber).join(", ")}</TableCell>
                        <TableCell data-testid="cheque-status">
                          <StatusBadge status={row.status} />
                          {(row.status === "BOUNCED" || row.status === "CANCELLED") && (
                            <p className="mt-1 flex items-center gap-1 text-xs text-red-600"><TriangleAlert className="size-3" /> payments voided</p>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-1">
                            {busy && <LoaderCircle className="size-4 animate-spin" />}
                            {row.status === "ISSUED" && (
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => change(row, "PRESENTED")} data-action="present">Present</Button>
                            )}
                            {row.status === "PRESENTED" && (
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => change(row, "CLEARED")} data-action="clear">Clear</Button>
                            )}
                            {row.status === "PRESENTED" && (
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => { setReason(""); setPending({ row, to: "BOUNCED" }) }} data-action="bounce">Bounced</Button>
                            )}
                            {(row.status === "ISSUED" || row.status === "PRESENTED") && (
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => { setReason(""); setPending({ row, to: "CANCELLED" }) }} data-action="cancel">Cancel</Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                      {expanded && (
                        <TableRow className="bg-muted/20 hover:bg-muted/20">
                          <TableCell />
                          <TableCell colSpan={8} className="space-y-3 py-3 whitespace-normal">
                            <div>
                              <p className="mb-1 text-sm font-medium">Payment lines</p>
                              <ul className="space-y-0.5 text-sm">
                                {row.lines.map((l) => (
                                  <li key={l.paymentId} className={l.status === "VOIDED" ? "text-muted-foreground line-through" : ""}>
                                    {l.modelName} · {l.chassisNumber} · {formatMoney(l.amount)}{l.status === "VOIDED" ? " (voided)" : ""}
                                  </li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <p className="mb-1 text-sm font-medium">History</p>
                              <ul className="space-y-0.5 text-xs text-muted-foreground">
                                {row.events.map((e, i) => (
                                  <li key={i}>
                                    {new Date(e.createdAt).toLocaleString("en-GB", { timeZone: "Asia/Colombo" })} · {e.fromStatus ? `${LABEL[e.fromStatus]} → ` : ""}{LABEL[e.toStatus]}
                                    {e.userName ? ` · ${e.userName}` : ""}{e.note ? ` · ${e.note}` : ""}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={Boolean(pending)} onOpenChange={(value) => !value && setPending(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{pending?.to === "BOUNCED" ? "Cheque bounced" : "Cancel cheque"} {pending?.row.chequeNumber}</DialogTitle>
            <DialogDescription>
              {pending ? `${formatMoney(pending.row.amount)} to ${pending.row.supplierName}. ` : ""}
              The {pending?.row.lines.length ?? 0} payment line(s) it covered will be voided and the bikes&apos; balances go back up. This is audit logged.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="ch-reason">Reason *</Label>
            <Input id="ch-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={pending?.to === "BOUNCED" ? "e.g. insufficient funds" : "e.g. cheque written in error"} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPending(null)}>Back</Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="confirm-cheque-change"
              disabled={busyId !== null || reason.trim().length < 3}
              onClick={async () => {
                if (!pending) return
                if (await change(pending.row, pending.to, reason.trim())) setPending(null)
              }}
            >
              {busyId !== null && <LoaderCircle className="size-4 animate-spin" />} {pending?.to === "BOUNCED" ? "Mark bounced" : "Cancel cheque"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
