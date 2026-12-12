"use client"

import * as React from "react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import type { SalesOverviewReport } from "@/app/actions/sales-reports"
import { ReportFilterBar, ReportHeader, ReportTableCard, StatCards, standardFields } from "@/components/reports/report-kit"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"

const share = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "-")

export function SalesOverviewView({ report }: { report: SalesOverviewReport }) {
  const { totals, split } = report
  // false on the server, true in the browser: the chart is only drawn client-side
  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )
  const historyHref = `/dashboard/sales/history?from=${report.from}&to=${report.to}`

  const payRows = [
    { key: "cash", label: "Cash", ...split.cash },
    { key: "finance", label: "Finance", ...split.finance },
  ]

  function exportCsv() {
    downloadCsv(`sales-overview_${report.from}_to_${report.to}`, [
      ["Payment", "Sales", "Units", "Revenue (Rs.)", "Share of revenue"],
      ...payRows.map((r) => [r.label, r.sales, r.units, r.revenue, share(r.revenue, totals.revenue)]),
      ["Total", totals.sales, totals.units, totals.revenue, totals.revenue > 0 ? "100.0%" : "-"],
      [],
      [report.granularity === "day" ? "Day" : "Month", "Units", "Revenue (Rs.)"],
      ...report.trend.map((t) => [t.key, t.units, t.revenue]),
    ])
  }

  return (
    <>
      <ReportHeader
        title="Sales overview"
        description="Turnover and units for the period, and how much was paid in cash or financed. RMV and insurance collected for others are not counted."
        period={`Period: ${report.from} to ${report.to}`}
        onCsv={exportCsv}
      />
      <ReportFilterBar basePath="/dashboard/reports/sales-overview" fields={standardFields({ from: report.from, to: report.to, branchId: report.branchId, branches: report.branches })} />
      <StatCards
        testId="sales-overview-totals"
        items={[
          { label: "Sales", value: String(totals.sales), hint: "Open in Sales History", href: historyHref },
          { label: "Bikes sold", value: String(totals.units) },
          { label: "Revenue", value: formatLKR(totals.revenue) },
          { label: "Average per bike", value: formatLKR(totals.averagePerUnit) },
        ]}
      />
      <ReportTableCard
        title="Cash vs finance"
        description="How the bikes sold in this period were paid for."
        rows={totals.sales > 0 ? payRows : []}
        rowKey={(r) => r.key}
        columns={[
          { header: "Payment", cell: (r) => r.label },
          { header: "Sales", align: "right", cell: (r) => r.sales },
          { header: "Bikes", align: "right", cell: (r) => r.units },
          { header: "Revenue", align: "right", cell: (r) => formatLKR(r.revenue) },
          { header: "Share of revenue", align: "right", cell: (r) => share(r.revenue, totals.revenue) },
        ]}
        footer={["Total", totals.sales, totals.units, formatLKR(totals.revenue), totals.revenue > 0 ? "100.0%" : "-"]}
      />
      <Card>
        <CardHeader>
          <CardTitle>{report.granularity === "day" ? "Revenue by day" : "Revenue by month"}</CardTitle>
          <CardDescription>{report.trend.length} {report.granularity === "day" ? "day(s)" : "month(s)"} with sales.</CardDescription>
        </CardHeader>
        <CardContent>
          {report.trend.length === 0 ? (
            <p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground" data-testid="report-empty">No sales in this period.</p>
          ) : (
            <div className="h-72 w-full print:h-64">
              {mounted && (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.trend}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                    <Tooltip formatter={(v) => formatLKR(Number(v))} />
                    <Bar dataKey="revenue" name="Revenue" fill="#2563eb" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </>
  )
}
