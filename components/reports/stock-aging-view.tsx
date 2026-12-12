"use client"

import * as React from "react"
import Link from "next/link"
import type { AgingGroupRow, StockAgingReport } from "@/app/actions/sales-reports"
import { ReportFilterBar, ReportHeader, ReportTableCard, StatCards, dayOf, standardFields } from "@/components/reports/report-kit"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"
import { AGING_BUCKETS, type AgingBucketKey } from "@/lib/stock-aging"

type View = "model" | "branch"

export function StockAgingView({ report }: { report: StockAgingReport }) {
  const [view, setView] = React.useState<View>("model")
  /** Drill-down: the bikes in one row (and optionally one age bucket). */
  const [drill, setDrill] = React.useState<{ key: string; bucket: AgingBucketKey | null } | null>(null)
  const cost = report.showCost
  const groups = view === "model" ? report.byModel : report.byBranch

  const drillBikes = React.useMemo(() => {
    if (!drill) return []
    return report.bikes.filter((b) => (view === "model" ? b.modelId : b.branchId) === drill.key && (!drill.bucket || b.bucket === drill.bucket))
  }, [drill, report.bikes, view])
  const drillName = drill ? groups.find((g) => g.key === drill.key)?.name ?? "" : ""

  function exportCsv() {
    downloadCsv("stock-aging", [
      [view === "model" ? "Model" : "Branch", ...AGING_BUCKETS.map((b) => b.label), "Total", ...(cost ? ["Capital (Rs.)"] : [])],
      ...groups.map((g) => [g.name, ...AGING_BUCKETS.map((b) => g.counts[b.key]), g.total, ...(cost ? [g.capital] : [])]),
      [],
      ["Chassis", "Model", "Colour", "Branch", "In stock since", "Days", "Bucket", ...(cost ? ["Purchase price (Rs.)"] : [])],
      ...report.bikes.map((b) => [b.chassisNumber, b.modelName, b.colour, b.branchName, dayOf(b.inStockSince), b.days, b.bucket, ...(cost ? [b.purchasePrice] : [])]),
    ])
  }

  const countCell = (g: AgingGroupRow, key: AgingBucketKey) =>
    g.counts[key] > 0 ? (
      <button type="button" className="font-medium text-primary hover:underline" onClick={(e) => { e.stopPropagation(); setDrill({ key: g.key, bucket: key }) }}>
        {g.counts[key]}
      </button>
    ) : (
      <span className="text-muted-foreground">0</span>
    )

  return (
    <>
      <ReportHeader
        title="Stock aging"
        description="How long each bike has been in stock, counted from the GRN received date. Select a number to see those bikes."
        period={`Branch: ${report.branches.find((b) => b.id === report.branchId)?.name ?? "all branches"}`}
        onCsv={exportCsv}
      />
      <ReportFilterBar basePath="/dashboard/reports/stock-aging" fields={standardFields({ branchId: report.branchId, branches: report.branches })} />
      <StatCards
        testId="stock-aging-totals"
        items={[
          { label: "Bikes in stock", value: String(report.totals.bikes), hint: `Average ${report.totals.averageDays} days` },
          ...AGING_BUCKETS.map((b) => ({ label: b.label, value: String(report.totals.counts[b.key]) })),
          ...(cost ? [{ label: "Capital tied up", value: formatLKR(report.totals.capital ?? 0) }] : []),
        ]}
      />
      <div className="flex gap-2 print:hidden" role="group" aria-label="Group by">
        {(["model", "branch"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => { setView(v); setDrill(null) }}
            className={`rounded-md border px-3 py-1.5 text-sm font-medium ${view === v ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
          >
            By {v}
          </button>
        ))}
      </div>
      <ReportTableCard
        title={view === "model" ? "Aging by model" : "Aging by branch"}
        description={`${report.totals.bikes} bike(s) in stock.`}
        rows={groups}
        rowKey={(g) => g.key}
        onRowClick={(g) => setDrill({ key: g.key, bucket: null })}
        empty="No bikes in stock."
        columns={[
          { header: view === "model" ? "Model" : "Branch", cell: (g) => <span className="font-medium">{g.name}</span> },
          ...AGING_BUCKETS.map((b) => ({ header: b.label, align: "right" as const, cell: (g: AgingGroupRow) => countCell(g, b.key) })),
          { header: "Total", align: "right", cell: (g) => g.total },
          ...(cost ? [{ header: "Capital", align: "right" as const, cell: (g: AgingGroupRow) => formatLKR(g.capital ?? 0) }] : []),
        ]}
        footer={["Total", ...AGING_BUCKETS.map((b) => report.totals.counts[b.key]), report.totals.bikes, ...(cost ? [formatLKR(report.totals.capital ?? 0)] : [])]}
      />
      {drill && (
        <ReportTableCard
          title={`${drillName}${drill.bucket ? `: ${AGING_BUCKETS.find((b) => b.key === drill.bucket)?.label}` : ""}`}
          description={`${drillBikes.length} bike(s), oldest first. Open one for its full history.`}
          rows={drillBikes}
          rowKey={(b) => b.id}
          columns={[
            { header: "Chassis", cell: (b) => <Link href={`/dashboard/bikes/${b.id}`} className="font-medium text-primary hover:underline">{b.chassisNumber}</Link> },
            { header: "Model", cell: (b) => b.modelName },
            { header: "Colour", cell: (b) => b.colour },
            { header: "Branch", cell: (b) => b.branchName },
            { header: "In stock since", cell: (b) => dayOf(b.inStockSince) },
            { header: "Days", align: "right", cell: (b) => b.days },
            ...(cost ? [{ header: "Purchase price", align: "right" as const, cell: (b: StockAgingReport["bikes"][number]) => formatLKR(b.purchasePrice ?? 0) }] : []),
          ]}
        />
      )}
    </>
  )
}
