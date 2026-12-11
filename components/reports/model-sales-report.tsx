"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, Download, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import {
  getModelSalesDrilldown,
  getModelSalesMonthly,
  getModelSalesReport,
} from "@/app/actions/model-sales-report"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"
import { colomboDateKey } from "@/lib/dates"
import {
  DATE_PRESETS,
  DATE_PRESET_LABELS,
  PAYMENT_FILTERS,
  resolvePreset,
  type DatePreset,
  type ModelDrilldownData,
  type ModelMonthlyData,
  type ModelSalesFilters,
  type ModelSalesReportData,
  type PaymentFilter,
} from "@/lib/model-sales"

const COLOURS = ["#2563eb", "#16a34a", "#f59e0b", "#dc2626", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#9ca3af"]
const MAX_SERIES = 8
const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
const day = (iso: string) => colomboDateKey(new Date(iso))

/**
 * Sales by model: table, drill-down per model, monthly chart and CSV export. Used on the Reports page (tab) and on
 * its own route; `initial` is the server-rendered first load (the tab loads it on first view instead).
 */
export function ModelSalesReport({ initial }: { initial?: ModelSalesReportData }) {
  const [report, setReport] = React.useState<ModelSalesReportData | null>(initial ?? null)
  const [monthly, setMonthly] = React.useState<ModelMonthlyData | null>(null)
  const [filters, setFilters] = React.useState<ModelSalesFilters | null>(initial?.filters ?? null)
  const [preset, setPreset] = React.useState<DatePreset>("this-month")
  const [loading, setLoading] = React.useState(false)
  const [drill, setDrill] = React.useState<ModelDrilldownData | null>(null)
  const [drillLoading, setDrillLoading] = React.useState(false)
  const requestId = React.useRef(0)

  const load = React.useCallback(async (next: Partial<ModelSalesFilters> | undefined) => {
    const id = ++requestId.current
    try {
      const [data, chart] = await Promise.all([getModelSalesReport(next), getModelSalesMonthly(next)])
      if (id !== requestId.current) return
      setReport(data)
      setMonthly(chart)
      setFilters(data.filters)
      setDrill(null)
    } catch (error) {
      if (id === requestId.current) toast.error(error instanceof Error ? error.message : "Could not load the report.")
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [])

  // First load (the chart always loads here; the table too unless the server already rendered it).
  React.useEffect(() => {
    let cancelled = false
    Promise.all([getModelSalesReport(initial?.filters), getModelSalesMonthly(initial?.filters)])
      .then(([data, chart]) => {
        if (cancelled) return
        setReport(data)
        setMonthly(chart)
        setFilters(data.filters)
      })
      .catch((error: unknown) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : "Could not load the report.")
      })
    return () => {
      cancelled = true
    }
  }, [initial])

  function change(patch: Partial<ModelSalesFilters>) {
    if (!filters) return
    const next = { ...filters, ...patch }
    setFilters(next)
    setLoading(true)
    void load(next)
  }

  function pickPreset(value: DatePreset) {
    setPreset(value)
    if (value === "custom") return
    const range = resolvePreset(value, colomboDateKey(new Date()))
    change(range)
  }

  async function openModel(modelId: string) {
    if (!filters) return
    setDrillLoading(true)
    try {
      setDrill(await getModelSalesDrilldown(modelId, filters))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load the model.")
    } finally {
      setDrillLoading(false)
    }
  }

  function exportTable() {
    if (!report) return
    const f = report.filters
    downloadCsv(`sales-by-model_${f.from}_to_${f.to}`, [
      ["Model", "Units sold", "Cash", "Finance", "Revenue (Rs.)", "Average price (Rs.)", "Stock now", "Share of units (%)"],
      ...report.rows.map((r) => [r.modelName, r.units, r.cashUnits, r.financeUnits, r.revenue, r.averagePrice, r.stock, r.sharePercent]),
      ["Total", report.totals.units, report.totals.cashUnits, report.totals.financeUnits, report.totals.revenue, report.totals.averagePrice, report.totals.stock, report.totals.units > 0 ? 100 : 0],
    ])
  }

  function exportDrill() {
    if (!drill || !report) return
    const f = report.filters
    downloadCsv(`sales-by-model_${drill.modelName.replace(/[^A-Za-z0-9]+/g, "-")}_${f.from}_to_${f.to}`, [
      ["Colour", "Units"],
      ...drill.colours.map((c) => [c.colour, c.units]),
      [],
      ["Date", "Invoice", "Customer", "Chassis", "Colour", "Branch", "Payment type"],
      ...drill.sales.map((s) => [day(s.saleDate), s.invoiceNumber, s.customerName, s.chassisNumber, s.colour, s.branchName, s.paymentType]),
    ])
  }

  // Chart rows: one bar per month, one stack segment per model (the busiest MAX_SERIES; the rest are grouped).
  const chart = React.useMemo(() => {
    if (!monthly) return { data: [] as Array<Record<string, number | string>>, keys: [] as string[] }
    const top = monthly.series.slice(0, MAX_SERIES)
    const rest = monthly.series.slice(MAX_SERIES)
    const keys = top.map((s) => s.modelName)
    if (rest.length > 0) keys.push("Other models")
    const data = monthly.months.map((m, i) => {
      const row: Record<string, number | string> = { month: m.label }
      for (const s of top) row[s.modelName] = s.units[i]
      if (rest.length > 0) row["Other models"] = rest.reduce((sum, s) => sum + s.units[i], 0)
      return row
    })
    return { data, keys }
  }, [monthly])

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1">
            <Label htmlFor="msm-preset" className="text-xs">Period</Label>
            <select id="msm-preset" className={selectClass} value={preset} onChange={(e) => pickPreset(e.target.value as DatePreset)}>
              {DATE_PRESETS.map((p) => (
                <option key={p} value={p}>{DATE_PRESET_LABELS[p]}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="msm-from" className="text-xs">From</Label>
            <Input id="msm-from" type="date" className="h-9" value={filters?.from ?? ""} onChange={(e) => { if (e.target.value) { setPreset("custom"); change({ from: e.target.value }) } }} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="msm-to" className="text-xs">To</Label>
            <Input id="msm-to" type="date" className="h-9" value={filters?.to ?? ""} onChange={(e) => { if (e.target.value) { setPreset("custom"); change({ to: e.target.value }) } }} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="msm-branch" className="text-xs">Branch</Label>
            <select id="msm-branch" className={selectClass} value={filters?.branchId ?? ""} disabled={report ? !report.canPickBranch : true} onChange={(e) => change({ branchId: e.target.value })}>
              {report?.canPickBranch !== false && <option value="">All branches</option>}
              {report?.branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="msm-pay" className="text-xs">Payment type</Label>
            <select id="msm-pay" className={selectClass} value={filters?.payment ?? "all"} onChange={(e) => change({ payment: e.target.value as PaymentFilter })}>
              {PAYMENT_FILTERS.map((p) => (
                <option key={p} value={p}>{p === "all" ? "All" : p === "cash" ? "Cash" : "Finance"}</option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {drill ? (
        <Card data-testid="model-drilldown">
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>{drill.modelName}</CardTitle>
              <CardDescription>Colours and sales in the selected period (cancelled sales left out).</CardDescription>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={exportDrill}><Download className="size-3.5" /> CSV</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setDrill(null)}><ArrowLeft className="size-3.5" /> Back</Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="max-w-sm overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40"><TableHead>Colour</TableHead><TableHead className="text-right">Units</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {drill.colours.length === 0 ? (
                    <TableRow><TableCell colSpan={2} className="text-center text-muted-foreground">No sales in this period.</TableCell></TableRow>
                  ) : drill.colours.map((c) => (
                    <TableRow key={c.colour}><TableCell>{c.colour}</TableCell><TableCell className="text-right tabular-nums">{c.units}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead>Date</TableHead><TableHead>Invoice</TableHead><TableHead>Customer</TableHead>
                    <TableHead>Chassis</TableHead><TableHead>Colour</TableHead><TableHead>Branch</TableHead><TableHead>Payment</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {drill.sales.map((s) => (
                    <TableRow key={s.saleId}>
                      <TableCell className="whitespace-nowrap">{day(s.saleDate)}</TableCell>
                      <TableCell><Link className="font-medium text-primary hover:underline" href={`/dashboard/sales/${s.saleId}`}>{s.invoiceNumber}</Link></TableCell>
                      <TableCell>{s.customerName}</TableCell>
                      <TableCell className="font-mono text-xs">{s.chassisNumber}</TableCell>
                      <TableCell>{s.colour}</TableCell>
                      <TableCell>{s.branchName}</TableCell>
                      <TableCell>{s.paymentType}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {drill.truncated && <p className="text-xs text-muted-foreground">Showing the latest {drill.sales.length} sales. Narrow the dates to see the rest.</p>}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">Sales by model {(loading || drillLoading) && <Loader2 className="size-4 animate-spin text-muted-foreground" />}</CardTitle>
              <CardDescription>Revenue is the bike price only. Click a model for its colours and sales. Stock is bikes available now.</CardDescription>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={exportTable} disabled={!report || report.rows.length === 0} data-testid="export-model-sales">
              <Download className="size-3.5" /> CSV
            </Button>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead>Model</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Cash</TableHead>
                    <TableHead className="text-right">Finance</TableHead>
                    <TableHead className="text-right">Revenue</TableHead>
                    <TableHead className="text-right">Avg. price</TableHead>
                    <TableHead className="text-right">In stock</TableHead>
                    <TableHead className="text-right">Share</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!report ? (
                    <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground">Loading...</TableCell></TableRow>
                  ) : report.rows.length === 0 ? (
                    <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground">No bikes sold in this period.</TableCell></TableRow>
                  ) : (
                    <>
                      {report.rows.map((row) => (
                        <TableRow key={row.modelId} className="cursor-pointer hover:bg-muted/40" onClick={() => void openModel(row.modelId)}>
                          <TableCell className="font-medium text-primary">{row.modelName}</TableCell>
                          <TableCell className="text-right tabular-nums">{row.units}</TableCell>
                          <TableCell className="text-right tabular-nums">{row.cashUnits}</TableCell>
                          <TableCell className="text-right tabular-nums">{row.financeUnits}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatLKR(row.revenue)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatLKR(row.averagePrice)}</TableCell>
                          <TableCell className="text-right tabular-nums">{row.stock}</TableCell>
                          <TableCell className="text-right tabular-nums">{row.sharePercent.toFixed(1)}%</TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-muted/40 font-semibold hover:bg-muted/40">
                        <TableCell>Total</TableCell>
                        <TableCell className="text-right tabular-nums">{report.totals.units}</TableCell>
                        <TableCell className="text-right tabular-nums">{report.totals.cashUnits}</TableCell>
                        <TableCell className="text-right tabular-nums">{report.totals.financeUnits}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatLKR(report.totals.revenue)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatLKR(report.totals.averagePrice)}</TableCell>
                        <TableCell className="text-right tabular-nums">{report.totals.stock}</TableCell>
                        <TableCell className="text-right tabular-nums">{report.totals.units > 0 ? "100.0%" : "-"}</TableCell>
                      </TableRow>
                    </>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Units sold per month, by model</CardTitle>
          <CardDescription>Last 12 months. Follows the branch and payment type filters, not the dates.</CardDescription>
        </CardHeader>
        <CardContent>
          {!monthly || chart.keys.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{monthly ? "No sales in the last 12 months." : "Loading..."}</p>
          ) : (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart.data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  {chart.keys.map((key, i) => (
                    <Bar key={key} dataKey={key} stackId="units" fill={COLOURS[i % COLOURS.length]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
