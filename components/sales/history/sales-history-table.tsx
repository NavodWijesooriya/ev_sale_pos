"use client"

import { CancelledBadge, ShowCancelledToggle } from "@/components/sales/cancelled-badge"
import * as React from "react"
import Link from "next/link"
import { batchOfUnit, matchesBatch } from "@/lib/batch"
import { Download, Eye, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatLKR } from "@/lib/currency"
import { downloadCsv } from "@/lib/csv"
import { colomboDateKey } from "@/lib/dates"
import { emptyDateFilter, isDateFilterActive, matchesDateFilter, type DateFilter } from "@/lib/date-filter"
import { DO_STAGE_LABELS } from "@/lib/documents"
import {
  BADGE_TONE_CLASSES,
  DO_BADGE,
  paymentMethodLabel,
  rmvBadge,
  type BadgeTone,
} from "@/lib/sales-history-status"
import { DateFilterFields } from "@/components/shared/date-filter-fields"
import {

  InvoiceDialog,
  type SalesHistoryInvoice,
} from "@/components/sales/history/invoice-dialog"

interface SalesHistoryTableProps {
  sales: SalesHistoryInvoice[]
  /** Received Documents access: without it the badges show but do not link. */
  canOpenDocuments?: boolean
  /** Date range to start with (from a report drill-down link), "YYYY-MM-DD" or "". */
  initialFrom?: string
  initialTo?: string
}

const modelOf = (sale: SalesHistoryInvoice) =>
  sale.items.map(({ vehicle }) => `${vehicle.vehicleModel.brand} ${vehicle.vehicleModel.modelName}`).join(", ")

const isCancelled = (sale: SalesHistoryInvoice) => sale.status === "CANCELLED"
/** Finance sale whose Delivery Order is not recorded yet. */
const isPendingDo = (sale: SalesHistoryInvoice) => sale.doStage === "AWAITING_DO"
/** Bike not handed over yet (documents, RMV or plate/CR still outstanding). */
const isPendingRmv = (sale: SalesHistoryInvoice) => !isCancelled(sale) && sale.rmv?.key !== "HANDED_OVER"

function StatusBadge({ label, tone, href, title }: { label: string; tone: BadgeTone; href?: string; title?: string }) {
  const className = `inline-flex w-fit items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${BADGE_TONE_CLASSES[tone]}`
  return href ? (
    <Link href={href} title={title} className={`${className} hover:opacity-80`}>
      {label}
    </Link>
  ) : (
    <span title={title} className={className}>
      {label}
    </span>
  )
}

function FilterChip({
  active,
  onClick,
  label,
  count,
  testId,
}: {
  active: boolean
  onClick: () => void
  label: string
  count: number
  testId: string
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors ${
        active ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted"
      }`}
    >
      {label}
      <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${active ? "bg-primary-foreground/20" : "bg-muted"}`}>
        {count}
      </span>
    </button>
  )
}

