"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronDown, ChevronRight, Download, HandCoins, LoaderCircle, Pencil, Search, TriangleAlert } from "lucide-react"
import { getSupplierBikeExportRows, getSupplierBikeOverview } from "@/app/actions/supplier-bike-payments"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import {
  BIKE_PAY_STATUS_LABELS,
  STATUS_FILTER_OPTIONS,
  payMethodLabel,
  type BikePayStatus,
  type BikePaymentLine,
  type StatusFilter,
  type SupplierBikeFilters,
  type SupplierBikeOverview,
  type SupplierBikeRow,
} from "@/lib/supplier-bike-payments"
import {
  AssignSupplierDialog,
  EditPaymentDialog,
  PayDialog,
  PriceDialog,
  VoidPaymentDialog,
} from "./supplier-bike-payment-dialogs"
import { formatDate, formatMoney, nativeSelectClass } from "./shared"

const STATUS_STYLE: Record<BikePayStatus, string> = {
  NOT_DUE: "bg-muted text-muted-foreground",
  DUE: "bg-orange-500/15 text-orange-700 dark:text-orange-400",
  PARTLY_PAID: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  PAID: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  OVERPAID: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
  PRICE_NOT_SET: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
}

function StatusPill({ row }: { row: SupplierBikeRow }) {
  return (
    <div className="space-y-0.5">
      <Badge className={STATUS_STYLE[row.status]}>{BIKE_PAY_STATUS_LABELS[row.status]}</Badge>
      {row.status === "DUE" || row.status === "PARTLY_PAID" ? (
        <p className="text-xs text-muted-foreground">
          {row.daysSinceSale === 0 ? "sold today" : `${row.daysSinceSale} day${row.daysSinceSale === 1 ? "" : "s"} since sale`}
        </p>
      ) : null}
      {row.advancePaid > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">Advance paid {formatMoney(row.advancePaid)}</p>}
    </div>
  )
}

interface Props {
  initial: SupplierBikeOverview
  /** Fixed supplier (supplier detail page): the supplier filter and per-supplier totals are hidden. */
  fixedSupplierId?: string
}

export function SupplierBikePaymentsView({ initial, fixedSupplierId }: Props) {
  const [overview, setOverview] = React.useState(initial)
  const [status, setStatus] = React.useState<StatusFilter>("OUTSTANDING")
  const [supplierId, setSupplierId] = React.useState(fixedSupplierId ?? "")
  const [stock, setStock] = React.useState<NonNullable<SupplierBikeFilters["stock"]>>("ALL")
  const [saleFrom, setSaleFrom] = React.useState("")
  const [saleTo, setSaleTo] = React.useState("")
  const [grnFrom, setGrnFrom] = React.useState("")
  const [grnTo, setGrnTo] = React.useState("")
  const [modelId, setModelId] = React.useState("")
  const [search, setSearch] = React.useState("")
  const [debouncedSearch, setDebouncedSearch] = React.useState("")
  const storageKey = `supplier-bike-payments-filters:${fixedSupplierId ?? "all"}`
  const restored = React.useRef(false)
  const [loading, setLoading] = React.useState(false)
  const [exporting, setExporting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [page, setPage] = React.useState(0)
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set())
  // Selected bikes are kept (with their row) across pages, so a bulk payment can span pages.
  const [selected, setSelected] = React.useState<Map<string, SupplierBikeRow>>(new Map())
  const [dialog, setDialog] = React.useState<
    | { kind: "pay"; rows: SupplierBikeRow[] }
    | { kind: "price"; row: SupplierBikeRow }
    | { kind: "edit"; row: SupplierBikeRow; payment: BikePaymentLine }
    | { kind: "void"; row: SupplierBikeRow; payment: BikePaymentLine }
    | { kind: "supplier"; row: SupplierBikeRow }
    | null
  >(null)

  React.useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(timer)
  }, [search])

  // The last filters are remembered for this browser session; "Reset filters" returns to the default view
  // (every sold bike with a balance, no dates, all suppliers). Restored after mount so the server render matches.
  React.useEffect(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(storageKey) ?? "null") as Record<string, string> | null
      if (saved) {
        if (saved.status) setStatus(saved.status as StatusFilter)
        if (!fixedSupplierId && saved.supplierId) setSupplierId(saved.supplierId)
        if (saved.modelId) setModelId(saved.modelId)
        if (saved.stock) setStock(saved.stock as typeof stock)
        setSaleFrom(saved.saleFrom ?? "")
        setSaleTo(saved.saleTo ?? "")
        setGrnFrom(saved.grnFrom ?? "")
        setGrnTo(saved.grnTo ?? "")
        if (saved.search) {
          setSearch(saved.search)
          setDebouncedSearch(saved.search)
        }
      }
    } catch {
      // storage unavailable: start from the default view
    }
    restored.current = true
  }, [storageKey, fixedSupplierId])

  React.useEffect(() => {
    if (!restored.current) return
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify({ status, supplierId, modelId, stock, saleFrom, saleTo, grnFrom, grnTo, search }))
    } catch {
      // ignore
    }
  }, [storageKey, status, supplierId, modelId, stock, saleFrom, saleTo, grnFrom, grnTo, search])

  const isDefault =
    status === "OUTSTANDING" && (fixedSupplierId ? true : !supplierId) && !modelId && stock === "ALL" && !saleFrom && !saleTo && !grnFrom && !grnTo && !search
  function resetFilters() {
    setStatus("OUTSTANDING")
    if (!fixedSupplierId) setSupplierId("")
    setModelId("")
    setStock("ALL")
    setSaleFrom("")
    setSaleTo("")
    setGrnFrom("")
    setGrnTo("")
    setSearch("")
    setDebouncedSearch("")
  }

  const baseFilters = React.useMemo<SupplierBikeFilters>(
    () => ({
      status,
      supplierId: supplierId || undefined,
      modelId: modelId || undefined,
      scopeSupplierId: fixedSupplierId,
      stock,
      saleFrom,
      saleTo,
      grnFrom,
      grnTo,
      search: debouncedSearch,
    }),
    [status, supplierId, modelId, fixedSupplierId, stock, saleFrom, saleTo, grnFrom, grnTo, debouncedSearch],
  )
  const filters = React.useMemo<SupplierBikeFilters>(() => ({ ...baseFilters, page }), [baseFilters, page])

  // A changed filter goes back to the first page.
  const baseKey = JSON.stringify(baseFilters)
  const lastBaseKey = React.useRef(baseKey)
  React.useEffect(() => {
    if (lastBaseKey.current === baseKey) return
    lastBaseKey.current = baseKey
    setPage(0)
    setSelected(new Map())
  }, [baseKey])

  const reload = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getSupplierBikeOverview(filters)
      setOverview(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load supplier payments.")
    } finally {
      setLoading(false)
    }
  }, [filters])

  const loadedKey = React.useRef(JSON.stringify(filters))
  React.useEffect(() => {
    // The server already rendered the default view: only fetch when a filter really changed.
    const key = JSON.stringify(filters)
    if (key === loadedKey.current) return
    loadedKey.current = key
    void reload()
  }, [filters, reload])

  const { rows, summary, supplierTotals } = overview
  const pageCount = Math.max(1, Math.ceil(overview.total / overview.pageSize))
  const visible = rows
  const showCommission = overview.canSeeCommission
  const selectedRows = Array.from(selected.values())
  const selectedSupplier = new Set(selectedRows.map((r) => r.supplierId))
  const bulkOk = selectedRows.length > 0 && selectedSupplier.size === 1 && selectedRows[0].supplierId !== null && selectedRows.every((r) => r.sale)

  function toggle(set: Set<string>, id: string) {
    const next = new Set(set)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  }

  function toggleSelected(row: SupplierBikeRow) {
    setSelected((prev) => {
      const next = new Map(prev)
      if (next.has(row.payableId)) next.delete(row.payableId)
      else next.set(row.payableId, row)
      return next
    })
  }

  function done() {
    setDialog(null)
    setSelected(new Map())
    void reload()
  }

  async function exportCsv() {
    setExporting(true)
    let exportRows: SupplierBikeRow[]
    try {
      exportRows = (await getSupplierBikeExportRows(baseFilters)).rows
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not export.")
      return
    } finally {
      setExporting(false)
    }
    const header = [
      "Supplier", "Model", "Chassis no.", "Engine no.", "GRN no.", "GRN date", "Unit price", "RMV charges", "Total value", "Paid", "Balance",
      "DO amount (info)", "DO status", ...(showCommission ? ["Supplier commission (info)"] : []), "Sale", "Invoice no.", "Sale date", "Payment status", "Days since sale",
    ]
    const body = exportRows.map((r) => [
      r.supplierName ?? "", r.modelName, r.chassisNumber, r.engineNumber ?? "", r.grnNumber, formatDate(r.grnDate),
      r.unitPrice, r.rmvCharge, r.total, r.paid, r.balance,
      r.doAmount, r.doStatus ?? "", ...(showCommission ? [r.commission] : []),
      r.sale ? "Sold" : "In stock", r.sale?.invoiceNumber ?? "", r.sale ? formatDate(r.sale.saleDate) : "",
      BIKE_PAY_STATUS_LABELS[r.status], r.daysSinceSale,
    ])
    downloadCsv(`supplier-payments-${new Date().toISOString().slice(0, 10)}`, [header, ...body])
  }

  const columns = 12 + (showCommission ? 1 : 0)

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard title="Due now" value={summary.dueNow} note={`${summary.dueNowCount} sold bike${summary.dueNowCount === 1 ? "" : "s"} unpaid`} tone="text-orange-600" />
        <SummaryCard title="Not yet due" value={summary.notYetDue} note={`${summary.notYetDueCount} bike${summary.notYetDueCount === 1 ? "" : "s"} in stock`} />
        <SummaryCard title="Paid this month" value={summary.paidThisMonth} note="Payments dated this month" tone="text-emerald-600" />
        <SummaryCard title="Total balance" value={summary.totalBalance} note="Value minus paid" />
      </div>

      {!fixedSupplierId && supplierTotals.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>By supplier</CardTitle>
            <CardDescription>Follows the filters below.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Supplier</TableHead>
                  <TableHead className="text-right">Bikes</TableHead>
                  <TableHead className="text-right">Bikes sold</TableHead>
                  <TableHead className="text-right">Due amount</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {supplierTotals.map((t) => (
                  <TableRow key={t.supplierId ?? "none"}>
                    <TableCell className="font-medium">{t.supplierName}</TableCell>
                    <TableCell className="text-right">{t.bikes}</TableCell>
                    <TableCell className="text-right">{t.bikesSold}</TableCell>
                    <TableCell className="text-right">{formatMoney(t.due)}</TableCell>
                    <TableCell className="text-right">{formatMoney(t.paid)}</TableCell>
                    <TableCell className="text-right font-medium">{formatMoney(t.balance)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HandCoins className="size-5" /> Bikes from suppliers
          </CardTitle>
          <CardDescription>
            Pay the supplier for a bike after it is sold. The DO amount{showCommission ? " and the supplier commission are" : " is"} for information only and never reduce the balance.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="f-status">Payment status</Label>
              <select id="f-status" className={nativeSelectClass} value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
                {STATUS_FILTER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            {!fixedSupplierId && (
              <div className="space-y-1.5">
                <Label htmlFor="f-supplier">Supplier</Label>
                <select id="f-supplier" className={nativeSelectClass} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">All suppliers</option>
                  {overview.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="f-stock">Sold / in stock</Label>
              <select id="f-stock" className={nativeSelectClass} value={stock} onChange={(e) => setStock(e.target.value as typeof stock)}>
                <option value="ALL">Sold and in stock</option>
                <option value="SOLD">Sold</option>
                <option value="IN_STOCK">In stock</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="f-model">Model</Label>
              <select id="f-model" className={nativeSelectClass} value={modelId} onChange={(e) => setModelId(e.target.value)}>
                <option value="">All models</option>
                {overview.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="f-search">Search</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="f-search"
                  className="pl-9"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Chassis, engine no., model, colour, GRN no., invoice no."
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="f-sale-from">Sale date from</Label>
              <Input id="f-sale-from" type="date" value={saleFrom} onChange={(e) => setSaleFrom(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="f-sale-to">Sale date to</Label>
              <Input id="f-sale-to" type="date" value={saleTo} onChange={(e) => setSaleTo(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="f-grn-from">GRN date from</Label>
              <Input id="f-grn-from" type="date" value={grnFrom} onChange={(e) => setGrnFrom(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="f-grn-to">GRN date to</Label>
              <Input id="f-grn-to" type="date" value={grnTo} onChange={(e) => setGrnTo(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-sm text-muted-foreground">
                {loading ? <LoaderCircle className="inline size-4 animate-spin" /> : `${overview.total} bike${overview.total === 1 ? "" : "s"}`}
                {selectedRows.length > 0 && ` · ${selectedRows.length} selected`}
              </p>
              <p className="text-sm font-medium" data-testid="filtered-total">Filtered: {formatMoney(overview.filteredBalance)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={resetFilters} disabled={isDefault}>Reset filters</Button>
              {selectedRows.length > 0 && (
                <Button size="sm" disabled={!bulkOk} onClick={() => setDialog({ kind: "pay", rows: selectedRows })} title={bulkOk ? undefined : "Select sold bikes of one supplier"}>
                  Pay selected ({selectedRows.length})
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={exportCsv} disabled={overview.total === 0 || exporting}>
                <Download className="size-4" /> Export CSV
              </Button>
            </div>
          </div>
          {selectedRows.length > 0 && !bulkOk && (
            <p className="text-sm text-amber-700 dark:text-amber-400">Bulk pay needs sold bikes of one supplier.</p>
          )}
          {error && <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Supplier</TableHead>
                  <TableHead>Bike</TableHead>
                  <TableHead className="text-right">Unit price</TableHead>
                  <TableHead className="text-right">RMV charges</TableHead>
                  <TableHead className="text-right">Total value</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead className="text-right">DO amount <span className="font-normal text-muted-foreground">(info)</span></TableHead>
                  {showCommission && <TableHead className="text-right">Commission <span className="font-normal text-muted-foreground">(info)</span></TableHead>}
                  <TableHead>Sale</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={columns + 1} className="py-10 text-center text-muted-foreground">
                      {loading ? (
                        "Loading..."
                      ) : (
                        <div className="space-y-3">
                          <p>No bikes match these filters</p>
                          <Button size="sm" variant="outline" onClick={resetFilters}>Reset filters</Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )}
                {visible.map((row) => {
                  const open = expanded.has(row.payableId)
                  const canSelect = !!row.sale && row.supplierId !== null
                  return (
                    <React.Fragment key={row.payableId}>
                      <TableRow data-testid="bike-row" data-chassis={row.chassisNumber}>
                        <TableCell>
                          <input
                            type="checkbox"
                            aria-label={`Select ${row.chassisNumber}`}
                            className="size-4"
                            disabled={!canSelect}
                            checked={selected.has(row.payableId)}
                            onChange={() => toggleSelected(row)}
                          />
                        </TableCell>
                        <TableCell>
                          {row.supplierName ?? (
                            <button type="button" className="text-xs text-primary underline" onClick={() => setDialog({ kind: "supplier", row })}>
                              Set supplier
                            </button>
                          )}
                        </TableCell>
                        <TableCell>
                          <p className="font-medium">{row.modelName}</p>
                          <p className="text-xs">Chassis {row.chassisNumber}{row.engineNumber ? ` · Engine ${row.engineNumber}` : ""}</p>
                          <p className="text-xs text-muted-foreground">{row.grnNumber} · {formatDate(row.grnDate)}</p>
                        </TableCell>
                        <TableCell className="text-right">{formatMoney(row.unitPrice)}</TableCell>
                        <TableCell className="text-right">{formatMoney(row.rmvCharge)}</TableCell>
                        <TableCell className="text-right">{formatMoney(row.total)}</TableCell>
                        <TableCell className="text-right">{formatMoney(row.paid)}</TableCell>
                        <TableCell className="text-right font-semibold">{formatMoney(row.balance)}</TableCell>
                        <TableCell className="text-right">
                          {row.doStatus ? (
                            <>
                              <p>{row.doAmount !== null ? formatMoney(row.doAmount) : "—"}</p>
                              <p className="text-xs text-muted-foreground">{row.doStatus}</p>
                            </>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        {showCommission && <TableCell className="text-right">{row.commission !== null ? formatMoney(row.commission) : "—"}</TableCell>}
                        <TableCell>
                          {row.sale ? (
                            <>
                              <p className="font-medium">Sold</p>
                              <p className="text-xs text-muted-foreground">{row.sale.invoiceNumber} · {formatDate(row.sale.saleDate)}</p>
                            </>
                          ) : (
                            "In stock"
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusPill row={row} />
                          {row.chequeFlag && (
                            <p data-testid="cheque-flag" className="mt-1 flex items-start gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                              <TriangleAlert className="mt-0.5 size-3 shrink-0" /> {row.chequeFlag === "BOUNCED" ? "Cheque bounced" : "Cheque cancelled"}
                            </p>
                          )}
                          {row.reviewNote && (
                            <p className="mt-1 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400">
                              <TriangleAlert className="mt-0.5 size-3 shrink-0" /> Sale cancelled: review payments
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" onClick={() => setDialog({ kind: "pay", rows: [row] })}>Pay</Button>
                            <Button size="icon-sm" variant="ghost" aria-label={`Edit price of ${row.chassisNumber}`} onClick={() => setDialog({ kind: "price", row })}>
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Payment history of ${row.chassisNumber}`}
                              onClick={() => setExpanded((prev) => toggle(prev, row.payableId))}
                            >
                              {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                      {open && (
                        <TableRow>
                          <TableCell colSpan={columns + 1} className="bg-muted/30">
                            {row.reviewNote && <p className="mb-2 text-sm text-amber-700 dark:text-amber-400">{row.reviewNote}</p>}
                            <PaymentHistory row={row} onEdit={(payment) => setDialog({ kind: "edit", row, payment })} onVoid={(payment) => setDialog({ kind: "void", row, payment })} />
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  )
                })}
              </TableBody>
            </Table>
          </div>

          {pageCount > 1 && (
            <div className="flex items-center justify-between">
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <span className="text-sm text-muted-foreground">Page {page + 1} of {pageCount}</span>
              <Button size="sm" variant="outline" disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          )}
        </CardContent>
      </Card>

      {dialog?.kind === "pay" && <PayDialog rows={dialog.rows} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "price" && <PriceDialog row={dialog.row} canEditSoldPrice={overview.canEditSoldPrice} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "edit" && <EditPaymentDialog row={dialog.row} payment={dialog.payment} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "void" && <VoidPaymentDialog row={dialog.row} payment={dialog.payment} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "supplier" && <AssignSupplierDialog row={dialog.row} suppliers={overview.suppliers} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  )
}

function SummaryCard({ title, value, note, tone }: { title: string; value: number; note: string; tone?: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{title}</CardDescription>
        <CardTitle className={`text-2xl ${tone ?? ""}`}>{formatMoney(value)}</CardTitle>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground">{note}</CardContent>
    </Card>
  )
}

function PaymentHistory({ row, onEdit, onVoid }: { row: SupplierBikeRow; onEdit: (p: BikePaymentLine) => void; onVoid: (p: BikePaymentLine) => void }) {
  if (row.payments.length === 0) return <p className="text-sm text-muted-foreground">No payments yet.</p>
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Payment history</p>
      <ul className="space-y-1.5">
        {row.payments.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background p-2 text-sm">
            <div className={p.status === "VOIDED" ? "text-muted-foreground line-through" : ""}>
              <span className="font-medium">{formatMoney(p.amount)}</span> · {formatDate(p.paymentDate)} · {payMethodLabel(p.method)}
              {p.referenceNo ? ` · ${p.referenceNo}` : ""}
              {p.note ? ` · ${p.note}` : ""}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>by {p.createdByName}</span>
              {p.batchId && <Badge variant="outline">Bulk payment</Badge>}
              {p.chequeId && (
                <Link href="/dashboard/suppliers/cheques" className="inline-flex">
                  <Badge variant="outline">Cheque {p.chequeNumber}: {(p.chequeStatus ?? "").toLowerCase()}</Badge>
                </Link>
              )}
              {p.wasAdvance && <Badge className="bg-amber-500/15 text-amber-700">Advance</Badge>}
              {p.wasOverpay && <Badge className="bg-violet-500/15 text-violet-700">Overpayment</Badge>}
              {p.editReason && <span>edited: {p.editReason}</span>}
              {p.status === "VOIDED" ? (
                <span>voided by {p.voidedByName}: {p.voidReason}</span>
              ) : p.chequeId ? (
                <span>change it through the cheque</span>
              ) : (
                <>
                  <Button size="xs" variant="outline" onClick={() => onEdit(p)}>Edit</Button>
                  <Button size="xs" variant="outline" onClick={() => onVoid(p)}>Void</Button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
