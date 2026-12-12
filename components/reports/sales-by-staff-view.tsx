"use client"

import * as React from "react"
import Link from "next/link"
import { toast } from "sonner"
import { getStaffSales, type SalesByStaffReport, type StaffSaleLine, type StaffSalesRow } from "@/app/actions/sales-reports"
import { ReportFilterBar, ReportHeader, ReportTableCard, StatCards, dayOf, standardFields } from "@/components/reports/report-kit"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"

export function SalesByStaffView({ report }: { report: SalesByStaffReport }) {
  const owner = report.isOwner
  const [open, setOpen] = React.useState<StaffSalesRow | null>(null)
  const [lines, setLines] = React.useState<StaffSaleLine[] | "loading">([])

  async function openStaff(row: StaffSalesRow) {
    if (open?.userId === row.userId) return setOpen(null)
    setOpen(row)
    setLines("loading")
    try {
      setLines(await getStaffSales(row.userId, { from: report.from, to: report.to, branchId: report.branchId }))
    } catch (error) {
      setLines([])
      toast.error(error instanceof Error ? error.message : "Could not load the sales.")
    }
  }

  function exportCsv() {
    downloadCsv(`sales-by-staff_${report.from}_to_${report.to}`, [
      ["Salesperson", "Sales", "Bikes", "Cash bikes", "Finance bikes", "Cash revenue (Rs.)", "Finance revenue (Rs.)", "Revenue (Rs.)", ...(owner ? ["Commission earned (Rs.)"] : [])],
      ...report.rows.map((r) => [r.name, r.sales, r.units, r.cash.units, r.finance.units, r.cash.revenue, r.finance.revenue, r.revenue, ...(owner ? [r.commission] : [])]),
      ["Total", report.totals.sales, report.totals.units, report.split.cash.units, report.split.finance.units, report.split.cash.revenue, report.split.finance.revenue, report.totals.revenue, ...(owner ? [report.totals.commission] : [])],
    ])
  }

  return (
    <>
      <ReportHeader
        title="Sales by staff member"
        description="Bikes and revenue for each salesperson, and how their sales were paid for. Select a row to see the sales behind it."
        period={`Period: ${report.from} to ${report.to}`}
        onCsv={exportCsv}
      />
      <ReportFilterBar basePath="/dashboard/reports/sales-by-staff" fields={standardFields({ from: report.from, to: report.to, branchId: report.branchId, branches: report.branches })} />
      <StatCards
        testId="sales-by-staff-totals"
        items={[
          { label: "Sales", value: String(report.totals.sales) },
          { label: "Bikes sold", value: String(report.totals.units), hint: `${report.split.cash.units} cash · ${report.split.finance.units} finance` },
          { label: "Revenue", value: formatLKR(report.totals.revenue) },
          ...(owner ? [{ label: "Staff commission earned", value: formatLKR(report.totals.commission ?? 0) }] : []),
        ]}
      />
      <ReportTableCard
        title="Salespeople"
        description={`${report.rows.length} salesperson(s) with sales in this period.`}
        rows={report.rows}
        rowKey={(r) => r.userId}
        onRowClick={openStaff}
        empty="No sales in this period."
        columns={[
          { header: "Salesperson", cell: (r) => <span className="font-medium">{r.name}</span> },
          { header: "Sales", align: "right", cell: (r) => r.sales },
          { header: "Bikes", align: "right", cell: (r) => r.units },
          { header: "Cash bikes", align: "right", cell: (r) => r.cash.units },
          { header: "Finance bikes", align: "right", cell: (r) => r.finance.units },
          { header: "Revenue", align: "right", cell: (r) => formatLKR(r.revenue) },
          ...(owner ? [{ header: "Commission earned", align: "right" as const, cell: (r: StaffSalesRow) => formatLKR(r.commission ?? 0) }] : []),
        ]}
        footer={["Total", report.totals.sales, report.totals.units, report.split.cash.units, report.split.finance.units, formatLKR(report.totals.revenue), ...(owner ? [formatLKR(report.totals.commission ?? 0)] : [])]}
      />
      {open && (
        <ReportTableCard
          title={`${open.name}: sales`}
          description={lines === "loading" ? "Loading…" : `${lines.length} sale(s). Open one for its invoice and details.`}
          rows={lines === "loading" ? [] : lines}
          rowKey={(l) => l.saleId}
          empty={lines === "loading" ? "Loading…" : "No sales."}
          columns={[
            { header: "Date", cell: (l) => dayOf(l.saleDate) },
            { header: "Invoice", cell: (l) => <Link href={`/dashboard/sales/${l.saleId}`} className="font-medium text-primary hover:underline">{l.invoiceNumber}</Link> },
            { header: "Customer", cell: (l) => l.customerName },
            { header: "Bike", cell: (l) => l.vehicle },
            { header: "Payment", cell: (l) => l.paymentType },
            { header: "Revenue", align: "right", cell: (l) => formatLKR(l.revenue) },
          ]}
        />
      )}
    </>
  )
}
