"use client"

import * as React from "react"
import { Check, Search } from "lucide-react"
import type { AdvanceVehicleModelOption, AvailableVehicleOption } from "@/app/actions/advances"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"

export interface BikeChoice {
  /** A specific bike in stock. */
  vehicleId: string
  /** A bike model only (used when no bike is chosen). */
  modelId: string
}

export const emptyBikeChoice: BikeChoice = { vehicleId: "", modelId: "" }

export function isBikeChosen(choice: BikeChoice) {
  return Boolean(choice.vehicleId || choice.modelId)
}

/** Label of the choice, for confirmations: "Rizta JM0710" or the model name. */
export function bikeChoiceLabel(
  choice: BikeChoice,
  vehicles: AvailableVehicleOption[],
  models: AdvanceVehicleModelOption[],
): string | null {
  if (choice.vehicleId) {
    const v = vehicles.find((x) => x.id === choice.vehicleId)
    return v ? `${v.vehicleModel.brand} ${v.vehicleModel.modelName} ${v.unitGrnNumber || v.chassisNumber}` : null
  }
  if (choice.modelId) {
    const m = models.find((x) => x.id === choice.modelId)
    return m ? `${m.brand} ${m.modelName} (model only)` : null
  }
  return null
}

/**
 * Pick a bike from AVAILABLE stock (search by model, chassis, unit GRN no. or showroom), or book a bike model only.
 * A bike already held by another pending advance is shown but cannot be chosen.
 */
export function VehiclePicker({
  vehicles,
  models,
  value,
  onChange,
  currentVehicleId,
  allowModelOnly = true,
  idPrefix = "bike",
}: {
  vehicles: AvailableVehicleOption[]
  models: AdvanceVehicleModelOption[]
  value: BikeChoice
  onChange: (next: BikeChoice) => void
  /** The bike the advance has now: shown as "Current" and not selectable. */
  currentVehicleId?: string | null
  allowModelOnly?: boolean
  idPrefix?: string
}) {
  const [query, setQuery] = React.useState("")

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = q
      ? vehicles.filter(
          (v) =>
            v.chassisNumber.toLowerCase().includes(q) ||
            (v.unitGrnNumber ?? "").toLowerCase().includes(q) ||
            v.vehicleModel.brand.toLowerCase().includes(q) ||
            v.vehicleModel.modelName.toLowerCase().includes(q) ||
            `${v.vehicleModel.brand} ${v.vehicleModel.modelName}`.toLowerCase().includes(q) ||
            (v.color ?? "").toLowerCase().includes(q) ||
            v.branchName.toLowerCase().includes(q),
        )
      : vehicles
    return list.slice(0, 60)
  }, [vehicles, query])

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={`${idPrefix}-search`}
          aria-label="Search available bikes"
          autoComplete="off"
          className="pl-9"
          placeholder="Search model, chassis, GRN no. (e.g. JM0102) or showroom..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div role="listbox" aria-label="Available bikes" className="max-h-52 space-y-1 overflow-y-auto rounded-lg border p-1">
        {filtered.length === 0 && (
          <p className="p-3 text-center text-xs text-muted-foreground">No available bike matches.</p>
        )}
        {filtered.map((v) => {
          const isCurrent = v.id === currentVehicleId
          const heldByOther = Boolean(v.heldByAdvanceId) && !isCurrent
          const selected = value.vehicleId === v.id
          return (
            <button
              key={v.id}
              type="button"
              role="option"
              aria-selected={selected}
              disabled={isCurrent || heldByOther}
              onClick={() => onChange({ vehicleId: v.id, modelId: "" })}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-xs hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50",
                selected && "bg-primary/10 ring-1 ring-primary",
              )}
            >
              <span className="min-w-0">
                <span className="block font-medium text-foreground">
                  {v.vehicleModel.brand} {v.vehicleModel.modelName}
                  {v.color ? ` (${v.color})` : ""}
                </span>
                <span className="block font-mono text-[11px] text-muted-foreground">
                  {v.unitGrnNumber ? `${v.unitGrnNumber} · ` : ""}
                  {v.chassisNumber} · {v.branchName}
                </span>
              </span>
              <span className="shrink-0 text-[11px]">
                {isCurrent ? (
                  <span className="text-muted-foreground">Current</span>
                ) : heldByOther ? (
                  <span className="text-amber-600">Held by {v.heldByCustomer ?? "another advance"}</span>
                ) : selected ? (
                  <Check className="size-4 text-primary" />
                ) : null}
              </span>
            </button>
          )
        })}
      </div>

      {allowModelOnly && (
        <div className="space-y-1.5 rounded-lg border border-dashed p-2">
          <p className="text-[11px] font-medium text-muted-foreground">No specific bike (model only)</p>
          <Select
            value={value.vehicleId ? "" : value.modelId || "__none__"}
            onValueChange={(next) => onChange({ vehicleId: "", modelId: !next || next === "__none__" ? "" : next })}
            disabled={models.length === 0}
          >
            <SelectTrigger id={`${idPrefix}-model`} aria-label="Bike model only" className="h-9 w-full text-xs">
              <SelectValue placeholder="Book a bike model only" />
            </SelectTrigger>
            <SelectContent className="max-h-56">
              <SelectItem value="__none__">Not a model-only booking</SelectItem>
              {models.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.brand} {m.modelName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  )
}
