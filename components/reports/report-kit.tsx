"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, Download, Printer } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { colomboDateKey } from "@/lib/dates"
import { DATE_PRESETS, DATE_PRESET_LABELS, resolvePreset, type DatePreset } from "@/lib/model-sales"

/**
 * The shared pieces of every report page: header (title, back link, Export CSV, Print), filter bar (date presets +
 * branch, remembered per report), stat cards, a table card with the standard empty state, and a loading skeleton.
 */

export const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
export const dayOf = (iso: string) => iso.slice(0, 10)
export const pct = (v: number | null) => (v == null ? "-" : `${v.toFixed(1)}%`)

/** Wraps a report page: the print stylesheet shows only this block, on A4 landscape. */
export function ReportPage({ children }: { children: React.ReactNode }) {
  return <div className="report-print-root w-full space-y-6">{children}</div>
}

export function ReportHeader({ title, description, period, onCsv }: { title: string; description: string; period: string; onCsv?: () => void }) {
  return (
    <header className="flex flex-col gap-3 border-b pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1">
        <Link href="/dashboard/reports" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground print:hidden">
          <ArrowLeft className="size-3" /> All reports
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
        <p className="hidden text-sm print:block">{period}</p>
      </div>
      <div className="flex gap-2 print:hidden">
        {onCsv && (
          <Button type="button" variant="outline" size="sm" onClick={onCsv} data-testid="export-csv">
            <Download className="size-3.5" /> Export CSV
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={() => window.print()} data-testid="print-report">
          <Printer className="size-3.5" /> Print / Save PDF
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

const STORAGE_PREFIX = "report-filters:"

/**
 * Filters live in the URL (a report can be bookmarked and printed). The last choice is remembered per report in this
 * browser: opening the report with no filters in the URL restores it. When the fields include `from` and `to`, the
 * bar also shows the date presets (today, this week, this month, last month, this year, custom).
 */
export function ReportFilterBar({ basePath, fields, reportKey }: { basePath: string; fields: FilterField[]; reportKey?: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const search = useSearchParams()
  const storageKey = `${STORAGE_PREFIX}${reportKey ?? basePath}`

  // Restore the last choice once, only when the page was opened without any filter in the URL.
  React.useEffect(() => {
    if (pathname !== basePath || search.toString()) return
    try {
      const saved = window.localStorage.getItem(storageKey)
      if (saved) router.replace(`${basePath}?${saved}`)
    } catch {
      // storage can be blocked (private mode): the report simply opens with its defaults
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function go(patch: Record<string, string>) {
    const query = new URLSearchParams()
    // Keep non-filter params (e.g. ?view=LOW) that the page itself uses.
    for (const [k, v] of search.entries()) if (!fields.some((f) => f.key === k)) query.set(k, v)
    for (const f of fields) {
      const v = f.key in patch ? patch[f.key] : f.value
      if (v) query.set(f.key, v)
    }
    const text = query.toString()
    try {
      window.localStorage.setItem(storageKey, text)
    } catch {
      // ignore
    }
    router.push(text ? `${basePath}?${text}` : basePath)
  }

  const from = fields.find((f) => f.key === "from")
  const to = fields.find((f) => f.key === "to")
  const todayKey = colomboDateKey(new Date())
  const activePreset: DatePreset | null =
    from && to
      ? (DATE_PRESETS.filter((p): p is Exclude<DatePreset, "custom"> => p !== "custom").find((p) => {
          const r = resolvePreset(p, todayKey)
          return r.from === from.value && r.to === to.value
        }) ?? "custom")
      : null
  const rest = fields.filter((f) => !(from && to && (f.key === "from" || f.key === "to")))

  return (
    <Card className="print:hidden" data-testid="report-filters">
      <CardContent className="space-y-3 p-4">
        {activePreset && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Date range">
            {DATE_PRESETS.filter((p) => p !== "custom").map((p) => (
              <Button
                key={p}
                type="button"
                size="sm"
                variant={activePreset === p ? "default" : "outline"}
                onClick={() => go(resolvePreset(p as Exclude<DatePreset, "custom">, todayKey))}
              >
                {DATE_PRESET_LABELS[p]}
              </Button>
            ))}
            <Button type="button" size="sm" variant={activePreset === "custom" ? "default" : "outline"} onClick={() => document.getElementById("rf-from")?.focus()}>
              {DATE_PRESET_LABELS.custom}
            </Button>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {from && to &&
            [from, to].map((f) => (
              <div key={f.key} className="space-y-1">
                <Label htmlFor={`rf-${f.key}`} className="text-xs">{f.label}</Label>
                <Input id={`rf-${f.key}`} type="date" className="h-9" value={f.value} onChange={(e) => e.target.value && go({ [f.key]: e.target.value })} />
              </div>
            ))}
          {rest.map((f) => (
            <div key={f.key} className="space-y-1">
              <Label htmlFor={`rf-${f.key}`} className="text-xs">{f.label}</Label>
              {f.type === "date" ? (
                <Input id={`rf-${f.key}`} type="date" className="h-9" value={f.value} onChange={(e) => e.target.value && go({ [f.key]: e.target.value })} />
              ) : (
                <select id={`rf-${f.key}`} className={selectClass} value={f.value} onChange={(e) => go({ [f.key]: e.target.value })}>
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              )}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

/** Branch + (optionally) from/to fields in the standard order, so every report builds its bar the same way. */
export function standardFields(opts: { from?: string; to?: string; branchId: string; branches: Array<{ id: string; name: string }> }): FilterField[] {
  return [
    ...(opts.from !== undefined && opts.to !== undefined
      ? ([
          { key: "from", label: "From", type: "date", value: opts.from },
          { key: "to", label: "To", type: "date", value: opts.to },
        ] as FilterField[])
      : []),
    {
      key: "branch",
      label: "Branch",
      type: "select",
      value: opts.branchId,
      options: [{ value: "", label: "All branches" }, ...opts.branches.map((b) => ({ value: b.id, label: b.name }))],
    },
  ]
}

export function StatCards({ items, testId }: { items: Array<{ label: string; value: string; hint?: string; href?: string }>; testId?: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid={testId}>
      {items.map((item) => {
        const body = (
          <Card className={item.href ? "h-full transition-colors hover:border-primary/40" : "h-full"}>
            <CardHeader className="pb-1">
              <CardTitle className="text-sm font-medium text-muted-foreground">{item.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-xl font-semibold tabular-nums">{item.value}</div>
              {item.hint && <p className="mt-1 text-xs text-muted-foreground">{item.hint}</p>}
            </CardContent>
          </Card>
        )
        return item.href ? (
          <Link key={item.label} href={item.href} className="block">{body}</Link>
        ) : (
          <div key={item.label}>{body}</div>
        )
      })}
    </div>
  )
}

export interface ReportColumn<T> {
  header: string
  cell: (row: T) => React.ReactNode
  align?: "right"
  className?: string
}

/** The standard report table: titled card, header row, rows, optional footer row, and one empty state. */
export function ReportTableCard<T>({
  title,
  description,
  columns,
  rows,
  rowKey,
  footer,
  empty = "Nothing to show for these filters.",
  onRowClick,
}: {
  title: string
  description?: string
  columns: ReportColumn<T>[]
  rows: T[]
  rowKey: (row: T) => string
  footer?: React.ReactNode[]
  empty?: string
  onRowClick?: (row: T) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground" data-testid="report-empty">{empty}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((c) => (
                  <TableHead key={c.header} className={c.align === "right" ? "text-right" : undefined}>{c.header}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={rowKey(row)} className={onRowClick ? "cursor-pointer" : undefined} onClick={onRowClick ? () => onRowClick(row) : undefined}>
                  {columns.map((c) => (
                    <TableCell key={c.header} className={`${c.align === "right" ? "text-right tabular-nums" : ""} ${c.className ?? ""}`}>{c.cell(row)}</TableCell>
                  ))}
                </TableRow>
              ))}
              {footer && (
                <TableRow className="bg-muted/40 font-semibold">
                  {footer.map((cell, i) => (
                    <TableCell key={i} className={columns[i]?.align === "right" ? "text-right tabular-nums" : ""}>{cell}</TableCell>
                  ))}
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

/** Shown while a report page loads (used by the reports loading.tsx). */
export function ReportSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading report">
      <div className="space-y-2 border-b pb-5">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-24 w-full" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-72 w-full" />
    </div>
  )
}
