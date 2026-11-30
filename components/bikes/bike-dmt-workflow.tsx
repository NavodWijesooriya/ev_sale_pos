"use client"

import Link from "next/link"
import { Check } from "lucide-react"
import type { BikeDetails } from "@/app/actions/bike-details"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DMT_STATUS_LABELS } from "@/lib/dmt"
import { cn } from "@/lib/utils"

type Dmt = NonNullable<BikeDetails["dmt"]>

/**
 * Read-only RMV summary for a bike. The checklist itself lives in ONE place (the sale page and Received Documents → RMV
 * Documents), so this card only shows where it stands and links there.
 */
export function BikeDmtWorkflow({ saleId, summary, canOpenSale }: { saleId: string; summary: Dmt; canOpenSale: boolean }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>RMV registration</CardTitle>
            <CardDescription>
              {summary.documentsCollected}/{summary.documentsTotal} documents collected
              {summary.registrationNumber ? ` · Registration no. ${summary.registrationNumber}` : ""}
            </CardDescription>
          </div>
          <Badge variant={summary.status === "Completed" ? "default" : "secondary"}>{DMT_STATUS_LABELS[summary.status]}</Badge>
        </div>
        <ol className="flex flex-wrap gap-2 pt-3 text-xs">
          {summary.steps.map((step) => (
            <li
              key={step.n}
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-3 py-1",
                step.done ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "text-muted-foreground",
              )}
            >
              {step.done ? <Check className="size-3" /> : <span className="font-mono">{step.n}</span>}
              {step.title}
            </li>
          ))}
        </ol>
      </CardHeader>
      {canOpenSale && (
        <CardContent>
          <Link href={`/dashboard/sales/${saleId}`} className="text-sm font-medium text-primary hover:underline">
            Open the RMV checklist on the sale
          </Link>
        </CardContent>
      )}
    </Card>
  )
}
