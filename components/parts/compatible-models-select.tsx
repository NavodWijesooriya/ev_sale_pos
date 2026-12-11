"use client"

import * as React from "react"
import { Check, ChevronDown, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { nativeSelectClass } from "@/components/suppliers/shared"

interface Props {
  id?: string
  models: Array<{ id: string; name: string }>
  /** Selected catalogue model ids. Empty (and no legacy names) = universal. */
  value: string[]
  onChange: (ids: string[]) => void
  /** Old free-text names that are not mapped to a catalogue model yet (grey chips). */
  legacy: string[]
  onLegacyChange: (names: string[]) => void
}

/** Searchable multi-select of the catalogue's bike models, shown as removable chips, with an "All models (universal)" option. */
export function CompatibleModelsSelect({ id, models, value, onChange, legacy, onLegacyChange }: Props) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const boxRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [open])

  const byId = new Map(models.map((m) => [m.id, m.name]))
  const q = query.trim().toLowerCase()
  const filtered = models.filter((m) => !q || m.name.toLowerCase().includes(q))
  const universal = value.length === 0 && legacy.length === 0

  const toggle = (modelId: string) => onChange(value.includes(modelId) ? value.filter((v) => v !== modelId) : [...value, modelId])
  const makeUniversal = () => {
    onChange([])
    onLegacyChange([])
  }
  const mapLegacy = (name: string, modelId: string) => {
    if (!modelId) return
    if (!value.includes(modelId)) onChange([...value, modelId])
    onLegacyChange(legacy.filter((l) => l !== name))
  }

  return (
    <div ref={boxRef} className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {universal && <Badge variant="secondary">All models (universal)</Badge>}
        {value.map((modelId) => (
          <Badge key={modelId} className="gap-1 pr-1">
            {byId.get(modelId) ?? "Unknown model"}
            <button type="button" aria-label={`Remove ${byId.get(modelId) ?? "model"}`} onClick={() => toggle(modelId)} className="rounded-full p-0.5 hover:bg-black/10">
              <X className="size-3" />
            </button>
          </Badge>
        ))}
        {legacy.map((name) => (
          <span key={name} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground" title="Old free-text value: map it to a catalogue model or remove it">
            {name}
            <select
              aria-label={`Map ${name} to a catalogue model`}
              className={`${nativeSelectClass} h-6 w-auto max-w-32 px-1 py-0 text-xs`}
              value=""
              onChange={(e) => mapLegacy(name, e.target.value)}
            >
              <option value="">Map to…</option>
              {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <button type="button" aria-label={`Remove ${name}`} onClick={() => onLegacyChange(legacy.filter((l) => l !== name))} className="rounded-full p-0.5 hover:bg-black/10">
              <X className="size-3" />
            </button>
          </span>
        ))}
      </div>

      <div className="relative">
        <Input
          id={id}
          role="combobox"
          aria-expanded={open}
          autoComplete="off"
          placeholder="Search bike models"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        />
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        {open && (
          <ul role="listbox" aria-multiselectable className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border bg-popover p-1 text-sm shadow-md">
            <li>
              <button type="button" role="option" aria-selected={universal} onClick={makeUniversal} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-medium hover:bg-muted">
                <Check className={`size-4 ${universal ? "" : "invisible"}`} /> All models (universal)
              </button>
            </li>
            {filtered.map((m) => {
              const selected = value.includes(m.id)
              return (
                <li key={m.id}>
                  <button type="button" role="option" aria-selected={selected} onClick={() => toggle(m.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted">
                    <Check className={`size-4 ${selected ? "" : "invisible"}`} /> {m.name}
                  </button>
                </li>
              )
            })}
            {filtered.length === 0 && <li className="px-2 py-2 text-muted-foreground">No bike models match.</li>}
          </ul>
        )}
      </div>
    </div>
  )
}
