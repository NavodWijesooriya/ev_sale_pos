"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { adjustFreeServices } from "@/app/actions/free-services"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { FreeServiceCardData } from "@/lib/free-services-server"

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-LK", { year: "numeric", month: "short", day: "numeric" })

/** One bike's free-service entitlement: total / used / remaining / expiry, the history, and (owner only) an adjust form. */
export function FreeServiceCard({ card, canAdjust }: { card: FreeServiceCardData; canAdjust: boolean }) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [total, setTotal] = React.useState(String(card.total))
  const [expiry, setExpiry] = React.useState(card.expiresAt ? card.expiresAt.slice(0, 10) : "")
  const [reason, setReason] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await adjustFreeServices({ vehicleId: card.vehicleId, total: Number(total), expiresAt: expiry || null, reason })
      if (!result.success) return void toast.error(result.message)
      toast.success(result.message)
      setOpen(false)
      setReason("")
      router.refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not adjust free services.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-xl border border-border/60 bg-background p-4" data-testid="free-service-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{card.vehicleLabel}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">VIN: {card.chassisNumber}</p>
        </div>
        <Badge variant="outline" className={card.blockedLabel ? "shrink-0 border-amber-500/40 bg-amber-500/10 font-bold text-amber-700" : "shrink-0 border-emerald-500/30 bg-emerald-500/10 font-bold text-emerald-700"}>
          {card.hasEntitlement ? `${card.remaining} remaining` : "None"}
        </Badge>
      </div>
      {card.hasEntitlement ? (
        <dl className="mt-3 grid grid-cols-4 gap-2 text-xs">
          <div><dt className="text-muted-foreground">Total</dt><dd className="font-semibold">{card.total}</dd></div>
          <div><dt className="text-muted-foreground">Used</dt><dd className="font-semibold">{card.used}</dd></div>
          <div><dt className="text-muted-foreground">Remaining</dt><dd className="font-semibold">{card.remaining}</dd></div>
          <div>
            <dt className="text-muted-foreground">Expiry</dt>
            <dd className="font-semibold">{card.expiresAt ? fmtDate(card.expiresAt) : "No limit"}{card.expiryKm ? ` / ${card.expiryKm.toLocaleString("en-LK")} km` : ""}</dd>
          </div>
        </dl>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">No free services were given with this bike.</p>
      )}
      {card.blockedLabel && card.hasEntitlement ? <p className="mt-2 text-xs font-medium text-amber-700">{card.blockedLabel}</p> : null}

      {card.history.length > 0 && (
        <table className="mt-3 w-full text-xs">
          <thead>
            <tr className="text-left text-muted-foreground"><th className="py-1">#</th><th>Date</th><th>Job</th><th>Mileage</th><th>Branch</th></tr>
          </thead>
          <tbody>
            {card.history.map((h) => (
              <tr key={h.serviceRecordId} className="border-t">
                <td className="py-1">{h.sequence}</td>
                <td>{fmtDate(h.date)}</td>
                <td><Link className="font-mono underline-offset-2 hover:underline" href={`/dashboard/services/${h.serviceRecordId}/job-card`}>{h.jobNo}</Link></td>
                <td>{h.mileage || "—"}</td>
                <td>{h.branch}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {canAdjust && (
        <div className="mt-3">
          {!open ? (
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => setOpen(true)}>Adjust free services</Button>
          ) : (
            <form onSubmit={save} className="space-y-2 rounded-md border p-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor={`fs-total-${card.vehicleId}`} className="text-xs">Total (used: {card.used})</Label>
                  <Input id={`fs-total-${card.vehicleId}`} type="number" min={card.used} max={10} step={1} value={total} onChange={(e) => setTotal(e.target.value)} className="h-8 text-xs" required />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`fs-expiry-${card.vehicleId}`} className="text-xs">Expiry date (blank = none)</Label>
                  <Input id={`fs-expiry-${card.vehicleId}`} type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} className="h-8 text-xs" />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor={`fs-reason-${card.vehicleId}`} className="text-xs">Reason (required, saved in the audit log)</Label>
                <Input id={`fs-reason-${card.vehicleId}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className="h-8 text-xs" required />
              </div>
              <div className="flex gap-2">
                <Button type="submit" size="sm" className="h-8 text-xs" disabled={saving}>{saving && <LoaderCircle className="size-3 animate-spin" />} Save</Button>
                <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setOpen(false)}>Cancel</Button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
