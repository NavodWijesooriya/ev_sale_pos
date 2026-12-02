"use client"

import * as React from "react"
import { Bike, ShoppingBag } from "lucide-react"

/** New Sale has two flows: a bike sale (parts can be added to it) and a parts & accessories only sale. Both stay mounted so nothing typed is lost. */
export function NewSaleTabs({ bikeSale, partsSale }: { bikeSale: React.ReactNode; partsSale: React.ReactNode }) {
  const [tab, setTab] = React.useState<"BIKE" | "PARTS">("BIKE")
  const tabs = [
    { key: "BIKE" as const, label: "Bike sale", icon: Bike },
    { key: "PARTS" as const, label: "Parts & accessories only", icon: ShoppingBag },
  ]
  return (
    <div className="space-y-6">
      <div className="inline-flex rounded-xl border bg-muted/30 p-1" role="tablist" aria-label="Sale type">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${tab === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>
      <div hidden={tab !== "BIKE"}>{bikeSale}</div>
      <div hidden={tab !== "PARTS"}>{partsSale}</div>
    </div>
  )
}
