"use client"

import * as React from "react"
import Link from "next/link"
import {
  ArrowLeft,
  FileText,
  Printer,
  ShieldCheck,
  Truck,
  CheckCircle2,
  Clock,
  BatteryCharging,
  Sparkles,
  RotateCw,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { FinanceReceivableSummary } from "@/components/finance/finance-receivable-summary"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { PaymentMethod } from "@prisma/client"
import { RmvChecklist } from "@/components/documents/rmv-checklist"
import { normaliseStoredStatus, type DmtStatusKey } from "@/lib/dmt"
import { CancelSaleButton } from "@/components/sales/cancel-sale-dialog"
import { CancelledBadge } from "@/components/sales/cancelled-badge"
import { SaleDocumentsCard } from "@/components/documents/sale-documents-card"
import type { SaleDocuments } from "@/app/actions/documents"
import { CommissionSyncWarningBanner } from "@/components/sales/commission-sync-warning"
import type { CommissionSyncWarning } from "@/app/actions/do-commission"
import { AdditionalDownPaymentCard, type AdditionalDownPaymentData } from "@/components/sales/additional-down-payment-card"
import { cancelTypeLabel, refundMethodLabel } from "@/lib/sale-status"
import { formatLKR } from "@/lib/currency"

interface SaleOverviewProps {
  /** True when the signed-in user may cancel sales (owner, or staff with the Cancel sales permission). */
  canCancel?: boolean
  /** Delivery Order / delivery / RMV document status for the Documents card (null when the user may not see it). */
  documents?: SaleDocuments | null
  /** Additional down payment after a lower Delivery Order (null when there is none). */
  additionalDownPayment?: AdditionalDownPaymentData | null
  /** May record the customer's payment of it. */
  canRecordDownPayment?: boolean
  /** Owner only: the finance commission did not follow a lower DO (hand-entered or already received). */
  commissionWarning?: CommissionSyncWarning | null
  sale: {
    id: string
    invoiceNumber?: string
    cancelledAt?: Date | string | null
    cancelledByName?: string | null
    cancelType?: string | null
    cancelReason?: string | null
    cancelRefundAmount?: number | null
    cancelRefundMethod?: string | null
    cancelAdvanceReleased?: number | null
    saleDate: Date | string
    totalAmount: number
    discount: number
    additionalCharges: number
    /** Names of the free items given with this sale (saved as they were at the time). */
    freeItems?: string[] | null
    freeServices?: number | null
    financeOfficeName?: string | null
    insuranceOfficeName?: string | null
    deliveryDate?: Date | string | null
    paymentMethod: PaymentMethod
    status: string
    organization: {
      businessName: string
      phone?: string | null
      logoUrl?: string | null
    }
    branch: {
      id: string
      name: string
      location?: string | null
    }
    customer: {
      id: string
      name: string
      phone: string
      nic?: string | null
      email?: string | null
      address?: string | null
    }
    soldBy: {
      name?: string | null
      email: string
      role: string
    }
    items: Array<{
      id: string
      price: number
      vehicle: {
        id: string
        chassisNumber: string
        unitGrnNumber?: string | null
        registrationNumber?: string | null
        motorNumber?: string | null
        batterySerialNumber?: string | null
        warrantyPeriod?: string | null
        color?: string | null
        purchasePrice: number
        vehicleModel: {
          brand: string
          modelName: string
          batteryCapacity?: string | null
          range?: string | null
          defaultPrice: number
        }
      }
    }>
    financeDetail?: {
      financeCompany: string
      totalFinanceAmount: number
      downPaymentPaid: number
      status: string
      receivedAmount?: number | null
      balanceAmount?: number | null
    } | null
    dmtRegistration?: {
      id: string
      status: string
      hasMTA2: boolean
      hasNIC: boolean
      registeredNumber?: string | null
      registrationNumber?: string | null
      isBookOk?: boolean
      isNumberPlateOk?: boolean
      isInsuranceOk?: boolean
      lastNotifiedAt?: Date | string | null
      /** Set when the registration was moved to a new owner by an ownership transfer. */
      ownerCustomer?: { name: string } | null
    } | null
  }
}

export function SaleOverview({ sale, canCancel = false, documents = null, additionalDownPayment = null, canRecordDownPayment = false, commissionWarning = null }: SaleOverviewProps) {
  const isCancelled = sale.status === "CANCELLED"

  // Delivery Note print trigger
  const handlePrintDeliveryNote = () => {
    window.print()
  }

  const primaryItem = sale.items[0]
  const vehicle = primaryItem?.vehicle
  const model = vehicle?.vehicleModel

  const formattedSaleDate = new Date(sale.saleDate).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  })

  const formattedDeliveryDate = new Date(sale.deliveryDate || sale.saleDate).toLocaleDateString(
    "en-US",
    {
      year: "numeric",
      month: "short",
      day: "numeric",
    }
  )

  // The status is DERIVED from the RMV checklist (Pending -> Processing -> Completed); nobody picks it.
  const rmvStatus: DmtStatusKey = documents?.rmv?.status ?? ((normaliseStoredStatus(sale.dmtRegistration?.status ?? "Pending") as DmtStatusKey | "Cancelled") === "Cancelled" ? "Pending" : (normaliseStoredStatus(sale.dmtRegistration?.status ?? "Pending") as DmtStatusKey))
  const renderDMTBadge = (status: DmtStatusKey) => {
    switch (status) {
      case "Pending":
        return (
          <Badge variant="outline" className="bg-amber-500/10 text-amber-600 border-amber-500/20 gap-1">
            <Clock className="size-3" />
            RMV: collecting documents
          </Badge>
        )
      case "Processing":
        return (
          <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 gap-1">
            <RotateCw className="size-3" />
            RMV: in progress
          </Badge>
        )
      case "Completed":
        return (
          <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 gap-1">
            <CheckCircle2 className="size-3" />
            RMV: completed
          </Badge>
        )
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Navigation & Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
        <div>
          <div className="flex items-center gap-2">
            <Link href="/dashboard/sales">
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground">
                <ArrowLeft className="size-4" />
                Sales Dashboard
              </Button>
            </Link>
            <span className="text-muted-foreground/40">/</span>
            <span className="text-xs font-mono font-semibold text-foreground">
              INV-{sale.id.slice(0, 8).toUpperCase()}
            </span>
          </div>

          <div className="flex items-center gap-2.5 mt-2">
            <h1 className="text-2xl font-black tracking-tight text-foreground">
              EV Bike Sale Overview & Handover
            </h1>
            {isCancelled ? <CancelledBadge type={sale.cancelType} reason={sale.cancelReason} /> : renderDMTBadge(rmvStatus)}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Purchased by <strong className="text-foreground">{sale.customer.name}</strong> • Handled by {sale.soldBy.name || sale.soldBy.email}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canCancel && !isCancelled && (
            <CancelSaleButton saleId={sale.id} invoiceNumber={sale.invoiceNumber ?? `INV-${sale.id.slice(0, 8).toUpperCase()}`} />
          )}
          <Link href={`/dashboard/sales/${sale.id}/invoice`}>
            <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs font-medium">
              <FileText className="size-4 text-primary" />
              Tax Invoice
            </Button>
          </Link>

          <Button
            onClick={handlePrintDeliveryNote}
            className="h-9 gap-1.5 text-xs font-bold bg-primary text-primary-foreground shadow-xs"
          >
            <Printer className="size-4" />
            Print Delivery Note
          </Button>
        </div>
      </div>

      {isCancelled && (
        <div data-testid="cancelled-banner" className="space-y-1 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm print:hidden">
          <p className="font-bold text-red-600">
            This sale was cancelled{sale.cancelledAt ? ` on ${new Date(sale.cancelledAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}` : ""}{sale.cancelledByName ? ` by ${sale.cancelledByName}` : ""}.
          </p>
          <p className="text-red-700 dark:text-red-300">
            {cancelTypeLabel(sale.cancelType)}{sale.cancelReason ? `: ${sale.cancelReason}` : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            {sale.cancelRefundAmount ? `Refunded ${formatLKR(sale.cancelRefundAmount)} by ${refundMethodLabel(sale.cancelRefundMethod)}. ` : "No refund was paid. "}
            {sale.cancelAdvanceReleased ? `${formatLKR(sale.cancelAdvanceReleased)} customer advance went back to Pending. ` : ""}
            The bike is back in stock.
          </p>
        </div>
      )}

      {/* Grid of Sections: Delivery Note & Warranty (Left), DMT Registration (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Section A (Delivery Note) & Section B (Warranty Activation) */}
        <div className="lg:col-span-7 space-y-6">
          {/* SECTION A: DELIVERY NOTE & HANDOVER SPECIFICATION */}
          <Card className="border-border/60 shadow-sm bg-card/60 backdrop-blur print:border-none print:shadow-none">
            <CardHeader className="pb-3 border-b border-border/40">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="size-9 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                    <Truck className="size-5" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-bold">Section A: EV Bike Delivery Note</CardTitle>
                    <CardDescription className="text-xs">
                      Handover certificate, physical inspection & custody transfer
                    </CardDescription>
                  </div>
                </div>

                <Badge variant="outline" className="text-xs bg-blue-500/5 text-blue-600 border-blue-500/20">
                  Delivery: {formattedDeliveryDate}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-muted/40 border space-y-1">
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase">
                    Delivered EV Bike
                  </span>
                  <p className="font-bold text-foreground text-sm">
                    {model?.brand} {model?.modelName}
                  </p>
                  <p className="font-mono text-muted-foreground">
                    Chassis #: <span className="text-foreground font-semibold">{vehicle?.chassisNumber}</span>
                  </p>
                  <p className="text-muted-foreground">
                    Color: <span className="text-foreground capitalize">{vehicle?.color || "Standard"}</span>
                  </p>
                </div>

                <div className="p-3 rounded-lg bg-muted/40 border space-y-1">
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase">
                    Customer / Recipient
                  </span>
                  <p className="font-bold text-foreground text-sm">{sale.customer.name}</p>
                  <p className="font-mono text-muted-foreground">Phone: {sale.customer.phone}</p>
                  {sale.customer.nic && (
                    <p className="font-mono text-muted-foreground">NIC: {sale.customer.nic}</p>
                  )}
                </div>
              </div>

              {sale.dmtRegistration?.ownerCustomer && (
                <div className="rounded-lg border bg-muted/40 p-3 text-xs" data-testid="sale-registered-owner">
                  <span className="text-[11px] font-semibold uppercase text-muted-foreground">Registered owner</span>
                  <p className="mt-1 font-medium text-foreground">
                    {sale.dmtRegistration.ownerCustomer.name}{" "}
                    <span className="font-normal text-muted-foreground">(transferred from {sale.customer.name}, the buyer on this sale)</span>
                  </p>
                </div>
              )}

              {(sale.financeOfficeName || sale.insuranceOfficeName) && (
                <div className="rounded-lg border bg-muted/40 p-3 text-xs" data-testid="sale-offices">
                  <span className="text-[11px] font-semibold uppercase text-muted-foreground">Company offices</span>
                  {sale.financeOfficeName && <p className="mt-1 font-medium text-foreground">Finance: {sale.financeOfficeName}</p>}
                  {sale.insuranceOfficeName && <p className="mt-1 font-medium text-foreground">Insurance: {sale.insuranceOfficeName}</p>}
                </div>
              )}

              {sale.freeItems && sale.freeItems.length > 0 && (
                <div className="rounded-lg border bg-muted/40 p-3 text-xs" data-testid="sale-free-items">
                  <span className="text-[11px] font-semibold uppercase text-muted-foreground">Free items given</span>
                  <p className="mt-1 font-medium text-foreground">{sale.freeItems.join(", ")}</p>
                </div>
              )}

              {/* Handover Inspection Checklist (Printed on Delivery Note) */}
              <div className="space-y-2 pt-1">
                <span className="text-xs font-semibold text-muted-foreground">
                  Physical Handover Protocol
                </span>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30 border">
                    <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />
                    <span>Type-2 Portable EV Charger</span>
                  </div>
                  <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30 border">
                    <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />
                    <span>2 Smart Remote Keys</span>
                  </div>
                  <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30 border">
                    <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />
                    <span>Owner&apos;s Manual & Warranty Guide</span>
                  </div>
                  <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30 border">
                    <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />
                    <span>100% Pre-Delivery Charge (PDI)</span>
                  </div>
                </div>
              </div>

              {/* Signature Blocks (Visible on Screen & for Print) */}
              <div className="pt-4 border-t border-border/40 grid grid-cols-2 gap-6 text-center">
                <div className="space-y-1">
                  <div className="h-12 border-b border-dashed border-muted-foreground/40" />
                  <p className="text-xs font-semibold text-foreground">Customer Handover Signature</p>
                  <p className="text-[10px] text-muted-foreground">Received vehicle in satisfactory condition</p>
                </div>
                <div className="space-y-1">
                  <div className="h-12 border-b border-dashed border-muted-foreground/40" />
                  <p className="text-xs font-semibold text-foreground">Dealership Handover Officer</p>
                  <p className="text-[10px] text-muted-foreground">Verified by: {sale.soldBy.name || sale.soldBy.email}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* SECTION B: WARRANTY ACTIVATION DETAILS */}
          <Card className="border-border/60 shadow-sm bg-card/60 backdrop-blur">
            <CardHeader className="pb-3 border-b border-border/40">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="size-9 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <ShieldCheck className="size-5" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-bold">Section B: Manufacturer EV & Battery Warranty</CardTitle>
                    <CardDescription className="text-xs">
                      Official battery pack certificate & warranty activation details
                    </CardDescription>
                  </div>
                </div>

                <Badge variant="outline" className="text-xs bg-emerald-500/10 text-emerald-600 border-emerald-500/20">
                  Warranty Active
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-lg bg-emerald-500/5 border border-emerald-500/20 space-y-1.5">
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide flex items-center gap-1.5">
                    <BatteryCharging className="size-4" />
                    High-Voltage Battery Pack
                  </span>
                  <div className="text-xs space-y-1">
                    {vehicle?.batterySerialNumber ? (
                      <p className="text-muted-foreground">
                        Battery Serial:{" "}
                        <span className="font-mono font-bold text-foreground">{vehicle.batterySerialNumber}</span>
                      </p>
                    ) : null}
                    <p className="text-muted-foreground">
                      Pack Capacity:{" "}
                      <span className="font-medium text-foreground">{model?.batteryCapacity || "Standard"}</span>
                    </p>
                    <p className="text-muted-foreground">
                      Estimated Range:{" "}
                      <span className="font-medium text-foreground">{model?.range || "N/A"}</span>
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-lg bg-muted/40 border space-y-1.5">
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                    <ShieldCheck className="size-4 text-blue-500" />
                    Coverage Terms
                  </span>
                  <div className="text-xs space-y-1">
                    <p className="text-muted-foreground">
                      Warranty Period:{" "}
                      <strong className="text-foreground">
                        {vehicle?.warrantyPeriod || "3 Years / 100,000 km"}
                      </strong>
                    </p>
                    <p className="text-muted-foreground">
                      Activation Date:{" "}
                      <span className="font-medium text-foreground">{formattedSaleDate}</span>
                    </p>
                    <p className="text-muted-foreground">
                      Electric Motor No:{" "}
                      <span className="font-mono text-foreground">{vehicle?.motorNumber || "Factory Matched"}</span>
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-muted/20 border text-xs text-muted-foreground flex items-center gap-2">
                <Sparkles className="size-4 text-amber-500 shrink-0" />
                <span>
                  Warranty is linked to Chassis VIN <strong>{vehicle?.chassisNumber}</strong> and valid at all authorized EV service centers.
                </span>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Finance receivable: what the finance company still owes for this sale */}
        {sale.financeDetail && (
          <div className="lg:col-span-7 lg:row-start-2">
            <Card className="border-border/60 shadow-sm bg-card/60 backdrop-blur">
              <CardHeader className="pb-3 border-b border-border/40">
                <CardTitle className="text-base font-bold">Finance receivable</CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                <FinanceReceivableSummary detail={sale.financeDetail} />
              </CardContent>
            </Card>
          </div>
        )}

        {commissionWarning && (
          <div className="lg:col-span-7">
            <CommissionSyncWarningBanner warning={commissionWarning} />
          </div>
        )}

        {additionalDownPayment && (
          <div className="lg:col-span-7">
            <AdditionalDownPaymentCard data={additionalDownPayment} canRecord={canRecordDownPayment} />
          </div>
        )}

        {documents && (
          <div className="lg:col-span-7">
            <SaleDocumentsCard docs={documents} />
          </div>
        )}

        {/* Right column: the ONE RMV checklist (the same component as Received Documents -> RMV Documents) */}
        <div className="lg:col-span-5 space-y-6">
          {documents?.rmv && (
            <Card className="border-border/60 shadow-lg bg-card/80 backdrop-blur sticky top-6">
              <CardContent className="pt-5">
                <RmvChecklist
                  saleId={sale.id}
                  info={documents.rmv}
                  canManage={documents.canManage}
                  dealershipName={sale.organization.businessName}
                  vehicleLabel={
                    sale.items[0]?.vehicle
                      ? `${sale.items[0].vehicle.vehicleModel.brand} ${sale.items[0].vehicle.vehicleModel.modelName}, chassis ${sale.items[0].vehicle.chassisNumber}`
                      : undefined
                  }
                  lastNotifiedAt={sale.dmtRegistration?.lastNotifiedAt ? new Date(sale.dmtRegistration.lastNotifiedAt).toISOString() : null}
                />
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
