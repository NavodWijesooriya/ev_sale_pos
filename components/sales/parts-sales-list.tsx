"use client"

import Link from "next/link"
import { Plus } from "lucide-react"
import type { PartsSaleListRow } from "@/app/actions/parts-reports"
import { ReportFilterBar, ReportHeader } from "@/components/reports/parts-report-parts"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatLKR } from "@/lib/currency"

const fmt = (iso: string) => new Date(iso).toLocaleString("en-LK", { dateStyle: "medium", timeStyle: "short" })

/** Parts & accessories only sales (no bike): list, reprint (open the receipt) and cancel from the receipt. */
export function PartsSalesList({ data }: { data: { from: string; to: string; rows: PartsSaleListRow[]; total: number } }) {
  function exportCsv() {
    downloadCsv(`parts_sales_list_${data.from}_to_${data.to}.csv`, [
      ["Invoice", "Date", "Customer", "Branch", "Sold by", "Payment", "Items", "Total", "Status"],
      ...data.rows.map((r) => [r.invoiceNumber, fmt(r.saleDate), r.customerName, r.branchName, r.soldByName, r.paymentMethod, r.itemsSummary, r.totalAmount, r.status]),
    ])
  }
  return (
    <div className="space-y-6">
      <ReportHeader title="Parts & accessories sales" description="Counter sales without a bike. Open a receipt to reprint it or to cancel the sale." period={`Period: ${data.from} to ${data.to}`} onCsv={exportCsv} />
      <div className="flex justify-end print:hidden">
        <Button nativeButton={false} render={<Link href="/dashboard/sales/new" />} size="sm" className="gap-1.5">
          <Plus className="size-4" /> New parts sale
        </Button>
      </div>
      <ReportFilterBar
        basePath="/dashboard/sales/parts"
        fields={[
          { key: "from", label: "From", type: "date", value: data.from },
          { key: "to", label: "To", type: "date", value: data.to },
        ]}
      />
      <Card>
        <CardHeader>
          <CardTitle>Sales</CardTitle>
          <CardDescription>
            {data.rows.length} sale(s), {formatLKR(data.total)} (cancelled sales not counted).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table data-testid="parts-sales-list">
            <TableHeader>
              <TableRow>
                <TableHead>Receipt</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-6 text-center text-muted-foreground">
                    No parts or accessories sales in this period.
                  </TableCell>
                </TableRow>
              )}
              {data.rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/dashboard/sales/parts/${r.id}/invoice`} className="text-primary underline-offset-2 hover:underline">
                      {r.invoiceNumber}
                    </Link>
                  </TableCell>
                  <TableCell>{fmt(r.saleDate)}</TableCell>
                  <TableCell>{r.customerName}</TableCell>
                  <TableCell>{r.branchName}</TableCell>
                  <TableCell className="max-w-[18rem] truncate" title={r.itemsSummary}>
                    {r.itemsSummary}
                  </TableCell>
                  <TableCell>{r.paymentMethod}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatLKR(r.totalAmount)}</TableCell>
                  <TableCell>{r.status === "CANCELLED" ? <Badge variant="destructive">Cancelled</Badge> : <Badge variant="secondary">Completed</Badge>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
