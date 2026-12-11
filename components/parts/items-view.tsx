"use client"

import * as React from "react"
import { Download, LoaderCircle, Pencil, Plus, Search, Trash2, Upload } from "lucide-react"
import { toast } from "sonner"
import {
  addPartCategory,
  deletePartItem,
  getPartsCatalogue,
  importPartItems,
  savePartItem,
  type PartImportRow,
  type PartItemRow,
  type PartsCatalogue,
} from "@/app/actions/parts-catalogue"
import { formatMoney, nativeSelectClass } from "@/components/suppliers/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { CompatibleModelsSelect } from "@/components/parts/compatible-models-select"
import { ImageUploader } from "@/components/ui/image-uploader"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { downloadCsv, parseCsv } from "@/lib/csv"
import { CSV_COLUMNS, PART_KINDS, PART_UNITS, type PartKind } from "@/lib/parts"

interface FormState {
  id?: string
  sku: string
  name: string
  categoryId: string
  brand: string
  partNumber: string
  /** Catalogue model ids (empty = universal). */
  modelIds: string[]
  /** Old free-text names not mapped yet. */
  legacyModels: string[]
  unit: string
  listPrice: string
  price: string
  reorderLevel: string
  imageUrl: string
  isActive: boolean
}

const splitLegacy = (text: string | null) => (text ?? "").split(/[,;\n]/).map((t) => t.trim()).filter(Boolean)

const blank = (sku: string): FormState => ({ sku, name: "", categoryId: "", brand: "", partNumber: "", modelIds: [], legacyModels: [], unit: "pcs", listPrice: "", price: "", reorderLevel: "0", imageUrl: "", isActive: true })

