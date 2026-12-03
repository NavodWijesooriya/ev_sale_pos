"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { LoaderCircle, Pencil, Plus } from "lucide-react"
import { toast } from "sonner"
import { saveVendor, type VendorRow } from "@/app/actions/parts-vendors"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

interface Form {
  id?: string
  name: string
  phone: string
  address: string
  isActive: boolean
}

export function VendorsView({ vendors, canEdit }: { vendors: VendorRow[]; canEdit: boolean }) {
  const router = useRouter()
  const [form, setForm] = React.useState<Form | null>(null)
  const [busy, setBusy] = React.useState(false)

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!form) return
    setBusy(true)
    try {
      const result = await saveVendor({ id: form.id, name: form.name, phone: form.phone || null, address: form.address || null, isActive: form.isActive })
      if (!result.success) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      setForm(null)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Outside vendors</h1>
          <p className="text-sm text-muted-foreground">Local shops you buy spare parts and accessories from, usually paid on the spot. Separate from your bike suppliers.</p>
        </div>
        {canEdit && <Button onClick={() => setForm({ name: "", phone: "", address: "", isActive: true })} data-testid="add-vendor"><Plus className="size-4" /> Add vendor</Button>}
      </div>
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Name</TableHead><TableHead>Phone</TableHead><TableHead>Address</TableHead><TableHead className="text-right">Purchases</TableHead>{canEdit && <TableHead className="text-right">Actions</TableHead>}</TableRow>
            </TableHeader>
            <TableBody>
              {vendors.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">No vendors yet.</TableCell></TableRow>}
              {vendors.map((v) => (
                <TableRow key={v.id} data-testid="vendor-row">
                  <TableCell className="font-medium">{v.name} {!v.isActive && <Badge variant="secondary">Inactive</Badge>}</TableCell>
                  <TableCell>{v.phone ?? "-"}</TableCell>
                  <TableCell>{v.address ?? "-"}</TableCell>
                  <TableCell className="text-right">{v.purchases}</TableCell>
                  {canEdit && (
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => setForm({ id: v.id, name: v.name, phone: v.phone ?? "", address: v.address ?? "", isActive: v.isActive })}><Pencil className="size-3.5" /> Edit</Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Edit vendor" : "Add vendor"}</DialogTitle>
            <DialogDescription>Only the name is required.</DialogDescription>
          </DialogHeader>
          {form && (
            <form onSubmit={save} className="space-y-4">
              <div className="space-y-2"><Label htmlFor="v-name">Name</Label><Input id="v-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={120} /></div>
              <div className="space-y-2"><Label htmlFor="v-phone">Phone</Label><Input id="v-phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={40} /></div>
              <div className="space-y-2"><Label htmlFor="v-addr">Address (optional)</Label><Input id="v-addr" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} maxLength={250} /></div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Active</label>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>Cancel</Button>
                <Button type="submit" disabled={busy}>{busy && <LoaderCircle className="size-4 animate-spin" />} Save</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
