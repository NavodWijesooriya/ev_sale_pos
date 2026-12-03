"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Ban, LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { cancelPartsSale } from "@/app/actions/parts-sales"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { CANCEL_REFUND_METHOD_LABELS, CANCEL_REFUND_METHODS, type CancelRefundMethod } from "@/lib/sale-status"
import { formatLKR } from "@/lib/currency"

const selectClass = "h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"

/** Cancel a parts & accessories sale: the items go back into stock and the sale leaves the reports. */
export function CancelPartsSaleButton({ saleId, invoiceNumber, maxRefund }: { saleId: string; invoiceNumber: string; maxRefund: number }) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [reason, setReason] = React.useState("")
  const [refund, setRefund] = React.useState("")
  const [method, setMethod] = React.useState<CancelRefundMethod>("Cash")
  const [busy, setBusy] = React.useState(false)

  async function confirm() {
    setBusy(true)
    try {
      const amount = refund.trim() === "" ? 0 : Number(refund)
      const result = await cancelPartsSale({ id: saleId, reason, refundAmount: Number.isFinite(amount) ? amount : 0, refundMethod: amount > 0 ? method : undefined })
      if (!result.success) return toast.error(result.error)
      toast.success(result.message)
      setOpen(false)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="gap-1.5 text-destructive" onClick={() => setOpen(true)} style={{ backgroundColor: "#ffffff" }}>
        <Ban className="size-4" /> Cancel sale
      </Button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel {invoiceNumber}?</DialogTitle>
            <DialogDescription>The items go back into stock (movement &quot;Sale cancelled&quot;), and the sale is left out of reports. This is logged.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="cps-reason">Reason</Label>
              <Input id="cps-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cps-refund">Refund (max {formatLKR(maxRefund)})</Label>
                <Input id="cps-refund" type="number" min={0} max={maxRefund} step="0.01" value={refund} onChange={(e) => setRefund(e.target.value)} placeholder="0" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cps-method">Refund method</Label>
                <select id="cps-method" className={selectClass} value={method} onChange={(e) => setMethod(e.target.value as CancelRefundMethod)}>
                  {CANCEL_REFUND_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {CANCEL_REFUND_METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Keep sale
            </Button>
            <Button type="button" variant="destructive" onClick={confirm} disabled={busy || reason.trim().length < 3}>
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : null} Cancel sale
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