export function PartsItemsView({ kind, initial }: { kind: PartKind; initial: PartsCatalogue }) {
  const title = PART_KINDS[kind].title
  const [data, setData] = React.useState(initial)
  const [q, setQ] = React.useState("")
  const [categoryId, setCategoryId] = React.useState("")
  const [source, setSource] = React.useState("")
  const [modelId, setModelId] = React.useState("")
  const [lowStock, setLowStock] = React.useState(false)
  const [showInactive, setShowInactive] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [form, setForm] = React.useState<FormState | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [deleting, setDeleting] = React.useState<PartItemRow | null>(null)
  const [newCategory, setNewCategory] = React.useState("")
  const fileRef = React.useRef<HTMLInputElement>(null)
  const [reload, setReload] = React.useState(0)
  // "Other…" unit: stays on while the custom text is being typed (empty) or is not one of the listed units.
  const [otherUnit, setOtherUnit] = React.useState(false)
  const unitIsCustom = otherUnit || (!!form && !(PART_UNITS as readonly string[]).includes(form.unit))

  React.useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      getPartsCatalogue(kind, { q, categoryId: categoryId || undefined, source: source || undefined, modelId: modelId || undefined, lowStock, showInactive })
        .then((next) => !cancelled && setData(next))
        .catch((error) => toast.error(error instanceof Error ? error.message : "Could not load items."))
        .finally(() => !cancelled && setLoading(false))
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [kind, q, categoryId, source, modelId, lowStock, showInactive, reload])

  function openEdit(item: PartItemRow) {
    setOtherUnit(false)
    setForm({
      id: item.id,
      sku: item.sku,
      name: item.name,
      categoryId: item.categoryId ?? "",
      brand: item.brand ?? "",
      partNumber: item.partNumber ?? "",
      modelIds: item.compatibleModelIds,
      legacyModels: splitLegacy(item.compatibleModels),
      unit: item.unit,
      listPrice: item.listPrice == null ? "" : String(item.listPrice),
      price: String(item.price),
      reorderLevel: String(item.reorderLevel),
      imageUrl: item.imageUrl ?? "",
      isActive: item.isActive,
    })
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!form) return
    setBusy(true)
    try {
      const result = await savePartItem({
        id: form.id,
        kind,
        sku: form.sku,
        name: form.name,
        categoryId: form.categoryId || null,
        brand: form.brand || null,
        partNumber: form.partNumber || null,
        compatibleModels: form.legacyModels.join(", ") || null,
        compatibleModelIds: form.modelIds,
        unit: form.unit || "pcs",
        listPrice: form.listPrice.trim() === "" ? null : Number(form.listPrice),
        price: Number(form.price),
        reorderLevel: Number(form.reorderLevel || 0),
        imageUrl: form.imageUrl || null,
        isActive: form.isActive,
      })
      if (!result.success) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      setForm(null)
      setReload((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  async function confirmDelete() {
    if (!deleting) return
    setBusy(true)
    try {
      const result = await deletePartItem(kind, deleting.id)
      if (!result.success) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      setDeleting(null)
      setReload((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  async function createCategory() {
    if (!newCategory.trim()) return
    const result = await addPartCategory(kind, newCategory)
    if (!result.success) {
      toast.error(result.message)
      return
    }
    setNewCategory("")
    setReload((n) => n + 1)
    if (result.id) setForm((f) => (f ? { ...f, categoryId: result.id as string } : f))
    toast.success(result.message)
  }

  function exportCsv() {
    downloadCsv(`${kind}_items.csv`, [
      [...CSV_COLUMNS],
      ...data.items.map((i) => [i.sku, i.name, i.categoryName ?? "", i.brand ?? "", i.partNumber ?? "", i.compatibleModels ?? "", i.unit, i.listPrice ?? "", i.price, i.reorderLevel, i.isActive ? "yes" : "no"]),
    ])
  }

  async function importFile(file: File) {
    const rows = parseCsv(await file.text())
    if (rows.length < 2) {
      toast.error("The file has no data rows.")
      return
    }
    const header = rows[0].map((h) => h.trim().toLowerCase())
    const col = (name: string) => header.indexOf(name.toLowerCase())
    const idx = Object.fromEntries(CSV_COLUMNS.map((c) => [c, col(c)])) as Record<(typeof CSV_COLUMNS)[number], number>
    if (idx.SKU < 0 || idx.Name < 0 || idx["Selling price"] < 0) {
      toast.error("The file needs the columns SKU, Name and Selling price. Export the list to see the format.")
      return
    }
    const get = (r: string[], c: (typeof CSV_COLUMNS)[number]) => (idx[c] >= 0 ? (r[idx[c]] ?? "").trim() : "")
    const num = (v: string) => (v === "" ? null : Number(v.replace(/,/g, "")))
    const payload: PartImportRow[] = rows.slice(1).map((r) => ({
      sku: get(r, "SKU"),
      name: get(r, "Name"),
      category: get(r, "Category") || undefined,
      brand: get(r, "Brand") || undefined,
      partNumber: get(r, "Part number") || undefined,
      compatibleModels: get(r, "Compatible models") || undefined,
      unit: get(r, "Unit") || undefined,
      listPrice: num(get(r, "List price")),
      price: Number(get(r, "Selling price").replace(/,/g, "")),
      reorderLevel: get(r, "Reorder level") === "" ? undefined : Number(get(r, "Reorder level")),
      isActive: get(r, "Active") === "" ? undefined : !/^(no|false|0)$/i.test(get(r, "Active")),
    }))
    setBusy(true)
    try {
      const result = await importPartItems(kind, payload)
      if (!result.success) {
        toast.error(result.message, { description: result.errors.join("\n") || undefined })
        return
      }
      toast.success(result.message)
      setReload((n) => n + 1)
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}: items</h1>
          <p className="text-sm text-muted-foreground">The catalogue. Cost is the weighted average of your GRNs and cannot be edited here.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={exportCsv} data-testid="export-items">
            <Download className="size-3.5" /> Export CSV
          </Button>
          {data.canEdit && (
            <>
              <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
                <Upload className="size-3.5" /> Import CSV
              </Button>
              <Button onClick={() => {
                setOtherUnit(false)
                setForm(blank(data.nextSku))
              }} data-testid="add-item">
                <Plus className="size-4" /> Add item
              </Button>
            </>
          )}
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="space-y-1">
            <Label htmlFor="it-q" className="text-xs">Search</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input id="it-q" className="w-64 pl-8" placeholder="Name, SKU, brand, part no." value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="it-cat" className="text-xs">Category</Label>
            <select id="it-cat" className={`${nativeSelectClass} w-44`} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All</option>
              {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="it-src" className="text-xs">Source</Label>
            <select id="it-src" className={`${nativeSelectClass} w-52`} value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">All sources</option>
              <optgroup label="Suppliers">{data.sources.filter((s) => s.kind === "supplier").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
              <optgroup label="Outside vendors">{data.sources.filter((s) => s.kind === "vendor").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="it-model" className="text-xs">Bike model</Label>
            <select id="it-model" className={`${nativeSelectClass} w-44`} value={modelId} onChange={(e) => setModelId(e.target.value)}>
              <option value="">All models</option>
              {data.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={lowStock} onChange={(e) => setLowStock(e.target.checked)} /> Low stock only</label>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive</label>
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
                <TableHead>Brand</TableHead>
                {data.isOwner && <TableHead className="text-right">Avg cost</TableHead>}
                <TableHead className="text-right">Selling price</TableHead>
                <TableHead className="text-right">Stock</TableHead>
                <TableHead className="text-right">Reorder at</TableHead>
                {data.canEdit && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">No items found.</TableCell>
                </TableRow>
              )}
              {data.items.map((i) => (
                <TableRow key={i.id} data-testid="item-row">
                  <TableCell className="font-mono text-xs">{i.sku}</TableCell>
                  <TableCell className="font-medium">
                    {i.name} {!i.isActive && <Badge variant="secondary">Inactive</Badge>}
                    {(i.compatibleModelIds.length > 0 || i.compatibleModels) && (
                      <div className="text-xs font-normal text-muted-foreground">
                        Fits: {[...i.compatibleModelIds.map((id) => data.models.find((m) => m.id === id)?.name ?? "Unknown model"), ...(i.compatibleModels ? [i.compatibleModels] : [])].join(", ")}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>{i.categoryName ?? "-"}</TableCell>
                  <TableCell>{i.brand ?? "-"}</TableCell>
                  {data.isOwner && <TableCell className="text-right">{formatMoney(i.avgCost)}</TableCell>}
                  <TableCell className="text-right">{formatMoney(i.price)}</TableCell>
                  <TableCell className="text-right">
                    <span className={i.lowStock ? "font-semibold text-red-600" : ""}>{i.totalStock} {i.unit}</span>
                    {i.lowStock && <Badge variant="destructive" className="ml-2">Low</Badge>}
                  </TableCell>
                  <TableCell className="text-right">{i.reorderLevel}</TableCell>
                  {data.canEdit && (
                    <TableCell className="space-x-2 text-right">
                      <Button size="sm" variant="outline" onClick={() => openEdit(i)} aria-label={`Edit ${i.name}`}><Pencil className="size-3.5" /></Button>
                      <Button size="sm" variant="outline" onClick={() => setDeleting(i)} aria-label={`Delete ${i.name}`}><Trash2 className="size-3.5" /></Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={!!form} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Edit item" : "Add item"}</DialogTitle>
            <DialogDescription>Stock and cost come from GRNs. Use Stock to adjust quantities.</DialogDescription>
          </DialogHeader>
          {form && (
            <form onSubmit={save} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="f-sku">SKU</Label>
                  <Input id="f-sku" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} required maxLength={60} />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="f-name">Name</Label>
                  <Input id="f-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={150} />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="f-cat">Category</Label>
                  <select id="f-cat" className={nativeSelectClass} value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                    <option value="">None</option>
                    {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <div className="flex gap-1">
                    <Input placeholder="New category" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} maxLength={60} />
                    <Button type="button" variant="outline" size="sm" onClick={createCategory}>Add</Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="f-brand">Brand</Label>
                  <Input id="f-brand" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} maxLength={80} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="f-pn">Part number</Label>
                  <Input id="f-pn" value={form.partNumber} onChange={(e) => setForm({ ...form, partNumber: e.target.value })} maxLength={80} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="f-models">Compatible bike models (optional)</Label>
<<<<<<< HEAD
                <Input id="f-models" placeholder="e.g. Ather 450" value={form.compatibleModels} onChange={(e) => setForm({ ...form, compatibleModels: e.target.value })} maxLength={300} />
=======
                <CompatibleModelsSelect
                  id="f-models"
                  models={data.models}
                  value={form.modelIds}
                  onChange={(modelIds) => setForm({ ...form, modelIds })}
                  legacy={form.legacyModels}
                  onLegacyChange={(legacyModels) => setForm({ ...form, legacyModels })}
                />
>>>>>>> 6f5a84cf3b8dd75afc9f96de7ea162dfbb49ca02
              </div>
              <div className="grid gap-4 sm:grid-cols-4">
                <div className="space-y-2">
                  <Label htmlFor="f-unit">Unit</Label>
                  <select
                    id="f-unit"
                    className={nativeSelectClass}
                    value={unitIsCustom ? "__other" : form.unit}
                    onChange={(e) => {
                      const other = e.target.value === "__other"
                      setOtherUnit(other)
                      setForm({ ...form, unit: other ? "" : e.target.value })
                    }}
                  >
                    {PART_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    <option value="__other">Other…</option>
                  </select>
                  {unitIsCustom && <Input id="f-unit-custom" aria-label="Custom unit" placeholder="Type the unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} maxLength={20} required />}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="f-list">List price / MRP</Label>
                  <Input id="f-list" type="number" min={0} step="0.01" value={form.listPrice} onChange={(e) => setForm({ ...form, listPrice: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="f-price">Selling price</Label>
                  <Input id="f-price" type="number" min={0} step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="f-reorder">Reorder level</Label>
                  <Input id="f-reorder" type="number" min={0} step={1} value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })} required />
                </div>
              </div>
              <ImageUploader type="part-item" recordId={form.id} label="Photo (optional)" dropText="Click to select or drop a part photo here" value={form.imageUrl} onChange={(url) => setForm({ ...form, imageUrl: url })} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Active</label>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>Cancel</Button>
                <Button type="submit" disabled={busy}>{busy && <LoaderCircle className="size-4 animate-spin" />} Save item</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {deleting?.name}?</DialogTitle>
            <DialogDescription>Only items with no stock history can be deleted. Otherwise mark them inactive.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={confirmDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
