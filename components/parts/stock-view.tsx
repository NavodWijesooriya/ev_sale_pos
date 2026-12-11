"use client"

import * as React from "react"
import { ArrowLeftRight, Download, History, LoaderCircle, Search, SlidersHorizontal } from "lucide-react"
import { toast } from "sonner"
import {
  adjustPartStock,
  getPartMovements,
  getPartsStock,
  transferPartStock,
  type PartMovementRow,
  type PartStockRow,
  type PartsStockOverview,
} from "@/app/actions/parts-stock"
import { formatMoney, nativeSelectClass } from "@/components/suppliers/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv } from "@/lib/csv"
import { MOVEMENT_LABELS, PART_KINDS, type PartKind } from "@/lib/parts"

type Mode = { type: "adjust" | "transfer"; row: PartStockRow } | { type: "history"; row: PartStockRow | null } | null

export function PartsStockView({ kind, initial }: { kind: PartKind; initial: PartsStockOverview }) {
  const title = PART_KINDS[kind].title
  const [data, setData] = React.useState(initial)
  const [q, setQ] = React.useState("")
  const [branchId, setBranchId] = React.useState(initial.restrictedBranchId ?? "")
  const [categoryId, setCategoryId] = React.useState("")
  const [modelId, setModelId] = React.useState("")
  const [lowStock, setLowStock] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [reload, setReload] = React.useState(0)
  const [mode, setMode] = React.useState<Mode>(null)
  const [busy, setBusy] = React.useState(false)
  // adjust / transfer form
  const [sign, setSign] = React.useState<"+" | "-">("-")
  const [qty, setQty] = React.useState("")
  const [reason, setReason] = React.useState("")
  const [formBranch, setFormBranch] = React.useState("")
  const [toBranch, setToBranch] = React.useState("")
  const [movements, setMovements] = React.useState<PartMovementRow[]>([])

  React.useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      getPartsStock(kind, { q, branchId: branchId || undefined, categoryId: categoryId || undefined, modelId: modelId || undefined, lowStock })
        .then((next) => !cancelled && setData(next))
        .catch((error) => toast.error(error instanceof Error ? error.message : "Could not load stock."))
        .finally(() => !cancelled && setLoading(false))
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [kind, q, branchId, categoryId, modelId, lowStock, reload])

  const branchName = (id: string) => data.branches.find((b) => b.id === id)?.name ?? id
  const visibleBranches = branchId ? data.branches.filter((b) => b.id === branchId) : data.branches

  function open(next: Mode) {
    setMode(next)
    setQty("")
    setReason("")
    setSign("-")
    const first = branchId || data.restrictedBranchId || data.branches[0]?.id || ""
    setFormBranch(first)
    setToBranch(data.branches.find((b) => b.id !== first)?.id ?? "")
    if (next?.type === "history") {
      setMovements([])
      getPartMovements(kind, { itemId: next.row?.itemId, branchId: branchId || undefined })
        .then(setMovements)
        .catch((error) => toast.error(error instanceof Error ? error.message : "Could not load the history."))
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!mode || mode.type === "history") return
    setBusy(true)
    try {
      const amount = Math.trunc(Number(qty))
      const result =
        mode.type === "adjust"
          ? await adjustPartStock({ kind, itemId: mode.row.itemId, branchId: formBranch, delta: sign === "-" ? -amount : amount, reason })
          : await transferPartStock({ kind, itemId: mode.row.itemId, fromBranchId: formBranch, toBranchId: toBranch, quantity: amount, note: reason })
      if (!result.success) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      setMode(null)
      setReload((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  function exportCsv() {
    downloadCsv(`${kind}_stock.csv`, [
      ["SKU", "Name", "Category", ...visibleBranches.map((b) => b.name), "Total", "Reorder level", ...(data.isOwner ? ["Avg cost", "Value"] : [])],
      ...data.rows.map((r) => [r.sku, r.name, r.categoryName ?? "", ...visibleBranches.map((b) => r.qtyByBranch[b.id] ?? 0), r.total, r.reorderLevel, ...(data.isOwner ? [r.avgCost ?? 0, Math.round((r.avgCost ?? 0) * r.total * 100) / 100] : [])]),
    ])
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}: stock</h1>
          <p className="text-sm text-muted-foreground">Quantities per branch. Stock can never go below zero.</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => open({ type: "history", row: null })}><History className="size-3.5" /> Movement ledger</Button>
          <Button type="button" variant="outline" size="sm" onClick={exportCsv}><Download className="size-3.5" /> CSV</Button>
        </div>
      </div>

      {data.valuation && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="valuation">
          <Card><CardContent className="space-y-1 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Stock value (owner only)</p>
            <p className="text-2xl font-semibold">{formatMoney(data.valuation.totalValue)}</p>
            <p className="text-xs text-muted-foreground">Quantity x weighted average cost, all branches</p>
          </CardContent></Card>
          {data.valuation.byBranch.map((b) => (
            <Card key={b.branchId}><CardContent className="space-y-1 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{b.branchName}</p>
              <p className="text-xl font-semibold">{formatMoney(b.value)}</p>
              <p className="text-xs text-muted-foreground">{b.quantity} units</p>
            </CardContent></Card>
          ))}
        </div>
      )}

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="space-y-1">
            <Label htmlFor="st-q" className="text-xs">Search</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input id="st-q" className="w-64 pl-8" placeholder="Name, SKU, brand" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          {!data.restrictedBranchId && (
            <div className="space-y-1">
              <Label htmlFor="st-branch" className="text-xs">Branch</Label>
              <select id="st-branch" className={`${nativeSelectClass} w-44`} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">All branches</option>
                {data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="st-cat" className="text-xs">Category</Label>
            <select id="st-cat" className={`${nativeSelectClass} w-44`} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All</option>
              {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="st-model" className="text-xs">Bike model</Label>
            <select id="st-model" className={`${nativeSelectClass} w-44`} value={modelId} onChange={(e) => setModelId(e.target.value)}>
              <option value="">All models</option>
              {data.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={lowStock} onChange={(e) => setLowStock(e.target.checked)} /> Low stock only</label>
          {loading && <LoaderCircle className="mb-2 size-4 animate-spin text-muted-foreground" />}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>SKU</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Category</TableHead>
                {visibleBranches.map((b) => <TableHead key={b.id} className="text-right">{b.name}</TableHead>)}
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Reorder at</TableHead>
                {data.isOwner && <TableHead className="text-right">Value</TableHead>}
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.length === 0 && (
                <TableRow><TableCell colSpan={7 + visibleBranches.length} className="py-8 text-center text-muted-foreground">No items found.</TableCell></TableRow>
              )}
              {data.rows.map((r) => (
                <TableRow key={r.itemId} data-testid="stock-row">
                  <TableCell className="font-mono text-xs">{r.sku}</TableCell>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell>{r.categoryName ?? "-"}</TableCell>
                  {visibleBranches.map((b) => <TableCell key={b.id} className="text-right">{r.qtyByBranch[b.id] ?? 0}</TableCell>)}
                  <TableCell className="text-right font-semibold" data-testid="stock-total">
                    <span className={r.low ? "text-red-600" : ""}>{r.total}</span> {r.low && <Badge variant="destructive" className="ml-1">Low</Badge>}
                  </TableCell>
                  <TableCell className="text-right">{r.reorderLevel}</TableCell>
                  {data.isOwner && <TableCell className="text-right">{formatMoney((r.avgCost ?? 0) * r.total)}</TableCell>}
                  <TableCell className="space-x-1 text-right">
                    {data.canManage && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => open({ type: "adjust", row: r })} aria-label={`Adjust ${r.name}`}><SlidersHorizontal className="size-3.5" /></Button>
                        <Button size="sm" variant="outline" onClick={() => open({ type: "transfer", row: r })} aria-label={`Transfer ${r.name}`} disabled={data.branches.length < 2 && !data.restrictedBranchId}><ArrowLeftRight className="size-3.5" /></Button>
                      </>
                    )}
                    <Button size="sm" variant="outline" onClick={() => open({ type: "history", row: r })} aria-label={`History of ${r.name}`}><History className="size-3.5" /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={mode?.type === "adjust" || mode?.type === "transfer"} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{mode?.type === "transfer" ? "Transfer stock" : "Adjust stock"}: {mode && mode.type !== "history" ? mode.row.name : ""}</DialogTitle>
            <DialogDescription>{mode?.type === "transfer" ? "Moves stock between two branches at once." : "Add or remove stock with a reason. It is recorded in the movement ledger."}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ad-branch">{mode?.type === "transfer" ? "From branch" : "Branch"}</Label>
              <select id="ad-branch" className={nativeSelectClass} value={formBranch} onChange={(e) => setFormBranch(e.target.value)}>
                {data.branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({mode && mode.type !== "history" ? (mode.row.qtyByBranch[b.id] ?? 0) : 0} in stock)</option>)}
              </select>
            </div>
            {mode?.type === "transfer" && (
              <div className="space-y-2">
                <Label htmlFor="ad-to">To branch</Label>
                <select id="ad-to" className={nativeSelectClass} value={toBranch} onChange={(e) => setToBranch(e.target.value)}>
                  {data.branches.length < 2 && <option value="">No other branch</option>}
                  {mode.type === "transfer" && formBranch && <option value="">Select</option>}
                  {data.branches.filter((b) => b.id !== formBranch).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            )}
            <div className="grid grid-cols-3 gap-3">
              {mode?.type === "adjust" && (
                <div className="space-y-2">
                  <Label htmlFor="ad-sign">Type</Label>
                  <select id="ad-sign" className={nativeSelectClass} value={sign} onChange={(e) => setSign(e.target.value as "+" | "-")}>
                    <option value="-">Remove (-)</option>
                    <option value="+">Add (+)</option>
                  </select>
                </div>
              )}
              <div className={`space-y-2 ${mode?.type === "adjust" ? "col-span-2" : "col-span-3"}`}>
                <Label htmlFor="ad-qty">Quantity</Label>
                <Input id="ad-qty" type="number" min={1} step={1} value={qty} onChange={(e) => setQty(e.target.value)} required />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ad-reason">{mode?.type === "transfer" ? "Note (optional)" : "Reason"}</Label>
              <Input id="ad-reason" value={reason} onChange={(e) => setReason(e.target.value)} required={mode?.type === "adjust"} maxLength={300} placeholder={mode?.type === "adjust" ? "e.g. damaged, stock count correction" : ""} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setMode(null)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy && <LoaderCircle className="size-4 animate-spin" />} {mode?.type === "transfer" ? "Transfer" : "Save adjustment"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={mode?.type === "history"} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Movement ledger{mode?.type === "history" && mode.row ? `: ${mode.row.name}` : ""}</DialogTitle>
            <DialogDescription>The latest 200 movements{branchId ? ` at ${branchName(branchId)}` : ""}.</DialogDescription>
          </DialogHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead><TableHead>Item</TableHead><TableHead>Branch</TableHead><TableHead>Type</TableHead>
                <TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Balance</TableHead><TableHead>Reason</TableHead><TableHead>By</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {movements.length === 0 && <TableRow><TableCell colSpan={8} className="py-6 text-center text-muted-foreground">No movements.</TableCell></TableRow>}
              {movements.map((m) => (
                <TableRow key={m.id} data-testid="movement-row">
                  <TableCell className="whitespace-nowrap text-xs">{new Date(m.createdAt).toLocaleString("en-GB")}</TableCell>
                  <TableCell className="text-xs">{m.sku} {m.itemName}</TableCell>
                  <TableCell>{m.branchName}</TableCell>
                  <TableCell>{MOVEMENT_LABELS[m.type] ?? m.type}</TableCell>
                  <TableCell className={`text-right font-medium ${m.quantity < 0 ? "text-red-600" : "text-emerald-600"}`}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</TableCell>
                  <TableCell className="text-right">{m.balanceAfter}</TableCell>
                  <TableCell className="max-w-56 truncate text-xs" title={m.reason ?? ""}>{m.reason ?? ""}</TableCell>
                  <TableCell className="text-xs">{m.userName}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DialogContent>
      </Dialog>
    </div>
  )
}
