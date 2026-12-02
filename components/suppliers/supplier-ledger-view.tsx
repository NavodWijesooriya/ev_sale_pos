"use client"

import * as React from "react"
import { toast } from "sonner"
import { Download, Printer } from "lucide-react"
import { getSupplierLedger, type LedgerEntry, type LedgerScope, type SupplierLedger } from "@/app/actions/supplier-ledger"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { formatMoney, nativeSelectClass } from "./shared"

const dmy = (key: string) => key.split("-").reverse().join("/")

const TYPE_BADGE: Record<LedgerEntry["type"], { label: string; className: string }> = {
  DUE: { label: "Due", className: "bg-slate-500/15 text-slate-700 dark:text-slate-300" },
  PAYMENT: { label: "Payment", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  REVERSAL: { label: "Reversal", className: "bg-red-500/15 text-red-700 dark:text-red-400" },
}

/**
 * Supplier ledger from the bike payables: bike due on sale (debit), payments (credit), voids and bounced cheques
 * (reversals), running balance. With `suppliers` it lets the viewer pick the supplier (Supplier Reports).
 */
export function SupplierLedgerView({ initial, suppliers }: { initial: SupplierLedger; suppliers?: Array<{ id: string; name: string }> }) {
  const [ledger, setLedger] = React.useState(initial)
  const [supplierId, setSupplierId] = React.useState(initial.supplier.id)
  const [from, setFrom] = React.useState(initial.from ?? "")
  const [to, setTo] = React.useState(initial.to ?? "")
  const [scope, setScope] = React.useState<LedgerScope>(initial.scope ?? "ALL")
  const [loading, setLoading] = React.useState(false)
  const first = React.useRef(true)

  React.useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    let cancelled = false
    setLoading(true)
    getSupplierLedger({ supplierId, from: from || undefined, to: to || undefined, scope })
      .then((next) => !cancelled && setLedger(next))
      .catch((error) => toast.error(error instanceof Error ? error.message : "Could not load the ledger."))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [supplierId, from, to, scope])

  function exportCsv() {
    downloadCsv(`supplier_ledger_${ledger.supplier.name.replace(/\W+/g, "_")}.csv`, [
      ["Supplier", ledger.supplier.name, "From", ledger.from ?? "", "To", ledger.to ?? ""],
      ["Date", "Type", "Description", "Reference", "Debit (Rs.)", "Credit (Rs.)", "Balance (Rs.)"],
      ["", "", "Opening balance", "", "", "", ledger.openingBalance],
      ...ledger.entries.map((e) => [e.date, TYPE_BADGE[e.type].label, e.description, e.reference ?? "", e.debit || "", e.credit || "", e.balance]),
      ["", "", "Closing balance", "", ledger.totals.debit, ledger.totals.credit, ledger.closingBalance],
      [],
      ["Not due (bikes in stock)", ledger.notDue.bikes, "Value", ledger.notDue.value, "Advances paid", ledger.notDue.advancesPaid],
    ])
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        {suppliers && (
          <div className="space-y-1">
            <Label htmlFor="led-supplier" className="text-xs">Supplier</Label>
            <select id="led-supplier" className={`${nativeSelectClass} w-64`} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="led-scope" className="text-xs">Show</Label>
          <select id="led-scope" className={`${nativeSelectClass} w-44`} value={scope} onChange={(e) => setScope(e.target.value as LedgerScope)}>
            <option value="ALL">All</option>
            <option value="BIKES">Bikes</option>
            <option value="SPARE_PART">Spare parts</option>
            <option value="ACCESSORY">Accessories</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="led-from" className="text-xs">From</Label>
          <Input id="led-from" type="date" className="w-44" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="led-to" className="text-xs">To</Label>
          <Input id="led-to" type="date" className="w-44" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={exportCsv} data-testid="export-ledger"><Download className="size-3.5" /> CSV</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => window.print()}><Printer className="size-3.5" /> Print</Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardContent className="space-y-1 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Owed to {ledger.supplier.name}</p>
          <p className="text-2xl font-semibold" data-testid="ledger-closing">{formatMoney(ledger.closingBalance)}</p>
          <p className="text-xs text-muted-foreground">Sold bikes not yet paid for{ledger.to ? ` (up to ${dmy(ledger.to)})` : ""}</p>
        </CardContent></Card>
        <Card><CardContent className="space-y-1 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Due (debit)</p>
          <p className="text-2xl font-semibold">{formatMoney(ledger.totals.debit)}</p>
          <p className="text-xs text-muted-foreground">Bikes sold plus reversals, in this period</p>
        </CardContent></Card>
        <Card><CardContent className="space-y-1 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Paid (credit)</p>
          <p className="text-2xl font-semibold">{formatMoney(ledger.totals.credit)}</p>
          <p className="text-xs text-muted-foreground">Payments made, in this period</p>
        </CardContent></Card>
        <Card><CardContent className="space-y-1 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Not due (in stock)</p>
          <p className="text-2xl font-semibold" data-testid="ledger-notdue">{formatMoney(ledger.notDue.value)}</p>
          <p className="text-xs text-muted-foreground">{ledger.notDue.bikes} bike(s) not sold yet{ledger.notDue.advancesPaid > 0 ? ` · ${formatMoney(ledger.notDue.advancesPaid)} advance paid` : ""}. Not part of the balance.</p>
        </CardContent></Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ledger: {ledger.supplier.name}</CardTitle>
          <CardDescription>
            Debit = a bike became due when it was sold. Credit = a payment. A voided payment or bounced cheque keeps its payment line and adds a reversal, so the balance goes back up.
            {(ledger.from || ledger.to) && ` Period: ${ledger.from ? dmy(ledger.from) : "start"} to ${ledger.to ? dmy(ledger.to) : "today"}.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}>
            <Table data-testid="ledger-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="bg-muted/30">
                  <TableCell colSpan={6} className="font-medium">Opening balance</TableCell>
                  <TableCell className="text-right font-medium">{formatMoney(ledger.openingBalance)}</TableCell>
                </TableRow>
                {ledger.entries.length === 0 && (
                  <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">No entries in this period.</TableCell></TableRow>
                )}
                {ledger.entries.map((e) => (
                  <TableRow key={e.key} data-testid="ledger-row" data-type={e.type}>
                    <TableCell className="whitespace-nowrap">{dmy(e.date)}</TableCell>
                    <TableCell><Badge className={TYPE_BADGE[e.type].className}>{TYPE_BADGE[e.type].label}</Badge></TableCell>
                    <TableCell className="max-w-md whitespace-normal">{e.description}</TableCell>
                    <TableCell className="text-muted-foreground">{e.reference ?? "-"}</TableCell>
                    <TableCell className="text-right">{e.debit ? formatMoney(e.debit) : ""}</TableCell>
                    <TableCell className="text-right">{e.credit ? formatMoney(e.credit) : ""}</TableCell>
                    <TableCell className="text-right font-medium">{formatMoney(e.balance)}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-muted/30 font-semibold">
                  <TableCell colSpan={4}>Closing balance</TableCell>
                  <TableCell className="text-right">{formatMoney(ledger.totals.debit)}</TableCell>
                  <TableCell className="text-right">{formatMoney(ledger.totals.credit)}</TableCell>
                  <TableCell className="text-right">{formatMoney(ledger.closingBalance)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
