"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Bike, LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import {
  changeAdvanceVehicle,
  type AdvanceVehicleModelOption,
  type AvailableVehicleOption,
} from "@/app/actions/advances"
import {
  bikeChoiceLabel,
  emptyBikeChoice,
  isBikeChosen,
  VehiclePicker,
  type BikeChoice,
} from "@/components/sales/advances/vehicle-picker"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatLKR } from "@/lib/currency"

export interface ChangeVehicleAdvance {
  id: string
  customerName: string
  bikeModel: string
  amount: number
  vehicleId?: string | null
}

/** Switch a PENDING advance to a different bike (same customer, amount and receipt). */
export function ChangeVehicleDialog({
  advance,
  vehicles,
  models,
  open,
  onOpenChange,
}: {
  advance: ChangeVehicleAdvance | null
  vehicles: AvailableVehicleOption[]
  models: AdvanceVehicleModelOption[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const [choice, setChoice] = React.useState<BikeChoice>(emptyBikeChoice)
  const [reason, setReason] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [serverError, setServerError] = React.useState<string | null>(null)

  /** Closing (or finishing) clears the form, so the next advance opens empty. */
  function setOpen(next: boolean) {
    if (!next) {
      setChoice(emptyBikeChoice)
      setReason("")
      setServerError(null)
    }
    onOpenChange(next)
  }

  if (!advance) return null
  const newLabel = bikeChoiceLabel(choice, vehicles, models)
  const canSave = isBikeChosen(choice) && reason.trim().length >= 3 && !saving

  async function save() {
    if (!advance) return
    setSaving(true)
    setServerError(null)
    try {
      const result = await changeAdvanceVehicle(advance.id, {
        newVehicleId: choice.vehicleId,
        newVehicleModelId: choice.modelId,
        reason,
      })
      if (!result.success) {
        setServerError(result.error)
        toast.error(result.error)
        return
      }
      toast.success(`Bike changed: ${result.from} → ${result.to}`)
      setOpen(false)
      router.refresh()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to change the bike."
      setServerError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && setOpen(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bike className="size-4 text-primary" /> Change bike
          </DialogTitle>
          <DialogDescription>
            Move {advance.customerName}&apos;s advance of {formatLKR(advance.amount)} to a different bike. The customer,
            amount and receipt stay the same.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border bg-muted/30 p-3 text-xs">
          <span className="text-muted-foreground">Current bike: </span>
          <span className="font-semibold">{advance.bikeModel}</span>
        </div>

        <div className="space-y-1.5">
          <Label>New bike (in stock)</Label>
          <VehiclePicker
            vehicles={vehicles}
            models={models}
            value={choice}
            onChange={setChoice}
            currentVehicleId={advance.vehicleId}
            idPrefix="change-bike"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="change-bike-reason">Reason (required)</Label>
          <Textarea
            id="change-bike-reason"
            rows={2}
            maxLength={500}
            placeholder="e.g. Customer preferred a different colour"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        {newLabel && (
          <p className="text-xs">
            <span className="text-muted-foreground">{advance.bikeModel}</span> → <span className="font-semibold">{newLabel}</span>
          </p>
        )}

        {serverError && (
          <p role="alert" data-testid="change-bike-error" className="text-sm font-medium text-destructive">
            {serverError}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={save} disabled={!canSave}>
            {saving && <LoaderCircle className="size-4 animate-spin" />} Change bike
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
