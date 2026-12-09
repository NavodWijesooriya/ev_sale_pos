"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, Download, Printer } from "lucide-react"
import { PaymentMethod, FinanceStatus } from "@prisma/client"
import { Button } from "@/components/ui/button"
import { formatLKR } from "@/lib/currency"
import { extendedWarrantyPrice, saleWarrantyOptions } from "@/lib/validations/new-sale"
import { downloadDocumentPdf } from "@/lib/download-document-pdf"
import { DEFAULT_INVOICE_TERMS, type InvoiceOrganization } from "@/lib/invoice-branding"
import { brandVars, InvoiceStyles, LetterheadBottom, LetterheadFrame, LetterheadTop, letterheadColors, useA4PrintFit } from "@/components/sales/invoice-styles"
import { toast } from "sonner"
import type { PartInvoiceLine } from "@/lib/parts-sale"

export interface InvoiceSaleData {
  id: string
  saleDate: Date | string
  totalAmount: number
  discount?: number
  additionalCharges?: number
  /** RMV charge and third-party insurance saved with the sale (0 on sales made before these charges existed). */
  rmvCharge?: number | null
  thirdPartyInsurance?: number | null
  /** Full insurance policy premium paid by the customer (0 / missing on older sales). */
  insurancePremium?: number | null
  /** NONE / THIRD_PARTY / FULL_DEALER, or CUSTOMER_OWN when the customer arranged their own policy. */
  insuranceType?: string | null
  insurancePolicyNo?: string | null
  insuranceCompany?: { name: string } | null
  tinNumber?: string | null
  /** Names of the free items given with the sale (saved as they were). */
  freeItems?: string[] | null
  freeServices?: number | null
  /** Spare parts & accessories sold on this invoice (empty on a plain bike invoice). */
  partLines?: PartInvoiceLine[]
  partsTotal?: number | null
  /** Offices of the finance / insurance company chosen on the sale (names as saved). */
  financeOfficeName?: string | null
  insuranceOfficeName?: string | null
  warrantyOption?: string | null
  advancePayment?: { amount: number } | null
  advanceDeducted?: number | null
  paymentMethod: PaymentMethod | string | null
  paymentType?: string | null
  financeAmount?: number | null
  downPayment?: number | null
  /** Extra down payment owed / paid after a lower Delivery Order (the finance amount above is then the DO amount). */
  additionalDownPaymentDue?: number | null
  additionalDownPaymentPaid?: number | null
  originalFinanceAmount?: number | null
  financeCompany?: { id: string; name: string } | null
  status: string
  /** Set when the sale was cancelled: the invoice then prints a CANCELLED watermark. */
  cancelledAt?: Date | string | null
  cancelType?: string | null
  cancelReason?: string | null
  organization: InvoiceOrganization
  branch: { id: string; name: string; location?: string | null; contactNumber?: string | null }
  customer: {
    id: string
    name: string
    phone: string
    nic?: string | null
    email?: string | null
    address?: string | null
  }
  soldBy: { id: string; name?: string | null; email: string; role: string }
  items: Array<{
    id: string
    price: number
    vehicle: {
      id: string
      chassisNumber: string
      unitGrnNumber?: string | null
      motorNumber?: string | null
      motorPower?: string | null
      batterySerialNumber?: string | null
      warrantyPeriod?: string | null
      color?: string | null
      year?: number | null
      vehicleModel: {
        brand: string
        modelName: string
        batteryCapacity?: string | null
        range?: string | null
      }
      grn?: { grnNumber: string } | null
    }
  }>
  financeDetail?: {
    id: string
    financeCompany: string
    totalFinanceAmount: number
    downPaymentPaid: number
    dealerCommission?: number | null
    status: FinanceStatus
    receivedAmount?: number | null
    balanceAmount?: number | null
  } | null
  /** Payments recorded on the sale (method and reference such as a cheque number). Older sales may have none. */
  payments?: Array<{
    id: string
    amount: number
    paymentMethod?: string | null
    chequeNumber?: string | null
    bankName?: string | null
  }> | null
  deliveryOrder?: { doNumber?: string | null } | null
}

interface PrintableInvoiceProps {
  sale: InvoiceSaleData
}



function Money({ value, testId, strong }: { value: number; testId?: string; strong?: boolean }) {
  return (
    <span className="iv-money" data-testid={testId} style={strong ? { fontWeight: 600 } : undefined}>
      {formatLKR(value)}
    </span>
  )
}

