"use client"

import type { PartsUsedReport } from "@/app/actions/sales-reports"
import { ReportFilterBar, ReportHeader, ReportTableCard, StatCards, standardFields } from "@/components/reports/report-kit"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"

export function PartsUsedView({ report }: { report: PartsUsedReport }) {
  const owner = report.isOwner
  function exportCsv() {
    downloadCsv(`parts-used_${report.from}_to_${report.to}`, [
      ["SKU", "Item", "Quantity used", "Jobs", "Billed (Rs.)", ...(owner ? ["Cost (Rs.)"] : [])],
      ...report.rows.map((r) => [r.sku, r.name, r.quantity, r.jobs, r.billed, ...(owner ? [r.cost] : [])]),
      ["Total", "", report.totals.quantity, "", report.totals.billed, ...(owner ? [report.totals.cost] : [])],
    ])
  }
  return (
    <>
      <ReportHeader title="Parts used" description="Spare parts used on completed service jobs. Voided jobs are left out." period={`Period: ${report.from} to ${report.to}`} onCsv={exportCsv} />
      <ReportFilterBar basePath="/dashboard/reports/parts-used" fields={standardFields({ from: report.from, to: report.to, branchId: report.branchId, branches: report.branches })} />
      <StatCards
        testId="parts-used-totals"
        items={[
          { label: "Items used", value: String(report.rows.length) },
          { label: "Units used", value: String(report.totals.quantity) },
          { label: "Billed to customers", value: formatLKR(report.totals.billed) },
          ...(owner ? [{ label: "Cost of parts", value: formatLKR(report.totals.cost ?? 0) }] : []),
        ]}
      />
      <ReportTableCard
        title="Parts used by item"
        rows={report.rows}
        rowKey={(r) => r.sparePartId}
        empty="No parts were used on service jobs in this period."
        columns={[
          { header: "SKU", cell: (r) => r.sku },
          { header: "Item", cell: (r) => <span className="font-medium">{r.name}</span> },
          { header: "Quantity", align: "right", cell: (r) => r.quantity },
          { header: "Jobs", align: "right", cell: (r) => r.jobs },
          { header: "Billed", align: "right", cell: (r) => formatLKR(r.billed) },
          ...(owner ? [{ header: "Cost", align: "right" as const, cell: (r: PartsUsedReport["rows"][number]) => formatLKR(r.cost ?? 0) }] : []),
        ]}
        footer={["Total", "", report.totals.quantity, "", formatLKR(report.totals.billed), ...(owner ? [formatLKR(report.totals.cost ?? 0)] : [])]}
      />
    </>
  )
}
