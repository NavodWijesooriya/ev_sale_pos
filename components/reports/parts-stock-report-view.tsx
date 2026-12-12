"use client"

import * as React from "react"
import { ChevronDown, ChevronRight, LoaderCircle } from "lucide-react"
import { getItemMovementHistory, type ItemMovementRow, type PartsStockReport } from "@/app/actions/parts-reports"
import { ReportFilterBar, ReportHeader, dayOf } from "@/components/reports/parts-report-parts"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"
import { MOVEMENT_LABELS } from "@/lib/parts"

type View = "ALL" | "LOW" | "SLOW"

export function PartsStockReportView({ report, type, initialView = "ALL" }: { report: PartsStockReport; type: string; initialView?: View }) {
  const owner = report.isOwner
  const [view, setView] = React.useState<View>(initialView)
  const [open, setOpen] = React.useState<string | null>(null)
  const [history, setHistory] = React.useState<Record<string, ItemMovementRow[] | "loading">>({})

  const rows = report.rows.filter((r) => (view === "LOW" ? r.low : view === "SLOW" ? r.slowMoving : true))

  async function toggle(itemId: string) {
    if (open === itemId) return setOpen(null)
    setOpen(itemId)
    if (!history[itemId]) {
      setHistory((h) => ({ ...h, [itemId]: "loading" }))
      const data = await getItemMovementHistory(itemId).catch(() => [])
      setHistory((h) => ({ ...h, [itemId]: data }))
    }
  }

  function exportCsv() {
    downloadCsv("parts_stock_report.csv", [
      ["SKU", "Item", "Type", "Category", "In stock", "Reorder level", "Selling price", ...(owner ? ["Average cost", "Value"] : []), "Low stock", "Slow moving (60 days)", "Last sold / used"],
      ...rows.map((r) => [r.sku, r.name, r.type === "SPARE_PART" ? "Spare part" : "Accessory", r.categoryName ?? "", r.quantity, r.reorderLevel, r.price, ...(owner ? [r.avgCost, r.value] : []), r.low ? "Yes" : "", r.slowMoving ? "Yes" : "", r.lastSoldAt ? dayOf(r.lastSoldAt) : ""]),
    ])
  }

  const tabs: Array<[View, string]> = [
    ["ALL", `All items (${report.totals.items})`],
    ["LOW", `Low stock (${report.totals.low})`],
    ["SLOW", `Slow moving (${report.totals.slowMoving})`],
  ]
  return (
    <div className="space-y-6">
      <ReportHeader title="Parts & accessories stock" description="Current stock, valuation, low stock and items that have not moved in 60 days. Open a row for its movement history." period={`Branch: ${report.branches.find((b) => b.id === report.branchId)?.name ?? "all branches"}`} onCsv={exportCsv} />
      <ReportFilterBar
        basePath="/dashboard/reports/parts-stock"
        fields={[
          { key: "branch", label: "Branch", type: "select", value: report.branchId, options: [{ value: "", label: "All branches" }, ...report.branches.map((b) => ({ value: b.id, label: b.name }))] },
          { key: "type", label: "Type", type: "select", value: type, options: [{ value: "", label: "All" }, { value: "SPARE_PART", label: "Spare parts" }, { value: "ACCESSORY", label: "Accessories" }] },
          { key: "model", label: "Bike model", type: "select", value: report.modelId, options: [{ value: "", label: "All models" }, ...report.models.map((m) => ({ value: m.id, label: m.name }))] },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Items", String(report.totals.items)],
          ["Units in stock", String(report.totals.quantity)],
          ...(owner ? [["Stock valuation", formatLKR(report.totals.valuation ?? 0)]] : []),
          ["Low stock", String(report.totals.low)],
          ["Slow moving", String(report.totals.slowMoving)],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardHeader className="pb-1">
              <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
            </CardHeader>
            <CardContent className="text-xl font-semibold tabular-nums">{value}</CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap gap-2 print:hidden" role="tablist" aria-label="Stock view">
            {tabs.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)} className={`rounded-md border px-3 py-1 text-xs font-medium ${view === key ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>
                {label}
              </button>
            ))}
          </div>
          <CardTitle className="pt-2">{view === "LOW" ? "Low stock" : view === "SLOW" ? "Slow moving" : "Stock"}</CardTitle>
          <CardDescription>{view === "SLOW" ? "In stock but not sold or used on a service in the last 60 days." : view === "LOW" ? "At or below the reorder level." : `${rows.length} item(s).`}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="parts-stock-report">
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>SKU</TableHead>
                <TableHead>Item</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">In stock</TableHead>
                <TableHead className="text-right">Reorder</TableHead>
                <TableHead className="text-right">Price</TableHead>
                {owner && <TableHead className="text-right">Avg cost</TableHead>}
                {owner && <TableHead className="text-right">Value</TableHead>}
                <TableHead>Last sold</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={owner ? 11 : 9} className="py-6 text-center text-muted-foreground">
                    Nothing to show.
                  </TableCell>
                </TableRow>
              )}
              {rows.map((r) => (
                <React.Fragment key={r.itemId}>
                  <TableRow className="cursor-pointer" onClick={() => toggle(r.itemId)}>
                    <TableCell>{open === r.itemId ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</TableCell>
                    <TableCell className="font-mono text-xs">{r.sku}</TableCell>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell>{r.type === "SPARE_PART" ? "Spare part" : "Accessory"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.quantity}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.reorderLevel || "-"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatLKR(r.price)}</TableCell>
                    {owner && <TableCell className="text-right tabular-nums">{r.avgCost == null ? "-" : formatLKR(r.avgCost)}</TableCell>}
                    {owner && <TableCell className="text-right tabular-nums">{r.value == null ? "-" : formatLKR(r.value)}</TableCell>}
                    <TableCell>{r.lastSoldAt ? dayOf(r.lastSoldAt) : "Never"}</TableCell>
                    <TableCell className="space-x-1">
                      {r.low && <Badge variant="destructive">Low</Badge>}
                      {r.slowMoving && <Badge variant="outline">Slow</Badge>}
                    </TableCell>
                  </TableRow>
                  {open === r.itemId && (
                    <TableRow>
                      <TableCell colSpan={owner ? 11 : 9} className="bg-muted/20">
                        {history[r.itemId] === "loading" || !history[r.itemId] ? (
                          <LoaderCircle className="size-4 animate-spin" />
                        ) : (
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Date</TableHead>
                                <TableHead>Branch</TableHead>
                                <TableHead>Movement</TableHead>
                                <TableHead className="text-right">Qty</TableHead>
                                <TableHead className="text-right">Balance</TableHead>
                                <TableHead>Reason</TableHead>
                                <TableHead>By</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {(history[r.itemId] as ItemMovementRow[]).map((m) => (
                                <TableRow key={m.id}>
                                  <TableCell>{dayOf(m.createdAt)}</TableCell>
                                  <TableCell>{m.branchName}</TableCell>
                                  <TableCell>{MOVEMENT_LABELS[m.type] ?? m.type}</TableCell>
                                  <TableCell className="text-right tabular-nums">{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</TableCell>
                                  <TableCell className="text-right tabular-nums">{m.balanceAfter}</TableCell>
                                  <TableCell>{m.reason ?? "-"}</TableCell>
                                  <TableCell>{m.userName}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}
                      </TableCell>
                    </TableRow>
                  )}
                </React.Fragment>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
