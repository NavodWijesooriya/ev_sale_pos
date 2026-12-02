"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Download, Printer } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"

export function ReportHeader({ title, description, period, onCsv }: { title: string; description: string; period: string; onCsv?: () => void }) {
  return (
    <header className="flex flex-col gap-3 border-b pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
        <p className="hidden text-sm print:block">{period}</p>
      </div>
      <div className="flex gap-2 print:hidden">
        {onCsv && (
          <Button type="button" variant="outline" size="sm" onClick={onCsv} data-testid="export-csv">
            <Download className="size-3.5" /> CSV
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="size-3.5" /> Print
        </Button>
      </div>
    </header>
  )
}

export interface FilterField {
  key: string
  label: string
  type: "date" | "select"
  value: string
  options?: Array<{ value: string; label: string }>
}

/** Filters live in the URL: changing one reloads the page with the new query (so a report can be bookmarked and printed). */
export function ReportFilterBar({ basePath, fields }: { basePath: string; fields: FilterField[] }) {
  const router = useRouter()
  function go(key: string, value: string) {
    const query = new URLSearchParams()
    for (const f of fields) {
      const v = f.key === key ? value : f.value
      if (v) query.set(f.key, v)
    }
    router.push(`${basePath}?${query.toString()}`)
  }
  return (
    <Card className="print:hidden">
      <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        {fields.map((f) => (
          <div key={f.key} className="space-y-1">
            <Label htmlFor={`rf-${f.key}`} className="text-xs">
              {f.label}
            </Label>
            {f.type === "date" ? (
              <Input id={`rf-${f.key}`} type="date" className="h-9" value={f.value} onChange={(e) => e.target.value && go(f.key, e.target.value)} />
            ) : (
              <select id={`rf-${f.key}`} className={selectClass} value={f.value} onChange={(e) => go(f.key, e.target.value)}>
                {f.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export const dayOf = (iso: string) => iso.slice(0, 10)
export const pct = (v: number | null) => (v == null ? "-" : `${v.toFixed(1)}%`)
