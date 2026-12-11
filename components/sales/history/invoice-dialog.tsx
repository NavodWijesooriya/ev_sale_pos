"use client"

import * as React from "react"
import { ExternalLink } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { formatLKR } from "@/lib/currency"
import type { DoStage } from "@/lib/documents"
import type { RmvBadgeInfo } from "@/lib/sales-history-status"

export interface SalesHistoryInvoice {
  id: string
  invoiceNumber: string
  saleDate: Date | string
  totalAmount: number
  paymentMethod: string | null
  paymentType?: string | null
  status?: string
  cancelType?: string | null
  cancelReason?: string | null
  cancelledAt?: Date | string | null
  financeAmount?: number | null
  downPayment?: number | null
  financeCompany?: { name: string } | null
  financeDetail?: {
    financeCompany: string
    totalFinanceAmount: number
    downPaymentPaid: number
  } | null
  /** Delivery Order stage (finance sales only) and RMV status, derived on the server. */
  doStage?: DoStage | null
  rmv?: RmvBadgeInfo
  customer: { name: string }
  advancePayment: { amount: number } | null
  items: Array<{
    vehicle: {
      chassisNumber: string
      batterySerialNumber?: string | null
      unitGrnNumber?: string | null
      vehicleModel: { id?: string; brand: string; modelName: string }
    }
  }>
}

interface InvoiceDialogProps {
  sale: SalesHistoryInvoice | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function InvoiceDialog({ sale, open, onOpenChange }: InvoiceDialogProps) {
  const vehicles = sale?.items.map(({ vehicle }) =>
    `${vehicle.unitGrnNumber ? `[${vehicle.unitGrnNumber}] ` : ""}${vehicle.vehicleModel.brand} ${vehicle.vehicleModel.modelName} · ${vehicle.chassisNumber}${vehicle.batterySerialNumber ? ` · Battery ${vehicle.batterySerialNumber}` : ""}`,
  ) ?? []

  const isFinance =
    sale?.paymentType === "FINANCE" ||
    sale?.paymentMethod === "Leasing" ||
    sale?.paymentMethod === "Finance" ||
    Boolean(sale?.financeCompany) ||
    Boolean(sale?.financeDetail) ||
    Boolean(sale?.financeAmount && sale.financeAmount > 0)

  const financeCompanyName =
    sale?.financeCompany?.name ||
    sale?.financeDetail?.financeCompany ||
    "Finance Partner"
  const finAmount = sale?.financeAmount || sale?.financeDetail?.totalFinanceAmount || 0
  const downPmt = sale?.downPayment || sale?.financeDetail?.downPaymentPaid || 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Invoice details</DialogTitle>
          <DialogDescription>
            {sale?.invoiceNumber ?? "Review the selected sale before opening its printable invoice."}
          </DialogDescription>
        </DialogHeader>
        {sale && (
          <div className="space-y-4">
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Date</dt>
                <dd className="font-medium">
                  {new Date(sale.saleDate).toLocaleDateString("en-LK")}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Customer</dt>
                <dd className="font-medium">{sale.customer.name}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Vehicle</dt>
                <dd className="space-y-1 font-medium">
                  {vehicles.length
                    ? vehicles.map((vehicle) => <div key={vehicle}>{vehicle}</div>)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Payment Type</dt>
                <dd className="font-medium">
                  {isFinance ? `Finance Sale (${financeCompanyName})` : (sale.paymentMethod || "Cash")}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Advance deducted</dt>
                <dd className="font-medium text-muted-foreground">
                  {sale.advancePayment?.amount
                    ? `− ${formatLKR(sale.advancePayment.amount)}`
                    : "—"}
                </dd>
              </div>
              {isFinance && (
                <>
                  <div>
                    <dt className="text-muted-foreground">Down Payment</dt>
                    <dd className="font-medium text-emerald-600 dark:text-emerald-400">
                      {formatLKR(downPmt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Finance Amount</dt>
                    <dd className="font-medium text-blue-600 dark:text-blue-400">
                      {formatLKR(finAmount)}
                    </dd>
                  </div>
                </>
              )}
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">{isFinance ? "Total Amount / Vehicle Price" : "Final total"}</dt>
                <dd className="text-xl font-bold">{formatLKR(sale.totalAmount)}</dd>
              </div>
            </dl>
            <div className="flex justify-end">
              <Button
                nativeButton={false}
                render={<a href={`/dashboard/sales/${sale.id}/invoice`} />}
                className="gap-2"
              >
                Open printable invoice
                <ExternalLink className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
