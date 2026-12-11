"use client"

import * as React from "react"
import { AlertTriangle, Minus, PackageSearch, Plus, Search, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { formatLKR } from "@/lib/currency"
import { partFitRank } from "@/lib/parts"
import { isDiscountedLine, lineTotalOf, netUnitPrice, type PartLineInput, type PosPartItem } from "@/lib/parts-sale"

/** A line as the cashier is editing it (text fields, so a half-typed number is never lost). */
export interface PartDraft {
  key: string
  itemId: string
  quantity: string
  unitPrice: string
  discount: string
}

const num = (value: string) => (value.trim() === "" ? 0 : Number(value))

export function draftTotal(draft: PartDraft): number {
  const qty = num(draft.quantity)
  const price = num(draft.unitPrice)
  if (!Number.isFinite(qty) || !Number.isFinite(price)) return 0
  const discount = Number.isFinite(num(draft.discount)) ? num(draft.discount) : 0
  return lineTotalOf(qty, price, discount)
}

export function draftsTotal(drafts: PartDraft[]): number {
  return Math.round(drafts.reduce((sum, d) => sum + draftTotal(d), 0) * 100) / 100
}

export function draftsToInput(drafts: PartDraft[]): PartLineInput[] {
  return drafts.map((d) => ({ itemId: d.itemId, quantity: Math.trunc(num(d.quantity)), unitPrice: num(d.unitPrice), discount: num(d.discount) }))
}

/** What stops the sale on the screen (the server checks everything again). */
export function draftsProblem(drafts: PartDraft[], items: PosPartItem[], branchId: string | null): string | null {
  const used = new Map<string, number>()
  for (const d of drafts) {
    const item = items.find((i) => i.id === d.itemId)
    const qty = num(d.quantity)
    if (!item) return "An item on the sale is no longer available."
    if (!Number.isInteger(qty) || qty <= 0) return `Enter a whole quantity for ${item.name}.`
    const price = num(d.unitPrice)
    if (!Number.isFinite(price) || price < 0) return `Enter a valid price for ${item.name}.`
    if (!Number.isFinite(num(d.discount)) || num(d.discount) < 0) return `Enter a valid discount for ${item.name}.`
    used.set(item.id, (used.get(item.id) ?? 0) + qty)
  }
  for (const [id, qty] of used) {
    const item = items.find((i) => i.id === id)!
    const available = branchId ? (item.stock[branchId] ?? 0) : 0
    if (qty > available) return `Only ${available} of ${item.name} in stock at this branch.`
  }
  return null
}

const TABS = [
  { key: "ALL", label: "All" },
  { key: "SPARE_PART", label: "Spare parts" },
  { key: "ACCESSORY", label: "Accessories" },
] as const

interface PartsPickerProps {
  items: PosPartItem[]
  /** Branch the stock is taken from (the bike's branch, or the branch of a parts-only sale). */
  branchId: string | null
  branchName?: string | null
  drafts: PartDraft[]
  onChange: (drafts: PartDraft[]) => void
  disabledReason?: string | null
  /** Model of the bike being sold: parts for it are listed first, then universal parts, then the rest. */
  bikeModelId?: string | null
}

export function PartsPicker({ items, branchId, branchName, drafts, onChange, disabledReason, bikeModelId }: PartsPickerProps) {
  const [tab, setTab] = React.useState<(typeof TABS)[number]["key"]>("ALL")
  const [query, setQuery] = React.useState("")
  const stockOf = (item: PosPartItem) => (branchId ? (item.stock[branchId] ?? 0) : 0)

  const results = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    const matches = items
      .filter((item) => tab === "ALL" || item.type === tab)
      .filter((item) => !q || [item.sku, item.name, item.categoryName ?? "", item.brand ?? ""].some((v) => v.toLowerCase().includes(q)))
    // Fit first (stable sort: the name order from the server is kept inside each group).
    const ranked = bikeModelId ? matches.map((item) => ({ item, rank: partFitRank(item, bikeModelId) })).sort((a, b) => a.rank - b.rank) : matches.map((item) => ({ item, rank: 2 as const }))
    return ranked.slice(0, 40)
  }, [items, tab, query, bikeModelId])

  function add(item: PosPartItem) {
    const existing = drafts.find((d) => d.itemId === item.id)
    if (existing) {
      onChange(drafts.map((d) => (d.key === existing.key ? { ...d, quantity: String(Math.trunc(num(d.quantity)) + 1) } : d)))
      return
    }
    onChange([...drafts, { key: crypto.randomUUID(), itemId: item.id, quantity: "1", unitPrice: String(item.price), discount: "0" }])
  }

  const update = (key: string, patch: Partial<PartDraft>) => onChange(drafts.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  const remove = (key: string) => onChange(drafts.filter((d) => d.key !== key))

  if (disabledReason) {
    return <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{disabledReason}</p>
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border p-0.5" role="tablist" aria-label="Item type">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${tab === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search SKU, name or category" className="pl-8" aria-label="Search parts and accessories" />
        </div>
      </div>

      <div className="max-h-56 overflow-y-auto rounded-lg border">
        {results.length === 0 ? (
          <p className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-muted-foreground">
            <PackageSearch className="size-4" /> No matching items.
          </p>
        ) : (
          <ul className="divide-y">
            {results.map(({ item, rank }) => {
              const stock = stockOf(item)
              return (
                <li key={item.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{item.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {item.sku}
                      {item.categoryName ? ` · ${item.categoryName}` : ""} · {item.type === "SPARE_PART" ? "Spare part" : "Accessory"}
                      {bikeModelId && rank === 0 ? " · Fits this bike" : bikeModelId && rank === 1 ? " · Universal" : ""}
                    </p>
                  </div>
                  <span className="shrink-0 tabular-nums text-sm">{formatLKR(item.price)}</span>
                  <Badge variant={stock > 0 ? "secondary" : "outline"} className={`shrink-0 ${stock <= 0 ? "text-destructive" : ""}`}>
                    {stock > 0 ? `${stock} in stock` : "Out of stock"}
                  </Badge>
                  <Button type="button" size="sm" variant="outline" disabled={stock <= 0} onClick={() => add(item)} aria-label={`Add ${item.name}`}>
                    <Plus className="size-4" /> Add
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {branchName && <p className="text-xs text-muted-foreground">Stock shown for {branchName}.</p>}

      {drafts.length > 0 && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium">Qty</th>
                <th className="px-3 py-2 font-medium">Unit price</th>
                <th className="px-3 py-2 font-medium">Discount</th>
                <th className="px-3 py-2 text-right font-medium">Line total</th>
                <th className="w-10 px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {drafts.map((d) => {
                const item = items.find((i) => i.id === d.itemId)
                if (!item) return null
                const qty = Math.trunc(num(d.quantity))
                const price = num(d.unitPrice)
                const discount = num(d.discount)
                const stock = stockOf(item)
                const overStock = qty > stock
                const discounted = qty > 0 && isDiscountedLine(qty, price, discount, item.price)
                const belowCost = item.cost != null && qty > 0 && netUnitPrice(qty, price, discount) < item.cost - 0.005
                return (
                  <tr key={d.key} className="align-top">
                    <td className="px-3 py-2">
                      <p className="font-medium">{item.name}</p>
                      <p className="text-xs text-muted-foreground">{item.sku} · list {formatLKR(item.price)}</p>
                      {overStock && (
                        <p role="alert" className="mt-1 flex items-center gap-1 text-xs text-destructive">
                          <AlertTriangle className="size-3" /> Only {stock} in stock.
                        </p>
                      )}
                      {belowCost ? (
                        <p role="alert" className="mt-1 flex items-center gap-1 text-xs font-medium text-destructive">
                          <AlertTriangle className="size-3" /> Below cost ({formatLKR(item.cost)}). Needs the &quot;Sell below cost&quot; permission.
                        </p>
                      ) : (
                        discounted && (
                          <p className="mt-1 flex items-center gap-1 text-xs text-amber-600">
                            <AlertTriangle className="size-3" /> Sold below the selling price: needs the discount permission.
                          </p>
                        )
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <Button type="button" variant="outline" size="icon" className="size-8" aria-label="Decrease quantity" onClick={() => update(d.key, { quantity: String(Math.max(1, qty - 1)) })}>
                          <Minus className="size-3" />
                        </Button>
                        <Input
                          type="number"
                          min={1}
                          step={1}
                          value={d.quantity}
                          onChange={(e) => update(d.key, { quantity: e.target.value })}
                          className="h-8 w-16 text-center"
                          aria-label={`Quantity of ${item.name}`}
                        />
                        <Button type="button" variant="outline" size="icon" className="size-8" aria-label="Increase quantity" onClick={() => update(d.key, { quantity: String(qty + 1) })}>
                          <Plus className="size-3" />
                        </Button>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <Input type="number" min={0} step="0.01" value={d.unitPrice} onChange={(e) => update(d.key, { unitPrice: e.target.value })} className="h-8 w-28" aria-label={`Unit price of ${item.name}`} />
                    </td>
                    <td className="px-3 py-2">
                      <Input type="number" min={0} step="0.01" value={d.discount} onChange={(e) => update(d.key, { discount: e.target.value })} className="h-8 w-24" aria-label={`Discount on ${item.name}`} />
                    </td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">{formatLKR(draftTotal(d))}</td>
                    <td className="px-2 py-2">
                      <Button type="button" variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-destructive" aria-label={`Remove ${item.name}`} onClick={() => remove(d.key)}>
                        <Trash2 className="size-4" />
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
