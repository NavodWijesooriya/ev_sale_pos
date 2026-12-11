"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Download, Loader2, Printer, TrendingUp, X } from "lucide-react"
import { toast } from "sonner"
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { getPnlDrilldown } from "@/app/actions/profit-loss"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"
import type { PnlBasis, PnlDrilldown, PnlLine, PnlReport, PnlSeries } from "@/lib/profit-loss"

const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
const netClass = (n: number) => (n > 0 ? "text-emerald-700 dark:text-emerald-400" : n < 0 ? "text-red-600 dark:text-red-400" : "")

/** Owner only: monthly Profit & Loss with drill-down, chart, CSV and a printable view. */
export function ProfitLossView({ report }: { report: PnlReport }) {
  const router = useRouter()
  const [drill, setDrill] = React.useState<PnlDrilldown | null>(null)
  const [drillLoading, setDrillLoading] = React.useState(false)
  const requestId = React.useRef(0)

  function go(next: Partial<{ from: string; to: string; branch: string; basis: PnlBasis }>) {
    const query = new URLSearchParams()
    const merged = { from: report.from, to: report.to, branch: report.branchId, basis: report.basis, ...next }
    for (const [key, value] of Object.entries(merged)) if (value) query.set(key, value)
    router.push(`/dashboard/settings/profit-loss?${query.toString()}`)
  }

  async function open(line: PnlLine, monthKey: string) {
    const id = ++requestId.current
    setDrillLoading(true)
    try {
      const result = await getPnlDrilldown({ line: line.key, month: monthKey, branchId: report.branchId, basis: report.basis })
      if (id === requestId.current) setDrill(result)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load the records.")
    } finally {
      if (id === requestId.current) setDrillLoading(false)
    }
  }

  const chartData = report.months.map((m, i) => ({
    month: m.label,
    Income: report.totalIncome.values[i],
    Expenses: report.totalExpenses.values[i],
    Net: report.net.values[i],
  }))

  function exportCsv() {
    const header = ["Line", ...report.months.map((m) => m.label), "Total", "Monthly average"]
    const line = (l: PnlLine) => [l.label, ...l.values, l.total, l.average]
    const series = (label: string, s: PnlSeries) => [label, ...s.values, s.total, s.average]
    downloadCsv(`profit-and-loss_${report.from}_to_${report.to}_${report.basis}`, [
      [`Profit & Loss (${report.basis === "expected" ? "Expected: earned in the month" : "Received: cash received / paid in the month"})`, report.branchId ? report.branches.find((b) => b.id === report.branchId)?.name ?? "" : "All branches"],
      header,
      ["INCOME"],
      ...report.income.map(line),
      series("Total income", report.totalIncome),
      ["EXPENSES"],
      ...report.expenses.map(line),
      series("Total expenses", report.totalExpenses),
      series("NET PROFIT / LOSS", report.net),
    ])
  }

  function exportDrill() {
    if (!drill) return
    downloadCsv(`pnl-records_${drill.month}`, [
      [drill.title],
      ["Date", "Reference", "Description", "Amount (Rs.)"],
      ...drill.rows.map((r) => [r.date, r.reference, r.description, r.amount]),
      ["Total", "", "", drill.total],
    ])
  }

  const renderLine = (l: PnlLine) => (
    <TableRow key={l.key}>
      <TableCell className="sticky left-0 z-10 min-w-56 bg-card">
        <div className="font-medium">{l.label}</div>
        {l.note && <div className="text-xs text-muted-foreground print:hidden">{l.note}</div>}
      </TableCell>
      {l.values.map((value, i) => (
        <TableCell key={report.months[i].key} className="text-right tabular-nums">
          {value === 0 ? (
            <span className="text-muted-foreground">-</span>
          ) : (
            <button type="button" className="rounded px-1 text-primary hover:underline print:text-foreground" title="Show the records" onClick={() => void open(l, report.months[i].key)} data-testid={`pnl-cell-${l.key}`}>
              {formatLKR(value)}
            </button>
          )}
        </TableCell>
      ))}
      <TableCell className="text-right font-medium tabular-nums">{formatLKR(l.total)}</TableCell>
      <TableCell className="text-right tabular-nums text-muted-foreground">{formatLKR(l.average)}</TableCell>
    </TableRow>
  )

  const renderTotal = (label: string, s: PnlSeries, tone: "plain" | "net", testId: string) => (
    <TableRow className="bg-muted/40 font-semibold hover:bg-muted/40" data-testid={testId}>
      <TableCell className="sticky left-0 z-10 bg-muted">{label}</TableCell>
      {s.values.map((value, i) => (
        <TableCell key={report.months[i].key} className={`text-right tabular-nums ${tone === "net" ? netClass(value) : ""}`}>{formatLKR(value)}</TableCell>
      ))}
      <TableCell className={`text-right tabular-nums ${tone === "net" ? netClass(s.total) : ""}`}>{formatLKR(s.total)}</TableCell>
      <TableCell className={`text-right tabular-nums ${tone === "net" ? netClass(s.average) : ""}`}>{formatLKR(s.average)}</TableCell>
    </TableRow>
  )

  const sectionRow = (label: string) => (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={report.months.length + 3} className="bg-muted/20 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</TableCell>
    </TableRow>
  )

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 border-b pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><TrendingUp className="size-6 text-primary" /> Profit &amp; Loss</h1>
          <p className="text-sm text-muted-foreground">
            Income (the Income Report plus other income) minus payroll, GRN transport and recorded expenses, month by month. Owner only.
          </p>
          <p className="hidden text-sm print:block">
            {report.months[0].label} to {report.months[report.months.length - 1].label} · {report.branchId ? report.branches.find((b) => b.id === report.branchId)?.name : "All branches"} · {report.basis === "expected" ? "Expected basis" : "Received basis"}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button type="button" variant="outline" size="sm" onClick={exportCsv} data-testid="export-pnl"><Download className="size-3.5" /> CSV</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => window.print()}><Printer className="size-3.5" /> Print</Button>
        </div>
      </header>

      <Card className="print:hidden">
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1"><Label htmlFor="pnl-from" className="text-xs">From month</Label><Input id="pnl-from" type="month" className="h-9" value={report.from} onChange={(e) => e.target.value && go({ from: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="pnl-to" className="text-xs">To month</Label><Input id="pnl-to" type="month" className="h-9" value={report.to} onChange={(e) => e.target.value && go({ to: e.target.value })} /></div>
          <div className="space-y-1">
            <Label htmlFor="pnl-branch" className="text-xs">Branch</Label>
            <select id="pnl-branch" className={selectClass} value={report.branchId} onChange={(e) => go({ branch: e.target.value })}>
              <option value="">All branches</option>
              {report.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pnl-basis" className="text-xs">Basis</Label>
            <select id="pnl-basis" className={selectClass} value={report.basis} onChange={(e) => go({ basis: e.target.value as PnlBasis })} data-testid="pnl-basis">
              <option value="expected">Expected (earned in the month)</option>
              <option value="received">Received (cash received / paid in the month)</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {report.basis === "received" && (
        <p className="text-xs text-muted-foreground print:hidden">
          Received basis: supplier, parts, finance and insurance commission count in the month the money came in. Everything else is earned and paid at once; salaries and staff commission have no payment records, so they count in the month they are earned.
        </p>
      )}
      {report.branchId && (
        <p className="text-xs text-muted-foreground print:hidden">
          One branch chosen: supplier and parts commission are left out (they are not split by branch)
          {report.sharedExpensesLeftOut ? `, and ${report.sharedExpensesLeftOut.count} all-branches expense${report.sharedExpensesLeftOut.count === 1 ? "" : "s"} (${formatLKR(report.sharedExpensesLeftOut.amount)}) are not included` : ""}.
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead className="sticky left-0 z-10 bg-muted">&nbsp;</TableHead>
              {report.months.map((m) => <TableHead key={m.key} className="text-right whitespace-nowrap">{m.label}</TableHead>)}
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right whitespace-nowrap">Monthly avg.</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sectionRow("Income")}
            {report.income.map(renderLine)}
            {renderTotal("Total income", report.totalIncome, "plain", "pnl-total-income")}
            {sectionRow("Expenses")}
            {report.expenses.map(renderLine)}
            {renderTotal("Total expenses", report.totalExpenses, "plain", "pnl-total-expenses")}
            {renderTotal("NET PROFIT / LOSS", report.net, "net", "pnl-net")}
          </TableBody>
        </Table>
      </div>

      {(drill || drillLoading) && (
        <Card data-testid="pnl-drilldown" className="print:hidden">
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">{drill?.title ?? "Loading..."} {drillLoading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}</CardTitle>
              {drill && <CardDescription>{drill.rows.length} record{drill.rows.length === 1 ? "" : "s"} · total {formatLKR(drill.total)}</CardDescription>}
            </div>
            <div className="flex gap-2">
              {drill && <Button type="button" variant="outline" size="sm" onClick={exportDrill}><Download className="size-3.5" /> CSV</Button>}
              <Button type="button" variant="ghost" size="sm" onClick={() => setDrill(null)} aria-label="Close"><X className="size-4" /></Button>
            </div>
          </CardHeader>
          {drill && (
            <CardContent>
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader><TableRow className="bg-muted/40"><TableHead>Date</TableHead><TableHead>Reference</TableHead><TableHead>Details</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {drill.rows.length === 0 ? (
                      <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">No records.</TableCell></TableRow>
                    ) : drill.rows.map((r, i) => (
                      <TableRow key={`${r.reference}-${i}`}>
                        <TableCell className="whitespace-nowrap">{r.date}</TableCell>
                        <TableCell>{r.href ? <Link href={r.href} className="font-medium text-primary hover:underline">{r.reference || "Open"}</Link> : r.reference}</TableCell>
                        <TableCell>{r.description}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatLKR(r.amount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {drill.truncated && <p className="mt-2 text-xs text-muted-foreground">Showing the first {drill.rows.length} records.</p>}
            </CardContent>
          )}
        </Card>
      )}

      <Card className="print:break-inside-avoid">
        <CardHeader>
          <CardTitle>Income vs expenses</CardTitle>
          <CardDescription>Bars: income and expenses. Line: net profit / loss.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} tickFormatter={(v: number) => (Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                <Tooltip formatter={(value) => formatLKR(Number(value))} />
                <Legend />
                <Bar dataKey="Income" fill="#16a34a" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Expenses" fill="#dc2626" radius={[3, 3, 0, 0]} />
                <Line type="monotone" dataKey="Net" stroke="#2563eb" strokeWidth={2} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