export function SalesHistoryTable({ sales, canOpenDocuments = false, initialFrom = "", initialTo = "" }: SalesHistoryTableProps) {
  const [query, setQuery] = React.useState("")
  const [dates, setDates] = React.useState<DateFilter>({ ...emptyDateFilter, from: initialFrom, to: initialTo })
  const [showCancelled, setShowCancelled] = React.useState(true)
  const [pendingDo, setPendingDo] = React.useState(false)
  const [pendingRmv, setPendingRmv] = React.useState(false)
  const [modelFilter, setModelFilter] = React.useState("")
  const [selectedSale, setSelectedSale] = React.useState<SalesHistoryInvoice | null>(null)

  // Models that appear in the sales (for the Model filter), keyed by model id.
  const modelOptions = React.useMemo(() => {
    const map = new Map<string, string>()
    for (const sale of sales) {
      for (const { vehicle } of sale.items) {
        if (vehicle.vehicleModel.id) map.set(vehicle.vehicleModel.id, `${vehicle.vehicleModel.brand} ${vehicle.vehicleModel.modelName}`)
      }
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [sales])

  const baseSales = React.useMemo(() => {
    const search = query.trim().toLocaleLowerCase()
    return sales.filter((sale) => {
      if (modelFilter && !sale.items.some(({ vehicle }) => vehicle.vehicleModel.id === modelFilter)) return false
      if (!showCancelled && sale.status === "CANCELLED") return false
      if (!matchesDateFilter(sale.saleDate, dates)) return false
      if (!search) return true
      const vehicleText = sale.items
        .map(({ vehicle }) => `${vehicle.vehicleModel.brand} ${vehicle.vehicleModel.modelName} ${vehicle.chassisNumber}`)
        .join(" ")
        .toLocaleLowerCase()
      return (
        sale.invoiceNumber.toLocaleLowerCase().includes(search) ||
        sale.customer.name.toLocaleLowerCase().includes(search) ||
        vehicleText.includes(search) ||
        // round / batch or unit number: "JM 01", "jm01", "JM0102"
        sale.items.some(({ vehicle }) => matchesBatch(search, vehicle.unitGrnNumber, batchOfUnit(vehicle.unitGrnNumber)))
      )
    })
  }, [query, dates, sales, showCancelled, modelFilter])

  // The chip counts follow the search and dates: they say how many of THOSE sales are pending.
  const pendingDoCount = baseSales.filter(isPendingDo).length
  const pendingRmvCount = baseSales.filter(isPendingRmv).length
  const filteredSales = React.useMemo(
    () => baseSales.filter((sale) => (!pendingDo || isPendingDo(sale)) && (!pendingRmv || isPendingRmv(sale))),
    [baseSales, pendingDo, pendingRmv],
  )
  const cancelledCount = sales.filter((sale) => sale.status === "CANCELLED").length

  // The export is exactly what the table shows: same search, same dates, same filters.
  function exportCsv() {
    const rows = [
      ["Invoice No", "Status", "Date", "Customer", "Bike Model", "Chassis No", "Battery Serial No", "Total (Rs.)", "Advance Deducted (Rs.)", "Payment Method", "DO Status", "RMV Status"],
      ...filteredSales.map((sale) => [
        sale.invoiceNumber,
        sale.status === "CANCELLED" ? "CANCELLED" : "Completed",
        colomboDateKey(new Date(sale.saleDate)),
        sale.customer.name,
        modelOf(sale),
        sale.items.map(({ vehicle }) => vehicle.chassisNumber).join(", "),
        sale.items.map(({ vehicle }) => vehicle.batterySerialNumber ?? "").join(", "),
        sale.totalAmount,
        sale.advancePayment?.amount ?? 0,
        sale.paymentMethod || sale.paymentType === "FINANCE" ? paymentMethodLabel(sale) : "",
        sale.doStage ? DO_BADGE[sale.doStage].label : "",
        rmvBadge(sale.rmv, isCancelled(sale)).label,
      ]),
    ]
    const range = dates.date || [dates.from, dates.to].filter(Boolean).join("_to_")
    downloadCsv(`sales-history${range ? `_${range}` : ""}`, rows)
  }

  return (
    <>
      <div className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search sales history"
                className="pl-9"
                placeholder="Search invoice, customer, or vehicle..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <DateFilterFields value={dates} onChange={setDates} idPrefix="sales-history" />
            <select
              aria-label="Filter by bike model"
              data-testid="filter-model"
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={modelFilter}
              onChange={(event) => setModelFilter(event.target.value)}
            >
              <option value="">All models</option>
              {modelOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap items-center gap-2">
              <FilterChip
                testId="filter-pending-do"
                label="Pending DO"
                count={pendingDoCount}
                active={pendingDo}
                onClick={() => setPendingDo((value) => !value)}
              />
              <FilterChip
                testId="filter-pending-rmv"
                label="Pending RMV"
                count={pendingRmvCount}
                active={pendingRmv}
                onClick={() => setPendingRmv((value) => !value)}
              />
            </div>
            <ShowCancelledToggle checked={showCancelled} onChange={setShowCancelled} count={cancelledCount} />
          </div>
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            onClick={exportCsv}
            disabled={filteredSales.length === 0}
          >
            <Download className="size-4" />
            Export CSV
          </Button>
        </div>

        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Invoice No</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Bike Model</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Advance Deducted</TableHead>
                <TableHead>Payment Method</TableHead>
                <TableHead>DO</TableHead>
                <TableHead>RMV</TableHead>
                <TableHead className="text-right">Invoice</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredSales.length ? (
                filteredSales.map((sale) => (
                  <TableRow key={sale.id} className={sale.status === "CANCELLED" ? "bg-red-500/5" : undefined}>
                    <TableCell className="font-medium">
                      {sale.invoiceNumber}
                      {sale.status === "CANCELLED" && (
                        <CancelledBadge type={sale.cancelType} reason={sale.cancelReason} className="mt-1 block" />
                      )}
                    </TableCell>
                    <TableCell data-testid="sale-date">{colomboDateKey(new Date(sale.saleDate))}</TableCell>
                    <TableCell>{sale.customer.name}</TableCell>
                    <TableCell className="max-w-56">
                      {sale.items.map(({ vehicle }) => (
                        <div key={vehicle.chassisNumber} className="truncate">
                          <span data-testid="sale-model">
                            {vehicle.vehicleModel.brand} {vehicle.vehicleModel.modelName}
                          </span>
                          <span className="block text-[11px] text-muted-foreground">{vehicle.chassisNumber}</span>
                        </div>
                      ))}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatLKR(sale.totalAmount)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {sale.advancePayment?.amount
                        ? `− ${formatLKR(sale.advancePayment.amount)}`
                        : "—"}
                    </TableCell>
                    <TableCell data-testid="sale-payment-method">{paymentMethodLabel(sale)}</TableCell>
                    <TableCell data-testid="sale-do-status">
                      {sale.doStage ? (
                        <StatusBadge
                          {...DO_BADGE[sale.doStage]}
                          title={DO_STAGE_LABELS[sale.doStage]}
                          href={canOpenDocuments ? `/dashboard/documents/delivery-orders?sale=${sale.id}` : undefined}
                        />
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell data-testid="sale-rmv-status">
                      <StatusBadge
                        {...rmvBadge(sale.rmv, isCancelled(sale))}
                        href={canOpenDocuments && !isCancelled(sale) ? `/dashboard/documents/rmv?sale=${sale.id}` : undefined}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-2"
                        onClick={() => setSelectedSale(sale)}
                      >
                        <Eye className="size-4" />
                        View
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={10} className="h-28 text-center text-muted-foreground">
                    {sales.length
                      ? isDateFilterActive(dates) || query.trim() || pendingDo || pendingRmv
                        ? "No sales match your search, dates or filters."
                        : "No sales match your search."
                      : "No sales have been recorded yet."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>
      <InvoiceDialog
        sale={selectedSale}
        open={Boolean(selectedSale)}
        onOpenChange={(open) => {
          if (!open) setSelectedSale(null)
        }}
      />
    </>
  )
}