function TRow({ label, value, testId, minus, sub }: { label: string; value: number; testId?: string; minus?: boolean; sub?: boolean }) {
  return (
    <div className={`iv-t-row${minus ? " minus" : ""}${sub ? " sub" : ""}`}>
      <span>{label}</span>
      <b>
        {minus ? "− " : ""}
        <Money value={value} testId={testId} />
      </b>
    </div>
  )
}

export function PrintableInvoice({ sale }: PrintableInvoiceProps) {
  const documentRef = React.useRef<HTMLDivElement>(null)
  useA4PrintFit(documentRef)
  const [isDownloading, setIsDownloading] = React.useState(false)
  const org = sale.organization

  const invoiceNumber = `INV-${sale.id.slice(0, 8).toUpperCase()}`
  const formattedSaleDate = new Date(sale.saleDate).toLocaleDateString("en-LK", { year: "numeric", month: "short", day: "numeric" })
  const itemSubtotal = sale.items.reduce((sum, item) => sum + item.price, 0)
  const discount = sale.discount ?? 0
  const additionalCharges = sale.additionalCharges ?? 0
  const warrantyCharge = sale.warrantyOption === saleWarrantyOptions[1] ? extendedWarrantyPrice : 0
  const isFinance =
    sale.paymentType === "FINANCE" ||
    sale.paymentMethod === PaymentMethod.Finance ||
    sale.paymentMethod === "Finance" ||
    sale.paymentMethod === "Leasing" ||
    sale.paymentMethod === PaymentMethod.SplitPayment ||
    Boolean(sale.financeCompany) ||
    Boolean(sale.financeDetail) ||
    Boolean(sale.financeAmount && sale.financeAmount > 0)
  const financeCompanyName = sale.financeCompany?.name || sale.financeDetail?.financeCompany || "Finance company"

  const vehicleTotalPrice = itemSubtotal + warrantyCharge + additionalCharges
  const rmvCharge = sale.rmvCharge ?? 0
  const thirdPartyInsurance = sale.thirdPartyInsurance ?? 0
  const insurancePremium = sale.insurancePremium ?? 0
  const chargesTotal = rmvCharge + thirdPartyInsurance + insurancePremium
  // Spare parts & accessories are sold on the same invoice but are never part of the bike price. A plain bike invoice
  // has none, and then every figure below is exactly as before.
  const partLines = sale.partLines ?? []
  const partsTotal = partLines.length > 0 ? (sale.partsTotal ?? 0) : 0
  const partsPaidByCustomer = partsTotal
  const grandTotal = vehicleTotalPrice + chargesTotal + partsTotal
  const saleTotalWithParts = sale.totalAmount + partsTotal
  const financeAmount = sale.financeAmount || sale.financeDetail?.totalFinanceAmount || 0
  const additionalDue = sale.additionalDownPaymentDue ?? 0
  const additionalPaid = sale.additionalDownPaymentPaid ?? 0
  const additionalBalance = Math.max(0, additionalDue - additionalPaid)
  const downPaymentPaid = (sale.downPayment || sale.financeDetail?.downPaymentPaid || 0) + additionalPaid
  const advanceDeduction =
    sale.advanceDeducted != null && sale.advanceDeducted > 0
      ? sale.advanceDeducted
      : sale.advancePayment && sale.advancePayment.amount > 0
        ? sale.advancePayment.amount
        : 0
  const netDownPaymentCollected = isFinance ? Math.max(0, downPaymentPaid - advanceDeduction) : 0
  const recordedPaidAmount = isFinance
    ? downPaymentPaid +
      (sale.financeDetail?.receivedAmount ?? (sale.financeDetail?.status === FinanceStatus.Received ? financeAmount : 0))
    : ["paid", "completed"].includes(sale.status.toLowerCase())
      ? saleTotalWithParts
      : 0
  const paidAmount = isFinance ? downPaymentPaid : Math.min(saleTotalWithParts, recordedPaidAmount)
  // Extended warranty is paid by the customer at the POS, never financed. Older finance sales were financed on
  // bike + warranty (down + finance above the bike price): for those the warranty stays inside the finance split.
  const warrantyPaidAtPos = isFinance && warrantyCharge > 0 && downPaymentPaid + financeAmount <= itemSubtotal + additionalCharges + 1
  const warrantyNow = warrantyPaidAtPos ? warrantyCharge : 0
  const balanceDue = isFinance
    ? Math.max(0, vehicleTotalPrice - warrantyNow - downPaymentPaid - financeAmount)
    : Math.max(0, saleTotalWithParts - paidAmount)

  const totalPayable = isFinance
    ? downPaymentPaid > 0
      ? (advanceDeduction > 0 ? netDownPaymentCollected : downPaymentPaid) + warrantyNow + chargesTotal + partsPaidByCustomer
      : sale.totalAmount + partsPaidByCustomer
    : saleTotalWithParts
  const paidNow = isFinance ? downPaymentPaid + warrantyNow + chargesTotal + partsPaidByCustomer : paidAmount

  const cancelled = sale.status === "CANCELLED"
  const isTaxInvoice = Boolean(org.vatNumber?.trim())
  const title = isTaxInvoice ? "TAX INVOICE" : "INVOICE"
  const status = cancelled ? "Cancelled" : isFinance ? "Finance" : balanceDue > 0 ? "Partly paid" : "Paid"
  const dealerName = org.legalName?.trim() || org.businessName
  const phone = sale.branch.contactNumber || org.phone
  const free = sale.freeItems ?? []
  const terms = org.invoiceTerms?.trim() || DEFAULT_INVOICE_TERMS
  const payments = (sale.payments ?? []).filter((p) => p.amount > 0)
  const doNumber = sale.deliveryOrder?.doNumber

  const hasDeductions = discount > 0 || advanceDeduction > 0 || isFinance
  const phones = [org.phone || phone, org.phone2].filter((p, i, arr): p is string => Boolean(p) && arr.indexOf(p) === i)
  const handlePrint = () => window.print()

  const handleDownloadPdf = async () => {
    if (!documentRef.current) {
      toast.error("Unable to find the invoice to download.")
      return
    }
    setIsDownloading(true)
    try {
      await downloadDocumentPdf(documentRef.current, `invoice-${invoiceNumber}`, { paginate: true })
    } catch (error) {
      console.error("Failed to download invoice PDF.", error)
      toast.error("Failed to download the invoice PDF. Please try again.")
    } finally {
      setIsDownloading(false)
    }
  }

  const heroMeta: Array<[string, string | null | undefined]> = [
    ["Issue date", formattedSaleDate],
    ["Payment", isFinance ? financeCompanyName : String(sale.paymentMethod ?? "Cash")],
    ["Sales officer", sale.soldBy.name || sale.soldBy.email],
    ["Branch", sale.branch.name],
  ]
  const first = sale.items[0]?.vehicle
  const insuranceLabel =
    sale.insuranceType === "CUSTOMER_OWN"
      ? `Customer's own${sale.insurancePolicyNo ? ` · Policy ${sale.insurancePolicyNo}` : ""}`
      : sale.insuranceType === "FULL_DEALER" || insurancePremium > 0
        ? "Full insurance"
        : sale.insuranceType === "THIRD_PARTY" || thirdPartyInsurance > 0
          ? "Third-party"
          : null
  // Information only: the customer pays every premium straight to the insurer, so no amount is shown in the totals.
  // Older sales that saved an insurance amount inside the total keep their own line (and no note).
  const insuranceNote =
    insurancePremium > 0 || thirdPartyInsurance > 0
      ? null
      : sale.insuranceType === "THIRD_PARTY" || sale.insuranceType === "FULL_DEALER"
        ? `${sale.insuranceType === "THIRD_PARTY" ? "Third-party" : "Full"} insurance: ${sale.insuranceCompany?.name ?? "insurance company"}${sale.insurancePolicyNo ? ` · policy ${sale.insurancePolicyNo}` : ""} · premium paid directly to the insurer`
        : sale.insuranceType === "CUSTOMER_OWN"
          ? `Customer's own insurance${sale.insurancePolicyNo ? ` (policy ${sale.insurancePolicyNo})` : ""}`
          : null

  return (
    <main className="invoice-page iv-page">
      <InvoiceStyles primary={letterheadColors(org).primary} />
      <nav
        className="invoice-toolbar iv-toolbar"
        aria-label="Invoice actions"
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px", width: "100%", maxWidth: "210mm", margin: "0 auto 20px" }}
      >
        <Link href="/dashboard/sales">
          <Button variant="ghost" size="sm" className="gap-2" style={{ backgroundColor: "transparent", color: "#374151" }}>
            <ArrowLeft className="size-4" />
            Back to Sales
          </Button>
        </Link>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
          <span style={{ color: "#6b7280", fontSize: "12px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Status: {sale.status}
          </span>
          <Button onClick={handlePrint} className="gap-2" style={{ backgroundColor: "#111827", color: "#ffffff" }}>
            <Printer className="size-4" />
            Print Invoice
          </Button>
          <Button
            onClick={handleDownloadPdf}
            disabled={isDownloading}
            variant="outline"
            className="gap-2"
            style={{ backgroundColor: "#ffffff", color: "#111827", borderColor: "#d1d5db" }}
          >
            <Download className="size-4" />
            {isDownloading ? "Preparing PDF..." : "Download PDF"}
          </Button>
        </div>
      </nav>

      <article
        ref={documentRef}
        data-pdf-document="invoice-modern"
        className="iv-sheet iv-a4"
        aria-label={`Invoice ${invoiceNumber}`}
        style={brandVars(org)}
      >
        {cancelled && (
          <div className="iv-watermark" data-testid="cancelled-watermark" aria-label="Cancelled">
            <div>CANCELLED</div>
          </div>
        )}

        <LetterheadFrame
          top={
            <LetterheadTop
              org={org}
              dealerName={dealerName}
              title={title}
              number={invoiceNumber}
              status={status}
              addressLine={org.address || [sale.branch.location].filter(Boolean).join(" · ")}
              phones={phones}
            />
          }
          bottom={<LetterheadBottom org={org} />}
        >
        <div className="iv-body">
          <div className="iv-meta">
            {heroMeta
              .filter(([, value]) => Boolean(value))
              .map(([label, value]) => (
                <div key={label}>
                  {label}
                  <b>{value}</b>
                </div>
              ))}
          </div>

          {/* Bill to / delivery & registration */}
          <section className="iv-cards" aria-label="Invoice parties">
            <div className="iv-card">
              <p className="iv-label">Bill to</p>
              <h3>{sale.customer.name}</h3>
              <dl className="iv-kv">
                <dt>Phone</dt>
                <dd>{sale.customer.phone}</dd>
                {sale.customer.nic && (
                  <>
                    <dt>NIC / Passport</dt>
                    <dd>{sale.customer.nic}</dd>
                  </>
                )}
                {sale.tinNumber && (
                  <>
                    <dt>TIN</dt>
                    <dd data-testid="invoice-tin">{sale.tinNumber}</dd>
                  </>
                )}
                {sale.customer.address && (
                  <>
                    <dt>Address</dt>
                    <dd>{sale.customer.address}</dd>
                  </>
                )}
                {sale.customer.email && (
                  <>
                    <dt>Email</dt>
                    <dd>{sale.customer.email}</dd>
                  </>
                )}
              </dl>
            </div>
            <div className="iv-card gold">
              <p className="iv-label">Delivery &amp; registration</p>
              <h3>
                {first ? `${first.vehicleModel.brand} ${first.vehicleModel.modelName}${first.color ? ` · ${first.color}` : ""}` : "Vehicle"}
              </h3>
              <dl className="iv-kv">
                <dt>Warranty</dt>
                <dd>
                  {sale.warrantyOption || "Standard manufacturer warranty"}
                  {first?.warrantyPeriod ? ` · ${first.warrantyPeriod}` : ""}
                </dd>
                {(sale.freeServices ?? 0) > 0 && (
                  <>
                    <dt>Free services</dt>
                    <dd>{sale.freeServices} visits</dd>
                  </>
                )}
                {rmvCharge > 0 && (
                  <>
                    <dt>RMV</dt>
                    <dd>Handled by dealer</dd>
                  </>
                )}
                {insuranceLabel && (
                  <>
                    <dt>Insurance</dt>
                    <dd>{insuranceLabel}</dd>
                  </>
                )}
                {sale.insuranceOfficeName && (
                  <>
                    <dt>Insurance office</dt>
                    <dd data-testid="invoice-insurance-office">{sale.insuranceOfficeName}</dd>
                  </>
                )}
                {isFinance && sale.financeOfficeName && (
                  <>
                    <dt>Finance office</dt>
                    <dd data-testid="invoice-finance-office">{sale.financeOfficeName}</dd>
                  </>
                )}
              </dl>
            </div>
          </section>

          {/* Vehicle(s) */}
          <section className="iv-section" aria-label="Vehicle">
            <div className="iv-section-head">
              <span className="iv-label">Vehicle{sale.items.length > 1 ? `s (${sale.items.length})` : ""}</span>
              <span className="iv-label">Amounts in LKR</span>
            </div>
            {sale.items.map((item) => {
              const v = item.vehicle
              const grn = v.unitGrnNumber || v.grn?.grnNumber
              const specs: Array<[string, string, boolean]> = [
                ["Colour", v.color || "Standard", false],
                ...(v.year ? ([["Year", String(v.year), false]] as Array<[string, string, boolean]>) : []),
                ...(grn ? ([["GRN no.", grn, true]] as Array<[string, string, boolean]>) : []),
                ["Chassis no.", v.chassisNumber, true],
                ...(v.motorNumber ? ([[`Motor no.${v.motorPower ? ` · ${v.motorPower}` : ""}`, v.motorNumber, true]] as Array<[string, string, boolean]>) : []),
                ...(v.batterySerialNumber ? ([["Battery serial", v.batterySerialNumber, true]] as Array<[string, string, boolean]>) : []),
              ]
              return (
                <div key={item.id} className="iv-vehicle" style={{ marginBottom: sale.items.length > 1 ? "8px" : 0 }}>
                  <div className="iv-v-top">
                    <h2>
                      {v.vehicleModel.brand} {v.vehicleModel.modelName}
                    </h2>
                    <div className="price iv-money">{formatLKR(item.price)}</div>
                  </div>
                  <div className="iv-specs">
                    {specs.map(([k, val, isMono]) => (
                      <div key={k} className="iv-spec">
                        <span>{k}</span>
                        <b className={isMono ? "iv-mono" : undefined}>{val}</b>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
            {free.length > 0 && (
              <div className="iv-chips" data-testid="invoice-free-items">
                <span className="iv-label" style={{ marginRight: "4px" }}>Complimentary</span>
                {free.map((name) => (
                  <span key={name} className="iv-chip">
                    {name}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Parts & accessories (sold parts only) */}
          {partLines.length > 0 && (
            <section className="iv-section" aria-label="Parts and accessories" data-testid="invoice-parts-section">
              <div className="iv-section-head">
                <span className="iv-label">Spare parts &amp; accessories</span>
              </div>
              <table className="iv-table" style={{ tableLayout: "fixed" }}>
                <thead>
                  <tr>
                    <th style={{ width: "15%" }}>SKU</th>
                    <th>Item</th>
                    <th className="r" style={{ width: "7%" }}>Qty</th>
                    <th className="r" style={{ width: "16%" }}>Unit price</th>
                    <th className="r" style={{ width: "13%" }}>Discount</th>
                    <th className="r" style={{ width: "16%" }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {partLines.map((line) => (
                    <tr key={line.id}>
                      <td className="iv-mono iv-muted" style={{ fontSize: "10.5px", overflowWrap: "anywhere" }}>{line.sku}</td>
                      <td>{line.itemName}</td>
                      <td className="r">{line.quantity}</td>
                      <td className="r"><Money value={line.unitPrice} /></td>
                      <td className="r">{line.discount > 0 ? <Money value={line.discount} /> : "—"}</td>
                      <td className="r"><Money value={line.lineTotal} strong /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <span hidden data-testid="invoice-parts-total">{formatLKR(partLines.reduce((sum, l) => sum + l.lineTotal, 0))}</span>
            </section>
          )}

          {/* Settlement, totals, signatures, terms: never split across pages */}
          <div className="iv-bottom">
            <div className="iv-bottom-grid">
              <div>
                <div className="iv-info">
                  <p className="iv-label">Payment settlement</p>
                  {isFinance ? (
                    <dl className="iv-kv" style={{ marginTop: "6px", gridTemplateColumns: "118px 1fr" }}>
                      <dt>Type</dt>
                      <dd>Finance sale</dd>
                      <dt>Finance company</dt>
                      <dd>{financeCompanyName}</dd>
                      {doNumber && (
                        <>
                          <dt>DO no.</dt>
                          <dd>{doNumber}</dd>
                        </>
                      )}
                      <dt>Finance amount</dt>
                      <dd><Money value={financeAmount} /></dd>
                      <dt>Down payment</dt>
                      <dd><Money value={downPaymentPaid} /></dd>
                      {additionalDue > 0 && (
                        <>
                          <dt>Additional down payment{additionalBalance > 0 ? " due" : " (paid)"}</dt>
                          <dd data-testid="invoice-additional-down-payment">
                            <Money value={additionalBalance > 0 ? additionalBalance : additionalDue} />
                          </dd>
                        </>
                      )}
                      {sale.financeDetail && sale.financeDetail.balanceAmount != null && (
                        <>
                          <dt>Finance balance owed</dt>
                          <dd>
                            <Money value={sale.financeDetail.balanceAmount} /> ({sale.financeDetail.status})
                          </dd>
                        </>
                      )}
                    </dl>
                  ) : payments.length === 0 ? (
                    <p>
                      {sale.paymentMethod || "Cash"} · <Money value={paidNow} />
                    </p>
                  ) : null}
                  {payments.length > 0 && (
                    <div style={{ marginTop: "6px", fontSize: "11.5px" }}>
                      {payments.map((p) => (
                        <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: "8px", color: "#334155" }}>
                          <span>
                            {p.paymentMethod ?? "Payment"}
                            {p.chequeNumber ? ` · Ref ${p.chequeNumber}` : ""}
                            {p.bankName ? ` · ${p.bankName}` : ""}
                          </span>
                          <Money value={p.amount} />
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="small">Received by {sale.soldBy.name || sale.soldBy.email} on {formattedSaleDate}</p>
                  {insuranceNote && (
                    <p className="small" data-testid="invoice-insurance-note" style={{ marginTop: "3px" }}>
                      {insuranceNote}
                    </p>
                  )}
                </div>
              </div>

              <div className="iv-totals">
                <div className="iv-t-rows">
                  <TRow label="Vehicle price" value={itemSubtotal} />
                  {warrantyCharge > 0 && <TRow label="Extended warranty" value={warrantyCharge} />}
                  {additionalCharges > 0 && <TRow label="Additional charges" value={additionalCharges} />}
                  {partsTotal > 0 && <TRow label="Parts & accessories" value={partsTotal} testId="invoice-parts-line-total" />}
                  {rmvCharge > 0 && <TRow label="RMV charges" value={rmvCharge} testId="invoice-rmv-charge" />}
                  {thirdPartyInsurance > 0 && <TRow label="Third-party insurance" value={thirdPartyInsurance} testId="invoice-third-party-insurance" />}
                  {insurancePremium > 0 && <TRow label="Full insurance premium" value={insurancePremium} testId="invoice-insurance-premium" />}
                  {hasDeductions && <TRow label="Grand total" value={grandTotal} testId="invoice-grand-total" sub />}
                  {discount > 0 && <TRow label="Discount" value={discount} minus />}
                  {advanceDeduction > 0 && <TRow label="Advance deducted" value={advanceDeduction} minus />}
                  {isFinance && <TRow label={`Finance amount${partsTotal > 0 ? " (bike only)" : ""}`} value={financeAmount} minus />}
                  {isFinance && doNumber && (
                    <div className="iv-t-row">
                      <span>DO no.</span>
                      <b>{doNumber}</b>
                    </div>
                  )}
                </div>
                <div className="iv-grand">
                  <span>{isFinance ? "Customer payable" : hasDeductions ? "Total payable" : "Grand total"}</span>
                  <b data-testid={hasDeductions ? undefined : "invoice-grand-total"}>{formatLKR(totalPayable)}</b>
                </div>
                <div className="iv-paid">
                  <span>{isFinance ? "Paid now (down payment)" : "Paid now"}</span>
                  <b className="iv-money">{formatLKR(paidNow)}</b>
                </div>
                <div className={`iv-due${balanceDue > 0 ? " owing" : ""}`}>
                  <span>Balance due</span>
                  <span className="iv-money" data-testid="invoice-balance-due">{formatLKR(balanceDue)}</span>
                </div>
              </div>
            </div>

            <section className="iv-sign" aria-label="Acknowledgements">
              <div>
                Customer signature · Date: ____ / ____ / ______
                <b>{sale.customer.name}</b>
              </div>
              <div>
                Authorized signature
                <b>
                  {dealerName} · {sale.soldBy.name || sale.soldBy.email}
                </b>
              </div>
            </section>

            <p className="iv-terms">{terms}</p>
            <p className="iv-thanks">
              Thank you for choosing {org.businessName}! <span>⚡</span>
            </p>
          </div>
        </div>
        </LetterheadFrame>
      </article>
    </main>
  )
}
