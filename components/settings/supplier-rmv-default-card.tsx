"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { saveSupplierRmvDefault } from "@/app/actions/supplier-bike-payments"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

/** The RMV charge the dealership owes the supplier per bike. Copied onto each bike received from now on. */
export function SupplierRmvDefaultCard({ amount }: { amount: number }) {
  const router = useRouter()
  const [value, setValue] = React.useState(String(amount))
  const [saving, setSaving] = React.useState(false)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await saveSupplierRmvDefault({ amount: value.trim() === "" ? Number.NaN : Number(value) })
      if (!result.success) return void toast.error(result.message)
      toast.success(result.message)
      router.refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="mt-6">
      <Card>
        <CardHeader>
          <CardTitle>Default supplier RMV charge</CardTitle>
          <CardDescription>
            The RMV charge owed to the supplier for each bike. It is copied onto bikes received from now on and can be changed per bike on the Supplier Payments page.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="space-y-2">
            <Label htmlFor="supplier-rmv-default">Default supplier RMV charge (Rs.)</Label>
            <Input id="supplier-rmv-default" type="number" min="0" step="1" className="w-56" value={value} onChange={(e) => setValue(e.target.value)} required />
          </div>
          <Button type="submit" disabled={saving}>
            {saving && <LoaderCircle className="size-4 animate-spin" />} Save
          </Button>
        </CardContent>
      </Card>
    </form>
  )
}
