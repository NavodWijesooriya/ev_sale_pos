"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { AlertTriangle, LoaderCircle } from "lucide-react"
import { recalculateCommissionFromDo, type CommissionSyncWarning } from "@/app/actions/do-commission"
import { Button } from "@/components/ui/button"
import { formatLKR } from "@/lib/currency"

/**
 * Owner only. A lower Delivery Order changed the sale's finance amount, but the finance commission was not recalculated:
 * it was entered by hand (the owner can recalculate it) or it is already received (warning only).
 */
export function CommissionSyncWarningBanner({ warning }: { warning: CommissionSyncWarning }) {
  const router = useRouter()
  const [busy, setBusy] = React.useState(false)

  async function recalculate() {
    if (!window.confirm(`Recalculate the finance commission from the DO amount? ${formatLKR(warning.stored)} becomes ${formatLKR(warning.expected)}.`)) return
    setBusy(true)
    const result = await recalculateCommissionFromDo({ saleId: warning.saleId })
    setBusy(false)
    if (result.success) {
      toast.success(result.message)
      router.refresh()
    } else {
      toast.error(result.error)
    }
  }

  return (
    <div role="alert" data-testid="commission-sync-warning" className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm print:hidden">
      <p className="flex min-w-0 items-start gap-2 text-amber-900 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        {warning.kind === "OVERRIDDEN" ? (
          <span>
            The Delivery Order changed the finance amount, but the finance commission ({formatLKR(warning.stored)}) was entered by hand, so it was not
            recalculated. From the DO amount it would be {formatLKR(warning.expected)}.
          </span>
        ) : (
          <span>
            The Delivery Order changed the finance amount, but the finance commission ({formatLKR(warning.stored)}) is already received, so it was not changed.
            From the DO amount it would be {formatLKR(warning.expected)}.
          </span>
        )}
      </p>
      {warning.kind === "OVERRIDDEN" && (
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={recalculate} data-testid="recalculate-commission">
          {busy && <LoaderCircle className="size-3.5 animate-spin" />} Recalculate from DO amount
        </Button>
      )}
    </div>
  )
}
