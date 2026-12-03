"use client"

import Link from "next/link"
import type { PartsSalesReport, PartsTotalsView } from "@/app/actions/parts-reports"
import { ReportFilterBar, ReportHeader, dayOf, pct } from "@/components/reports/parts-report-parts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"

const money = (v: number | null) => (v == null ? "-" : formatLKR(v))

function TotalsCard({ title, t, owner }: { title: string; t: PartsTotalsView; owner: boolean }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        <div className="text-2xl font-semibold tabular-nums" data-testid="totals-revenue">
          {formatLKR(t.revenue)}
        </div>
        <div className="text-muted-foreground">{t.quantity} sold</div>
        {owner && (
          <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
            <div>
              <div className="text-muted-foreground">Sale margin (vendor parts)</div>
              <span data-testid="totals-margin">{money(t.profit)}</span> <span className="text-muted-foreground">({pct(t.marginPercent)})</span>
            </div>
            <div>
              <div className="text-muted-foreground">Supplier commission (expected)</div>
              <span data-testid="totals-commission">{money(t.commission)}</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export function PartsSalesReportView({ report }: { report: PartsSalesReport }) {
  const owner = report.isOwner
  function exportCsv() {
    downloadCsv(`parts_sales_${report.from}_to_${report.to}.csv`, [
      ["SKU", "Item", "Type", "Category", "Quantity", "Revenue", ...(owner ? ["Cost (vendor parts)", "Sale margin", "Margin %", "Supplier commission (expected)"] : [])],
      ...report.rows.map((r) => [r.sku, r.name, r.type === "SPARE_PART" ? "Spare part" : "Accessory", r.categoryName ?? "", r.quantity, r.revenue, ...(owner ? [r.cost, r.profit, r.marginPercent, r.commission] : [])]),
      [],
      ["Invoice", "Date", "Customer", "Branch", "SKU", "Item", "Qty", "Unit price", "Line total", ...(owner ? ["Cost (vendor parts)", "Sale margin", "Supplier commission (expected)"] : [])],
      ...report.invoices.map((i) => [i.invoiceNumber, dayOf(i.date), i.customerName, i.branchName, i.sku, i.itemName, i.quantity, i.unitPrice, i.lineTotal, ...(owner ? [i.cost, i.profit, i.commission] : [])]),
    ])
  }
  const base = "/dashboard/reports/parts-sales"
  return (
    <div className="space-y-6">
      <ReportHeader
        title="Parts & accessories sales"
        description={owner ? "What was sold and the revenue. Parts from outside vendors earn a sale margin (price minus cost); parts from commission suppliers earn the supplier commission instead. Cancelled sales are left out." : "What was sold and the revenue. Cancelled sales are left out."}
        period={`Period: ${report.from} to ${report.to}`}
        onCsv={exportCsv}
      />
      <ReportFilterBar
        basePath={base}
        fields={[
          { key: "from", label: "From", type: "date", value: report.from },
          { key: "to", label: "To", type: "date", value: report.to },
          { key: "branch", label: "Branch", type: "select", value: report.branchId, options: [{ value: "", label: "All branches" }, ...report.branches.map((b) => ({ value: b.id, label: b.name }))] },
          { key: "type", label: "Type", type: "select", value: report.type, options: [{ value: "", label: "All" }, { value: "SPARE_PART", label: "Spare parts" }, { value: "ACCESSORY", label: "Accessories" }] },
          { key: "category", label: "Category", type: "select", value: report.category, options: [{ value: "", label: "All categories" }, ...report.categories.map((c) => ({ value: c, label: c }))] },
          { key: "item", label: "Item", type: "select", value: report.itemId, options: [{ value: "", label: "All items" }, ...report.items.map((i) => ({ value: i.id, label: `${i.sku} · ${i.name}` }))] },
        ]}
      />
      <div className="grid gap-4 md:grid-cols-3">
        <TotalsCard title="Spare parts" t={report.totals.spareParts} owner={owner} />
        <TotalsCard title="Accessories" t={report.totals.accessories} owner={owner} />
        <TotalsCard title="All" t={report.totals.all} owner={owner} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>By item</CardTitle>
          <CardDescription>{report.rows.length} item(s) sold in this period.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="parts-sales-items">
            <TableHeader>
              <TableRow>
                <TableHead>SKU</TableHead>
                <TableHead>Item</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Revenue</TableHead>
                {owner && <TableHead className="text-right">Cost (vendor)</TableHead>}
                {owner && <TableHead className="text-right">Sale margin</TableHead>}
                {owner && <TableHead className="text-right">Margin %</TableHead>}
                {owner && <TableHead className="text-right">Supplier commission (expected)</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={owner ? 10 : 6} className="py-6 text-center text-muted-foreground">
                    Nothing sold in this period.
                  </TableCell>
                </TableRow>
              )}
              {report.rows.map((r) => (
                <TableRow key={r.itemId}>
                  <TableCell className="font-mono text-xs">{r.sku}</TableCell>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell>{r.type === "SPARE_PART" ? "Spare part" : "Accessory"}</TableCell>
                  <TableCell>{r.categoryName ?? "-"}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.quantity}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatLKR(r.revenue)}</TableCell>
                  {owner && <TableCell className="text-right tabular-nums">{money(r.cost)}</TableCell>}
                  {owner && <TableCell className="text-right tabular-nums">{money(r.profit)}</TableCell>}
                  {owner && <TableCell className="text-right tabular-nums">{pct(r.marginPercent)}</TableCell>}
                  {owner && <TableCell className="text-right tabular-nums">{money(r.commission)}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Invoices</CardTitle>
          <CardDescription>Every sold line. Open an invoice to see the whole sale.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="parts-sales-invoices">
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Invoice</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Unit price</TableHead>
                <TableHead className="text-right">Line total</TableHead>
                {owner && <TableHead className="text-right">Sale margin</TableHead>}
                {owner && <TableHead className="text-right">Supplier commission (expected)</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.invoices.map((i) => (
                <TableRow key={i.lineId}>
                  <TableCell>{dayOf(i.date)}</TableCell>
                  <TableCell>
                    <Link href={i.href} className="text-primary underline-offset-2 hover:underline">
                      {i.invoiceNumber}
                    </Link>
                  </TableCell>
                  <TableCell>{i.customerName}</TableCell>
                  <TableCell>{i.branchName}</TableCell>
                  <TableCell>
                    {i.itemName} <span className="text-xs text-muted-foreground">{i.sku}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{i.quantity}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatLKR(i.unitPrice)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatLKR(i.lineTotal)}</TableCell>
                  {owner && <TableCell className="text-right tabular-nums">{money(i.profit)}</TableCell>}
                  {owner && <TableCell className="text-right tabular-nums">{money(i.commission)}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
