"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { saveFreeServiceSettings } from "@/app/actions/free-services"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { FreeServiceSettings } from "@/lib/free-services-server"

const optional = (v: string) => (v.trim() === "" ? null : Number(v))

/** Default free services for a new sale, and how long they stay valid (blank = no limit). New sales only. */
export function FreeServiceSettingsCard({ settings }: { settings: FreeServiceSettings }) {
  const router = useRouter()
  const [count, setCount] = React.useState(String(settings.defaultFreeServices))
  const [months, setMonths] = React.useState(settings.validityMonths ? String(settings.validityMonths) : "")
  const [km, setKm] = React.useState(settings.validityKm ? String(settings.validityKm) : "")
  const [saving, setSaving] = React.useState(false)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await saveFreeServiceSettings({ defaultFreeServices: Number(count), validityMonths: optional(months), validityKm: optional(km) })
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
          <CardTitle>Free services</CardTitle>
          <CardDescription>
            The default on the New Sale page, and how long a bike&apos;s free services stay valid. Applies to new sales only; bikes already sold keep what they were given.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="space-y-2">
            <Label htmlFor="fs-default">Default free services (0–10)</Label>
            <Input id="fs-default" type="number" min="0" max="10" step="1" className="w-40" value={count} onChange={(e) => setCount(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="fs-months">Valid for (months)</Label>
            <Input id="fs-months" type="number" min="1" step="1" className="w-40" placeholder="No limit" value={months} onChange={(e) => setMonths(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="fs-km">Valid up to (km)</Label>
            <Input id="fs-km" type="number" min="1" step="1" className="w-40" placeholder="No limit" value={km} onChange={(e) => setKm(e.target.value)} />
          </div>
          <Button type="submit" disabled={saving}>
            {saving && <LoaderCircle className="size-4 animate-spin" />} Save
          </Button>
        </CardContent>
      </Card>
    </form>
  )
}
