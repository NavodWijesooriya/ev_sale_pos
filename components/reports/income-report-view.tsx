"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Download, Printer, Wallet } from "lucide-react"
import type { IncomeAmounts, IncomeReport } from "@/app/actions/income-report"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"

const day = (iso: string) => iso.slice(0, 10)

function Pair({ value }: { value: IncomeAmounts | null }) {
  if (!value) return <span className="text-muted-foreground">-</span>
  return (
    <div className="space-y-0.5 text-right">
      <div>{formatLKR(value.expected)}</div>
      <div className="text-xs text-muted-foreground">received {formatLKR(value.received)}</div>
    </div>
  )
}

/** Owner-only: dealership income = supplier + finance + insurance commission, each expected vs received. */
export function IncomeReportView({ report }: { report: IncomeReport }) {
  const router = useRouter()

  function go(next: Partial<{ from: string; to: string; branch: string }>) {
    const query = new URLSearchParams()
    const merged = { from: report.from, to: report.to, branch: report.branchId, ...next }
    for (const [key, value] of Object.entries(merged)) if (value) query.set(key, value)
    router.push(`/dashboard/reports/income?${query.toString()}`)
  }

  const lines: Array<{ key: string; label: string; note: string; value: IncomeAmounts | null }> = [
    { key: "supplier", label: "Supplier commission", note: report.supplierIncluded ? "Monthly target commission (whole months in the range)" : "Left out: it is not split by branch", value: report.totals.supplier },
    { key: "parts-commission", label: "Parts commission from suppliers", note: report.supplierIncluded ? "Monthly commission on parts and accessories bought from suppliers (expected from the parts sold or purchased; received = what the suppliers paid)" : "Left out: it is not split by branch", value: report.totals.partsCommission },
    { key: "finance", label: "Finance commission", note: "From finance companies, by sale date", value: report.totals.finance },
    { key: "insurance", label: "Insurance commission", note: "From insurance companies, by sale date", value: report.totals.insurance },
    { key: "spare-parts", label: "Spare parts sale profit", note: "Selling price minus cost on parts from outside vendors (supplier parts earn the commission above; cancelled sales left out)", value: report.totals.sparePartsProfit },
    { key: "accessories", label: "Accessories sale profit", note: "Selling price minus cost on accessories from outside vendors", value: report.totals.accessoriesProfit },
    { key: "service-labour", label: "Service labour income", note: "Labour charged on completed service jobs", value: report.totals.serviceLabour },
  ]

  function exportCsv() {
    downloadCsv(`income_${report.from}_to_${report.to}.csv`, [
      ["Section", "Month / Invoice", "Date", "Customer", "Branch", "Supplier expected", "Supplier received", "Parts commission expected", "Parts commission received", "Finance expected", "Finance received", "Insurance expected", "Insurance received", "Total expected", "Total received", "Spare parts profit", "Accessories profit", "Service labour"],
      ...report.months.map((m) => [
        "Month", m.month, "", "", "",
        m.supplier?.expected ?? "", m.supplier?.received ?? "",
        m.partsCommission?.expected ?? "", m.partsCommission?.received ?? "",
        m.finance.expected, m.finance.received, m.insurance.expected, m.insurance.received,
        m.total.expected, m.total.received,
        m.sparePartsProfit.expected, m.accessoriesProfit.expected, m.serviceLabour.expected,
      ]),
      ["Total", `${report.from} to ${report.to}`, "", "", "",
        report.totals.supplier?.expected ?? "", report.totals.supplier?.received ?? "",
        report.totals.partsCommission?.expected ?? "", report.totals.partsCommission?.received ?? "",
        report.totals.finance.expected, report.totals.finance.received, report.totals.insurance.expected, report.totals.insurance.received,
        report.totals.total.expected, report.totals.total.received,
        report.totals.sparePartsProfit.expected, report.totals.accessoriesProfit.expected, report.totals.serviceLabour.expected],
      ...report.sales.map((s) => [
        "Sale", s.invoiceNumber, day(s.saleDate), s.customerName, s.branchName, "", "", "", "",
        s.finance.expected, s.finance.received, s.insurance.expected, s.insurance.received,
        s.finance.expected + s.insurance.expected, s.finance.received + s.insurance.received, "", "", "",
      ]),
    ])
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 border-b pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex print:hidden">
            <Wallet className="size-5" />
          </span>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Income report</h1>
            <p className="text-sm text-muted-foreground">
              Bikes are sold at the supplier&apos;s price, so there is no margin on the bike. The dealership&apos;s income is the three commissions below, plus the profit on spare parts and accessories it sells and the labour it charges on service jobs. Free items are supplied by the supplier and cost nothing. Owner only.
            </p>
            <p className="hidden text-sm print:block">Period: {report.from} to {report.to}{report.branchId ? ` · ${report.branches.find((b) => b.id === report.branchId)?.name}` : " · all branches"}</p>
          </div>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button type="button" variant="outline" size="sm" onClick={exportCsv} data-testid="export-income">
            <Download className="size-3.5" /> CSV
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="size-3.5" /> Print
          </Button>
        </div>
      </header>

      <Card className="print:hidden">
        <CardContent className="grid gap-3 p-4 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="inc-from" className="text-xs">From</Label>
            <Input id="inc-from" type="date" className="h-9" value={report.from} onChange={(e) => e.target.value && go({ from: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="inc-to" className="text-xs">To</Label>
            <Input id="inc-to" type="date" className="h-9" value={report.to} onChange={(e) => e.target.value && go({ to: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="inc-branch" className="text-xs">Branch</Label>
            <select id="inc-branch" className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm" value={report.branchId} onChange={(e) => go({ branch: e.target.value })}>
              <option value="">All branches</option>
              {report.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Income for the period</CardTitle>
          <CardDescription>Expected = what the dealership is owed. Received = what has actually come in.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="income-totals">
            <TableHeader>
              <TableRow>
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Expected</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right">Still to receive</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((line) => (
                <TableRow key={line.key} data-testid={`income-line-${line.key}`}>
                  <TableCell>
                    <div className="font-medium">{line.label}</div>
                    <div className="text-xs text-muted-foreground">{line.note}</div>
                  </TableCell>
                  <TableCell className="text-right" data-testid="expected">{line.value ? formatLKR(line.value.expected) : "-"}</TableCell>
                  <TableCell className="text-right" data-testid="received">{line.value ? formatLKR(line.value.received) : "-"}</TableCell>
                  <TableCell className="text-right">{line.value ? formatLKR(Math.max(0, line.value.expected - line.value.received)) : "-"}</TableCell>
                </TableRow>
              ))}
              <TableRow className="bg-muted/30 font-semibold" data-testid="income-line-total">
                <TableCell>Total income</TableCell>
                <TableCell className="text-right" data-testid="expected">{formatLKR(report.totals.total.expected)}</TableCell>
                <TableCell className="text-right" data-testid="received">{formatLKR(report.totals.total.received)}</TableCell>
                <TableCell className="text-right">{formatLKR(Math.max(0, report.totals.total.expected - report.totals.total.received))}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sales turnover by month</CardTitle>
          <CardDescription>Bikes sold and turnover per month (RMV and insurance collected for others are not counted). Bikes carry no margin: the income is the commissions above.</CardDescription>
        </CardHeader>
        <CardContent>
          {report.turnover.length === 0 ? (
            <p className="rounded-md border border-dashed py-8 text-center text-sm text-muted-foreground">No sales in this period.</p>
          ) : (
            <Table data-testid="income-turnover">
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="text-right">Bikes sold</TableHead>
                  <TableHead className="text-right">Turnover</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.turnover.map((row) => (
                  <TableRow key={row.month}>
                    <TableCell className="font-medium">{row.monthLabel}</TableCell>
                    <TableCell className="text-right">{row.sales}</TableCell>
                    <TableCell className="text-right">{row.bikes}</TableCell>
                    <TableCell className="text-right">{formatLKR(row.turnover)}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-muted/30 font-semibold">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right">{report.turnover.reduce((s, r) => s + r.sales, 0)}</TableCell>
                  <TableCell className="text-right">{report.turnover.reduce((s, r) => s + r.bikes, 0)}</TableCell>
                  <TableCell className="text-right">{formatLKR(report.turnover.reduce((s, r) => s + r.turnover, 0))}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>By month</CardTitle>
          <CardDescription>Each cell: expected, with what was received underneath.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="income-months">
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Supplier</TableHead>
                <TableHead className="text-right">Parts commission</TableHead>
                <TableHead className="text-right">Finance</TableHead>
                <TableHead className="text-right">Insurance</TableHead>
                <TableHead className="text-right">Spare parts</TableHead>
                <TableHead className="text-right">Accessories</TableHead>
                <TableHead className="text-right">Service labour</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.months.length === 0 && (
                <TableRow><TableCell colSpan={9} className="py-6 text-center text-muted-foreground">No income in this period.</TableCell></TableRow>
              )}
              {report.months.map((m) => (
                <TableRow key={m.month} data-testid="income-month-row">
                  <TableCell className="font-medium">{m.monthLabel}</TableCell>
                  <TableCell><Pair value={m.supplier} /></TableCell>
                  <TableCell><Pair value={m.partsCommission} /></TableCell>
                  <TableCell><Pair value={m.finance} /></TableCell>
                  <TableCell><Pair value={m.insurance} /></TableCell>
                  <TableCell className="text-right">{formatLKR(m.sparePartsProfit.expected)}</TableCell>
                  <TableCell className="text-right">{formatLKR(m.accessoriesProfit.expected)}</TableCell>
                  <TableCell className="text-right">{formatLKR(m.serviceLabour.expected)}</TableCell>
                  <TableCell className="font-semibold"><Pair value={m.total} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Finance and insurance commission by sale</CardTitle>
          <CardDescription>{report.sales.length} sale(s) with commission in this period. Cancelled sales are not included.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="income-sales">
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead className="text-right">Finance</TableHead>
                <TableHead className="text-right">Insurance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.sales.length === 0 && (
                <TableRow><TableCell colSpan={6} className="py-6 text-center text-muted-foreground">No sales with finance or insurance commission in this period.</TableCell></TableRow>
              )}
              {report.sales.map((s) => (
                <TableRow key={s.saleId}>
                  <TableCell className="font-medium">{s.invoiceNumber}</TableCell>
                  <TableCell>{day(s.saleDate)}</TableCell>
                  <TableCell>{s.customerName}</TableCell>
                  <TableCell>{s.branchName}</TableCell>
                  <TableCell><Pair value={s.finance} /></TableCell>
                  <TableCell><Pair value={s.insurance} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
