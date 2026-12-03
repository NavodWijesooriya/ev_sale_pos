"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { LoaderCircle, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { createPartsGrn, markSupplierSellsParts, type GrnFormData, type GrnFormSupplier } from "@/app/actions/parts-grn"
import { formatMoney, nativeSelectClass, todayISO } from "@/components/suppliers/shared"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { MARGIN_RULE_LABELS, PART_KINDS, addDaysKey, priceLine, round2, type PartKind } from "@/lib/parts"

interface Line {
  key: string
  itemId: string
  quantity: string
  listPrice: string
  unitCost: string
  /** Outside vendors: typed per line, pre-filled from the item's current selling price. */
  sellingPrice: string
}

const newLine = (): Line => ({ key: crypto.randomUUID(), itemId: "", quantity: "1", listPrice: "", unitCost: "", sellingPrice: "" })
const num = (v: string) => (v.trim() === "" ? NaN : Number(v))

export function PartsGrnForm({ kind, data }: { kind: PartKind; data: GrnFormData }) {
  const router = useRouter()
  const title = PART_KINDS[kind].title
  // Every supplier is listed. Bike-only ones are offered under "Bike suppliers" and can be switched to Bikes + parts.
  const [suppliers, setSuppliers] = React.useState<GrnFormSupplier[]>(data.suppliers)
  const [switchOffer, setSwitchOffer] = React.useState<GrnFormSupplier | null>(null)
  const [switching, setSwitching] = React.useState(false)
  const hasSuppliers = suppliers.length > 0
  const [sourceType, setSourceType] = React.useState<"SUPPLIER" | "VENDOR">(hasSuppliers ? "SUPPLIER" : "VENDOR")
  const [sourceId, setSourceId] = React.useState("")
  const [branchId, setBranchId] = React.useState(data.defaultBranchId ?? "")
  const [grnDate, setGrnDate] = React.useState(todayISO())
  const [invoiceNo, setInvoiceNo] = React.useState("")
  const [paymentMode, setPaymentMode] = React.useState<"CREDIT" | "PAID_NOW">(hasSuppliers ? "CREDIT" : "PAID_NOW")
  const [paidMethod, setPaidMethod] = React.useState<"Cash" | "BankTransfer" | "CHEQUE">("Cash")
  const [paidReference, setPaidReference] = React.useState("")
  const [updatePrice, setUpdatePrice] = React.useState(true)
  const [note, setNote] = React.useState("")
  const [lines, setLines] = React.useState<Line[]>([newLine()])
  const [busy, setBusy] = React.useState(false)

  const supplier = sourceType === "SUPPLIER" ? suppliers.find((s) => s.id === sourceId && s.kind !== "BIKES") : undefined
  const rule = supplier?.rule ?? null
  const percent = supplier?.percent ?? null
  // Supplier commission (and the old discount rule): the supplier's list price is typed and cost = selling = list price.
  const listMode = rule === "SUPPLIER_COMMISSION" || rule === "DISCOUNT_OFF_LIST"
  const vendorMode = rule === null

  function pickSource(id: string) {
    if (sourceType === "SUPPLIER") {
      const picked = suppliers.find((s) => s.id === id)
      if (picked?.kind === "BIKES") {
        // A bike-only supplier: ask before turning it into a Bikes + parts supplier.
        setSourceId("")
        setSwitchOffer(picked)
        return
      }
    }
    setSourceId(id)
  }

  async function confirmSwitch() {
    if (!switchOffer) return
    setSwitching(true)
    try {
      const result = await markSupplierSellsParts(switchOffer.id)
      if (!result.success) return toast.error(result.message)
      setSuppliers((current) => current.map((s) => (s.id === result.supplier.id ? result.supplier : s)))
      setSourceId(result.supplier.id)
      setPaymentMode("CREDIT")
      toast.success(`${result.supplier.name} now sells parts too (Bikes + parts).`)
      setSwitchOffer(null)
    } finally {
      setSwitching(false)
    }
  }

  function changeSourceType(next: "SUPPLIER" | "VENDOR") {
    setSourceType(next)
    setSourceId("")
    setPaymentMode(next === "SUPPLIER" ? "CREDIT" : "PAID_NOW")
    setUpdatePrice(true)
  }

  const itemOf = (id: string) => data.items.find((i) => i.id === id)

  function preview(line: Line) {
    const item = itemOf(line.itemId)
    if (!item) return null
    try {
      if (listMode) {
        const list = num(line.listPrice)
        if (!(list > 0)) return null
        // percent is only used by the old discount rule (owners see it); the commission rule never needs it.
        if (rule === "DISCOUNT_OFF_LIST" && percent == null) return { listPrice: list, unitCost: NaN, suggestedSelling: list }
        return priceLine({ margin: { rule: rule as "SUPPLIER_COMMISSION" | "DISCOUNT_OFF_LIST", percent: percent ?? 0 }, listPrice: list, currentPrice: item.price })
      }
      const cost = num(line.unitCost)
      if (!(cost >= 0)) return null
      if (rule === "MARKUP_ON_COST" && percent == null) return { listPrice: null, unitCost: cost, suggestedSelling: NaN }
      const selling = num(line.sellingPrice)
      return priceLine({ margin: rule === "MARKUP_ON_COST" && percent != null ? { rule, percent } : null, unitCost: cost, currentPrice: item.price, sellingPrice: Number.isFinite(selling) ? selling : null })
    } catch {
      return null
    }
  }

  const rows = lines.map((l) => ({ line: l, p: preview(l) }))
  const total = round2(rows.reduce((sum, r) => sum + (r.p && Number.isFinite(r.p.unitCost) ? r.p.unitCost * (Number(r.line.quantity) || 0) : 0), 0))
  const costKnown = rule !== "DISCOUNT_OFF_LIST" || percent != null
  const belowCost = rows.filter(({ line, p }) => vendorMode && p && Number.isFinite(p.suggestedSelling) && p.suggestedSelling < Number(line.unitCost) - 0.004).length
  const dueDate = paymentMode === "CREDIT" && supplier ? addDaysKey(grnDate, supplier.creditDays) : null

  function setLine(key: string, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  }

  // Choosing an item pre-fills the vendor selling price from the item's current selling price.
  function pickItem(key: string, itemId: string) {
    const item = itemOf(itemId)
    setLine(key, { itemId, sellingPrice: item ? String(item.price) : "" })
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const result = await createPartsGrn({
        kind,
        sourceType,
        sourceId,
        branchId: branchId || undefined,
        grnDate,
        invoiceNo: invoiceNo || null,
        paymentMode,
        paidMethod: paymentMode === "PAID_NOW" ? paidMethod : undefined,
        paidReference: paymentMode === "PAID_NOW" ? paidReference || null : null,
        updateSellingPrice: updatePrice,
        note: note || null,
        lines: lines.map((l) => ({
          itemId: l.itemId,
          quantity: Number(l.quantity),
          listPrice: listMode ? num(l.listPrice) : l.listPrice.trim() === "" ? null : num(l.listPrice),
          unitCost: listMode ? null : num(l.unitCost),
          sellingPrice: vendorMode && l.sellingPrice.trim() !== "" ? num(l.sellingPrice) : null,
        })),
      })
      if (!result.success) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      router.push(`/dashboard/parts/${kind}/grn`)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}: new GRN</h1>
          <p className="text-sm text-muted-foreground">Saving adds the quantities to the branch stock and updates each item&apos;s average cost.</p>
        </div>
        <Button variant="outline" type="button" onClick={() => router.push(`/dashboard/parts/${kind}/grn`)}>Back to GRNs</Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Source and payment</CardTitle>
          <CardDescription>Bike suppliers are usually bought from on credit; outside vendors are usually paid on the spot.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <Label htmlFor="g-type">Bought from</Label>
            <select id="g-type" className={nativeSelectClass} value={sourceType} onChange={(e) => changeSourceType(e.target.value as "SUPPLIER" | "VENDOR")}>
              <option value="SUPPLIER">Supplier</option>
              <option value="VENDOR">Outside vendor</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="g-source">{sourceType === "SUPPLIER" ? "Supplier" : "Vendor"}</Label>
            <select id="g-source" className={nativeSelectClass} value={sourceId} onChange={(e) => pickSource(e.target.value)} required>
              <option value="">Select</option>
              {sourceType === "SUPPLIER" ? (
                <>
                  <optgroup label="Parts suppliers">
                    {suppliers.filter((s) => s.kind !== "BIKES").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </optgroup>
                  <optgroup label="Bike suppliers">
                    {suppliers.filter((s) => s.kind === "BIKES").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </optgroup>
                </>
              ) : (
                data.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)
              )}
            </select>
            {sourceType === "SUPPLIER" && !hasSuppliers && <p className="text-xs text-amber-600">No suppliers yet. Add one in Supplier Management.</p>}
            {sourceType === "VENDOR" && data.vendors.length === 0 && <p className="text-xs text-amber-600">Add the vendor in Supplier Management, Outside Vendors.</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="g-branch">Branch</Label>
            <select id="g-branch" className={nativeSelectClass} value={branchId} onChange={(e) => setBranchId(e.target.value)} required>
              {data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="g-date">Date</Label>
            <Input id="g-date" type="date" value={grnDate} onChange={(e) => setGrnDate(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="g-inv">{sourceType === "SUPPLIER" ? "Supplier" : "Vendor"} invoice no.</Label>
            <Input id="g-inv" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} maxLength={60} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="g-mode">Payment</Label>
            <select id="g-mode" className={nativeSelectClass} value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as "CREDIT" | "PAID_NOW")}>
              {sourceType === "SUPPLIER" && <option value="CREDIT">On credit</option>}
              <option value="PAID_NOW">Paid now</option>
            </select>
          </div>
          {paymentMode === "PAID_NOW" ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="g-method">Paid by</Label>
                <select id="g-method" className={nativeSelectClass} value={paidMethod} onChange={(e) => setPaidMethod(e.target.value as typeof paidMethod)}>
                  <option value="Cash">Cash</option>
                  <option value="BankTransfer">Bank transfer</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="g-ref">Reference</Label>
                <Input id="g-ref" value={paidReference} onChange={(e) => setPaidReference(e.target.value)} maxLength={80} placeholder={paidMethod === "Cash" ? "Optional" : paidMethod === "CHEQUE" ? "Cheque number" : "Bank reference"} />
              </div>
            </>
          ) : (
            <div className="space-y-2 sm:col-span-2" data-testid="credit-note">
              <Label>Credit terms</Label>
              <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
                {supplier ? `${supplier.creditDays} days. Due ${dueDate?.split("-").reverse().join("/")}.` : "Select a supplier."}
                {supplier && supplier.rule === "SUPPLIER_COMMISSION" && ` Full list price is payable; the supplier pays ${percent != null ? `${percent}% ` : ""}commission on parts ${supplier.basis === "SOLD" ? "sold" : "purchased"}, monthly.`}
                {supplier && supplier.rule !== "SUPPLIER_COMMISSION" && ` ${MARGIN_RULE_LABELS[supplier.rule]}${percent != null ? `, ${percent}%` : ""}.`}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Items received</CardTitle>
          <CardDescription>
            {listMode ? "Enter the supplier list price: you pay it in full and sell at it, so the unit cost and selling price are both the list price. Your income is the supplier commission." : rule === "MARKUP_ON_COST" ? "Enter the unit cost: the selling price is cost plus the markup." : "Enter what you paid per unit and the selling price. The selling price starts at the current price of the item."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-56">Item</TableHead>
                <TableHead className="w-24 text-right">Qty</TableHead>
                {listMode ? <TableHead className="w-36 text-right">List price</TableHead> : <TableHead className="w-36 text-right">Unit cost</TableHead>}
                {listMode && <TableHead className="w-32 text-right">Unit cost</TableHead>}
                <TableHead className="w-36 text-right">Selling price</TableHead>
                <TableHead className="w-32 text-right">Line total</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ line, p }) => (
                <TableRow key={line.key} data-testid="grn-line">
                  <TableCell>
                    <select aria-label="Item" className={nativeSelectClass} value={line.itemId} onChange={(e) => pickItem(line.key, e.target.value)} required>
                      <option value="">Select item</option>
                      {data.items.map((i) => <option key={i.id} value={i.id}>{i.sku} {i.name}</option>)}
                    </select>
                  </TableCell>
                  <TableCell><Input aria-label="Quantity" type="number" min={1} step={1} className="text-right" value={line.quantity} onChange={(e) => setLine(line.key, { quantity: e.target.value })} required /></TableCell>
                  {listMode ? (
                    <TableCell><Input aria-label="List price" type="number" min={0} step="0.01" className="text-right" value={line.listPrice} onChange={(e) => setLine(line.key, { listPrice: e.target.value })} required /></TableCell>
                  ) : (
                    <TableCell><Input aria-label="Unit cost" type="number" min={0} step="0.01" className="text-right" value={line.unitCost} onChange={(e) => setLine(line.key, { unitCost: e.target.value })} required /></TableCell>
                  )}
                  {listMode && <TableCell className="text-right" data-testid="line-cost">{p && Number.isFinite(p.unitCost) ? formatMoney(p.unitCost) : "-"}</TableCell>}
                  {vendorMode ? (
                    <TableCell>
                      <Input aria-label="Selling price" type="number" min={0} step="0.01" className="text-right" value={line.sellingPrice} onChange={(e) => setLine(line.key, { sellingPrice: e.target.value })} required />
                      {p && Number.isFinite(p.suggestedSelling) && p.suggestedSelling < Number(line.unitCost) - 0.004 && (
                        <p className="mt-1 text-right text-xs text-amber-600" data-testid="below-cost-warning">Below cost</p>
                      )}
                    </TableCell>
                  ) : (
                    <TableCell className="text-right" data-testid="line-selling">{p && Number.isFinite(p.suggestedSelling) ? formatMoney(p.suggestedSelling) : "-"}</TableCell>
                  )}
                  <TableCell className="text-right" data-testid="line-total">{p && Number.isFinite(p.unitCost) ? formatMoney(p.unitCost * (Number(line.quantity) || 0)) : "-"}</TableCell>
                  <TableCell>
                    <Button type="button" size="sm" variant="ghost" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((l) => l.key !== line.key))}><Trash2 className="size-3.5" /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, newLine()])}><Plus className="size-3.5" /> Add line</Button>
            <div className="text-right">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">GRN total</p>
              <p className="text-xl font-semibold" data-testid="grn-total">{costKnown ? formatMoney(total) : "Calculated on saving"}</p>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={updatePrice} onChange={(e) => setUpdatePrice(e.target.checked)} data-testid="update-price" />
            Update the item selling price to the selling price above
          </label>
          {belowCost > 0 && (
            <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400" data-testid="below-cost-summary">
              {belowCost === 1 ? "One line has" : `${belowCost} lines have`} a selling price below its cost. You can still save, but every sale at that price will lose money.
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="g-note">Note (optional)</Label>
            <Input id="g-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </div>
        </CardContent>
      </Card>

      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !sourceId} data-testid="save-grn">{busy && <LoaderCircle className="size-4 animate-spin" />} Save GRN</Button>
        <Link href={`/dashboard/parts/${kind}/grn`} className="inline-flex h-9 items-center px-3 text-sm text-muted-foreground hover:underline">Cancel</Link>
      </div>
      <Dialog open={Boolean(switchOffer)} onOpenChange={(open) => !open && !switching && setSwitchOffer(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark {switchOffer?.name} as also selling parts?</DialogTitle>
            <DialogDescription>
              {switchOffer?.name} is a bike supplier (Bikes). Mark it as Bikes + parts to receive spare parts and accessories from it. Its credit days and margin default to the dealership parts settings, and this change is logged.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSwitchOffer(null)} disabled={switching}>No, choose another</Button>
            <Button type="button" onClick={confirmSwitch} disabled={switching}>{switching && <LoaderCircle className="size-4 animate-spin" />} Yes, mark as Bikes + parts</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  )
}
