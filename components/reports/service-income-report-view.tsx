"use client"

import type { ServiceIncomeReport } from "@/app/actions/parts-reports"
import { ReportFilterBar, ReportHeader, dayOf } from "@/components/reports/parts-report-parts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"

const money = (v: number | null) => (v == null ? "-" : formatLKR(v))

export function ServiceIncomeReportView({ report }: { report: ServiceIncomeReport }) {
  const owner = report.isOwner
  const t = report.totals
  function exportCsv() {
    downloadCsv(`service_income_${report.from}_to_${report.to}.csv`, [
      ["Date", "Type", "Branch", "Customer", "Chassis", "Labour", "Parts income", ...(owner ? ["Parts cost"] : []), "Total"],
      ...report.jobs.map((j) => [dayOf(j.date), j.serviceType, j.branchName, j.customerName, j.chassisNumber, j.labour, j.partsIncome, ...(owner ? [j.partsCost] : []), j.total]),
      ["Total", "", "", "", `${t.jobs} job(s)`, t.labour, t.partsIncome, ...(owner ? [t.partsCost] : []), t.total],
    ])
  }
  const cards: Array<[string, string]> = [
    ["Jobs", String(t.jobs)],
    ["Labour income", formatLKR(t.labour)],
    ["Parts income", formatLKR(t.partsIncome)],
    ...(owner ? ([["Parts cost", money(t.partsCost)], ["Parts profit", money(t.partsProfit)]] as Array<[string, string]>) : []),
    ["Total", formatLKR(t.total)],
  ]
  return (
    <div className="space-y-6">
      <ReportHeader title="Service income" description="Completed service jobs: labour charged and parts billed. Voided jobs are left out." period={`Period: ${report.from} to ${report.to}`} onCsv={exportCsv} />
      <ReportFilterBar
        basePath="/dashboard/reports/service-income"
        fields={[
          { key: "from", label: "From", type: "date", value: report.from },
          { key: "to", label: "To", type: "date", value: report.to },
          { key: "branch", label: "Branch", type: "select", value: report.branchId, options: [{ value: "", label: "All branches" }, ...report.branches.map((b) => ({ value: b.id, label: b.name }))] },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6" data-testid="service-income-totals">
        {cards.map(([label, value]) => (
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
          <CardTitle>Service jobs</CardTitle>
          <CardDescription>{report.jobs.length} completed job(s) in this period.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Chassis</TableHead>
                <TableHead className="text-right">Labour</TableHead>
                <TableHead className="text-right">Parts income</TableHead>
                {owner && <TableHead className="text-right">Parts cost</TableHead>}
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.jobs.length === 0 && (
                <TableRow>
                  <TableCell colSpan={owner ? 9 : 8} className="py-6 text-center text-muted-foreground">
                    No completed service jobs in this period.
                  </TableCell>
                </TableRow>
              )}
              {report.jobs.map((j) => (
                <TableRow key={j.id}>
                  <TableCell>{dayOf(j.date)}</TableCell>
                  <TableCell>{j.serviceType}</TableCell>
                  <TableCell>{j.branchName}</TableCell>
                  <TableCell>{j.customerName}</TableCell>
                  <TableCell className="font-mono text-xs">{j.chassisNumber}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatLKR(j.labour)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatLKR(j.partsIncome)}</TableCell>
                  {owner && <TableCell className="text-right tabular-nums">{money(j.partsCost)}</TableCell>}
                  <TableCell className="text-right font-medium tabular-nums">{formatLKR(j.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
