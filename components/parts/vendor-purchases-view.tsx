"use client"

import * as React from "react"
import { Download, LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { getVendorPurchases, type VendorPurchasesReport } from "@/app/actions/parts-vendors"
import { formatDate, formatMoney, nativeSelectClass } from "@/components/suppliers/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"

export function VendorPurchasesView({ initial }: { initial: VendorPurchasesReport }) {
  const [data, setData] = React.useState(initial)
  const [from, setFrom] = React.useState("")
  const [to, setTo] = React.useState("")
  const [vendorId, setVendorId] = React.useState("")
  const [type, setType] = React.useState<"" | "SPARE_PART" | "ACCESSORY">("")
  const [loading, setLoading] = React.useState(false)
  const first = React.useRef(true)

  React.useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    let cancelled = false
    setLoading(true)
    getVendorPurchases({ from: from || undefined, to: to || undefined, vendorId: vendorId || undefined, type: type || undefined })
      .then((next) => !cancelled && setData(next))
      .catch((error) => toast.error(error instanceof Error ? error.message : "Could not load the report."))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [from, to, vendorId, type])

  function exportCsv() {
    downloadCsv("vendor_purchases.csv", [
      ["Date", "GRN", "Section", "Vendor", "Branch", "Invoice", "Paid by", "Reference", "Total", "Status", "Items"],
      ...data.rows.map((r) => [r.date, r.grnNumber, r.type === "SPARE_PART" ? "Spare parts" : "Accessories", r.vendorName, r.branchName, r.invoiceNo ?? "", r.paidMethod ?? "", r.paidReference ?? "", r.total, r.status, r.items]),
    ])
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Vendor purchases</h1>
          <p className="text-sm text-muted-foreground">What was bought from outside vendors, by period. Voided GRNs are listed but not counted.</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={exportCsv} data-testid="export-vendor-purchases"><Download className="size-3.5" /> CSV</Button>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="space-y-1"><Label htmlFor="vp-from" className="text-xs">From</Label><Input id="vp-from" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="vp-to" className="text-xs">To</Label><Input id="vp-to" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="space-y-1">
            <Label htmlFor="vp-vendor" className="text-xs">Vendor</Label>
            <select id="vp-vendor" className={`${nativeSelectClass} w-52`} value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
              <option value="">All vendors</option>
              {data.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="vp-type" className="text-xs">Section</Label>
            <select id="vp-type" className={`${nativeSelectClass} w-44`} value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              <option value="">Both</option><option value="SPARE_PART">Spare parts</option><option value="ACCESSORY">Accessories</option>
            </select>
          </div>
          {loading && <LoaderCircle className="mb-2 size-4 animate-spin text-muted-foreground" />}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardContent className="space-y-1 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Total bought</p>
          <p className="text-2xl font-semibold" data-testid="vendor-grand-total">{formatMoney(data.grandTotal)}</p>
        </CardContent></Card>
        <Card className="md:col-span-2">
          <CardHeader className="pb-2"><CardTitle className="text-sm">By vendor</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {data.byVendor.length === 0 && <p className="text-muted-foreground">No purchases.</p>}
            {data.byVendor.map((v) => <div key={v.vendorName} className="flex justify-between"><span>{v.vendorName} ({v.count})</span><span className="font-medium">{formatMoney(v.total)}</span></div>)}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Date</TableHead><TableHead>GRN</TableHead><TableHead>Vendor</TableHead><TableHead>Items</TableHead><TableHead>Paid by</TableHead><TableHead className="text-right">Total</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No purchases from outside vendors in this period.</TableCell></TableRow>}
              {data.rows.map((r) => (
                <TableRow key={r.id} data-testid="vendor-purchase-row" className={r.status === "VOIDED" ? "opacity-60" : ""}>
                  <TableCell>{formatDate(r.date)}</TableCell>
                  <TableCell className="font-mono text-xs">{r.grnNumber} {r.status === "VOIDED" && <Badge variant="destructive">Voided</Badge>}</TableCell>
                  <TableCell>{r.vendorName}</TableCell>
                  <TableCell className="max-w-72 truncate text-xs" title={r.items}>{r.items}</TableCell>
                  <TableCell>{r.paidMethod ?? "-"}{r.paidReference ? ` (${r.paidReference})` : ""}</TableCell>
                  <TableCell className="text-right">{formatMoney(r.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
