"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, Download, Printer, Zap } from "lucide-react"
import { PaymentMethod, FinanceStatus } from "@prisma/client"
import { Button } from "@/components/ui/button"
import { formatLKR } from "@/lib/currency"
import { extendedWarrantyPrice, saleWarrantyOptions } from "@/lib/validations/new-sale"
import { downloadDocumentPdf } from "@/lib/download-document-pdf"
import { DEFAULT_INVOICE_TERMS, type InvoiceOrganization } from "@/lib/invoice-branding"
import { brandVars, InvoiceStyles } from "@/components/sales/invoice-styles"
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

const mono = 'ui-monospace, SFMono-Regular, Consolas, "Courier New", monospace'

function Money({ value, testId, strong }: { value: number; testId?: string; strong?: boolean }) {
  return (
    <span className="iv-money" data-testid={testId} style={strong ? { fontWeight: 600 } : undefined}>
      {formatLKR(value)}
    </span>
  )
}

function SumRow({ label, value, testId, minus, sub }: { label: string; value: number; testId?: string; minus?: boolean; sub?: boolean }) {
  return (
    <div className={`iv-sum-row${sub ? " sub" : ""}`}>
      <span>{label}</span>
      <strong>
        {minus ? "− " : ""}
        <Money value={value} testId={testId} />
      </strong>
    </div>
  )
}

export function PrintableInvoice({ sale }: PrintableInvoiceProps) {
  const documentRef = React.useRef<HTMLDivElement>(null)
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
  const chargesTotal = rmvCharge + thirdPartyInsurance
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
  const balanceDue = isFinance
    ? Math.max(0, vehicleTotalPrice - downPaymentPaid - financeAmount)
    : Math.max(0, saleTotalWithParts - paidAmount)

  const totalPayable = isFinance
    ? downPaymentPaid > 0
      ? (advanceDeduction > 0 ? netDownPaymentCollected : downPaymentPaid) + chargesTotal + partsPaidByCustomer
      : sale.totalAmount + partsPaidByCustomer
    : saleTotalWithParts
  const paidNow = isFinance ? downPaymentPaid + chargesTotal + partsPaidByCustomer : paidAmount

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

  return (
    <main className="invoice-page iv-page">
      <InvoiceStyles />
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
        className="iv-sheet"
        aria-label={`Invoice ${invoiceNumber}`}
        style={brandVars(org.brandColor)}
      >
        {cancelled && (
          <div className="iv-watermark" data-testid="cancelled-watermark" aria-label="Cancelled">
            <div>CANCELLED</div>
          </div>
        )}

        {/* Header */}
        <header className="iv-header">
          <div className="iv-brand">
            {org.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="iv-logo" src={org.logoUrl} alt={`${dealerName} logo`} />
            ) : (
              <div className="iv-logo-fallback" aria-hidden="true">
                <Zap size={24} color="#ffffff" />
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <h1 className="iv-name">{dealerName}</h1>
              <div className="iv-contact">
                <div>
                  {sale.branch.name}
                  {sale.branch.location ? ` · ${sale.branch.location}` : ""}
                </div>
                {(phone || org.email) && (
                  <div>
                    {phone ? `Tel ${phone}` : ""}
                    {phone && org.email ? " · " : ""}
                    {org.email ?? ""}
                  </div>
                )}
                {(org.brNumber || org.vatNumber) && (
                  <div>
                    {org.brNumber ? `BR ${org.brNumber}` : ""}
                    {org.brNumber && org.vatNumber ? " · " : ""}
                    {org.vatNumber ? `VAT ${org.vatNumber}` : ""}
                  </div>
                )}
                {org.websiteDisplay && <div>{org.websiteDisplay}</div>}
              </div>
            </div>
          </div>

          <div className="iv-title-block">
            <h2 className="iv-title">{title}</h2>
            <p className="iv-number" style={{ fontFamily: mono }}>{invoiceNumber}</p>
            <p className="iv-meta">{formattedSaleDate}</p>
            <p className="iv-meta">Payment · {sale.paymentMethod ?? "Cash"}</p>
            <span className="iv-pill" data-testid="invoice-status-pill">
              <span className="iv-pill-dot" aria-hidden="true" />
              {status}
            </span>
          </div>
        </header>

        {/* Bill to / sale details */}
        <section className="iv-cards" aria-label="Invoice parties">
          <div className="iv-card">
            <p className="iv-label">Bill to</p>
            <h3>{sale.customer.name}</h3>
            <dl className="iv-kv" style={{ margin: 0 }}>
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
              {sale.insuranceOfficeName && (
                <>
                  <dt>Insurance office</dt>
                  <dd data-testid="invoice-insurance-office">{sale.insuranceOfficeName}</dd>
                </>
              )}
            </dl>
          </div>
          <div className="iv-card">
            <p className="iv-label">Sale details</p>
            <h3>{sale.branch.name}</h3>
            <dl className="iv-kv" style={{ margin: 0 }}>
              <dt>Sales officer</dt>
              <dd>{sale.soldBy.name || sale.soldBy.email}</dd>
              <dt>Invoice no.</dt>
              <dd style={{ fontFamily: mono }}>{invoiceNumber}</dd>
              <dt>Issue date</dt>
              <dd>{formattedSaleDate}</dd>
              {sale.branch.location && (
                <>
                  <dt>Branch</dt>
                  <dd>{sale.branch.location}</dd>
                </>
              )}
            </dl>
          </div>
        </section>

        {/* Vehicle */}
        <section className="iv-section" aria-label="Vehicle">
          <div className="iv-section-head">
            <span className="iv-label">Vehicle{sale.items.length > 1 ? `s (${sale.items.length})` : ""}</span>
            <span className="iv-label" style={{ letterSpacing: "0.08em" }}>Amounts in LKR</span>
          </div>
          <table className="iv-table" style={{ tableLayout: "fixed" }}>
            <thead>
              <tr>
                <th>Model &amp; details</th>
                <th className="r" style={{ width: "30%" }}>Unit price</th>
              </tr>
            </thead>
            <tbody>
              {sale.items.map((item) => {
                const v = item.vehicle
                const specs: Array<[string, string]> = [
                  ["Colour", v.color || "Standard"],
                  ...(v.year ? ([["Year", String(v.year)]] as Array<[string, string]>) : []),
                  ["Chassis no.", v.chassisNumber],
                  ...(v.motorNumber ? ([["Motor no.", `${v.motorNumber}${v.motorPower ? ` · ${v.motorPower}` : ""}`]] as Array<[string, string]>) : []),
                  ...(v.batterySerialNumber ? ([["Battery serial", v.batterySerialNumber]] as Array<[string, string]>) : []),
                  ...(v.unitGrnNumber || v.grn?.grnNumber ? ([["GRN no.", (v.unitGrnNumber || v.grn?.grnNumber) as string]] as Array<[string, string]>) : []),
                ]
                return (
                  <tr key={item.id}>
                    <td>
                      <div className="iv-vehicle-name">
                        {v.vehicleModel.brand} {v.vehicleModel.modelName}
                      </div>
                      <div className="iv-specs">
                        {specs.map(([k, val]) => (
                          <div key={k} style={{ overflowWrap: "anywhere" }}>
                            <span className="k">{k} · </span>
                            <span style={{ fontFamily: k === "Chassis no." || k === "Battery serial" || k === "Motor no." ? mono : undefined, fontSize: k === "GRN no." ? "10px" : undefined }}>
                              {val}
                            </span>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="r" style={{ fontWeight: 600, fontSize: "14px" }}>
                      <Money value={item.price} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {free.length > 0 && (
            <div className="iv-chips" data-testid="invoice-free-items">
              <span className="iv-label" style={{ marginRight: "2px" }}>Complimentary</span>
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
              <span className="iv-label">Parts &amp; accessories</span>
            </div>
            <table className="iv-table" style={{ tableLayout: "fixed" }}>
              <thead>
                <tr>
                  <th style={{ width: "15%" }}>SKU</th>
                  <th>Item</th>
                  <th className="c" style={{ width: "7%" }}>Qty</th>
                  <th className="r" style={{ width: "15%" }}>Unit price</th>
                  <th className="r" style={{ width: "12%" }}>Discount</th>
                  <th className="r" style={{ width: "16%" }}>Line total</th>
                </tr>
              </thead>
              <tbody>
                {partLines.map((line) => (
                  <tr key={line.id}>
                    <td style={{ fontFamily: mono, fontSize: "10.5px", overflowWrap: "anywhere" }}>{line.sku}</td>
                    <td>{line.itemName}</td>
                    <td className="c">{line.quantity}</td>
                    <td className="r"><Money value={line.unitPrice} /></td>
                    <td className="r">{line.discount > 0 ? <Money value={line.discount} /> : "–"}</td>
                    <td className="r" style={{ fontWeight: 600 }}><Money value={line.lineTotal} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ textAlign: "right", marginTop: "6px", fontSize: "12px" }}>
              <span className="iv-muted">Parts &amp; accessories total </span>
              <strong data-testid="invoice-parts-total"><Money value={partLines.reduce((sum, l) => sum + l.lineTotal, 0)} /></strong>
            </div>
          </section>
        )}

        {/* Totals, settlement, warranty, terms, signatures: never split across pages */}
        <div className="iv-bottom">
          <div className="iv-bottom-grid">
            <div>
              <p className="iv-label">Payment settlement</p>
              <div style={{ marginTop: "6px", fontSize: "11.5px" }}>
                {isFinance ? (
                  <dl className="iv-kv" style={{ margin: 0, gridTemplateColumns: "120px 1fr" }}>
                    <dt>Type</dt>
                    <dd>Finance sale</dd>
                    <dt>Finance company</dt>
                    <dd>{financeCompanyName}</dd>
                    {sale.financeOfficeName && (
                      <>
                        <dt>Office</dt>
                        <dd data-testid="invoice-finance-office">{sale.financeOfficeName}</dd>
                      </>
                    )}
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
                ) : (
                  payments.length === 0 && <div>{sale.paymentMethod || "Cash"}</div>
                )}
                {payments.length > 0 && (
                  <div style={{ marginTop: "6px" }}>
                    {payments.map((p) => (
                      <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: "8px", color: "#4b5563" }}>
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
              </div>

              <p className="iv-label" style={{ marginTop: "14px" }}>Warranty</p>
              <div style={{ marginTop: "4px", fontSize: "11.5px" }}>
                <div style={{ fontWeight: 600 }}>{sale.warrantyOption || "Standard manufacturer warranty"}</div>
                {sale.items[0]?.vehicle.warrantyPeriod && (
                  <div className="iv-muted">Vehicle warranty: {sale.items[0].vehicle.warrantyPeriod}</div>
                )}
                {(sale.freeServices ?? 0) > 0 && <div className="iv-muted">Free services included: {sale.freeServices}</div>}
              </div>
            </div>

            <div>
              <div className="iv-sum">
                <SumRow label="Vehicle price" value={itemSubtotal} />
                {warrantyCharge > 0 && <SumRow label="Extended warranty" value={warrantyCharge} />}
                {additionalCharges > 0 && <SumRow label="Additional charges" value={additionalCharges} />}
                {partsTotal > 0 && <SumRow label="Parts & accessories" value={partsTotal} testId="invoice-parts-line-total" />}
                {rmvCharge > 0 && <SumRow label="RMV charges" value={rmvCharge} testId="invoice-rmv-charge" />}
                {thirdPartyInsurance > 0 && (
                  <SumRow label="Third-party insurance" value={thirdPartyInsurance} testId="invoice-third-party-insurance" />
                )}
                <SumRow label="Grand total" value={grandTotal} testId="invoice-grand-total" sub />
                {discount > 0 && <SumRow label="Discount" value={discount} minus />}
                {advanceDeduction > 0 && <SumRow label="Advance deducted" value={advanceDeduction} minus />}
                {isFinance && <SumRow label={`Finance amount${partsTotal > 0 ? " (bike only)" : ""}`} value={financeAmount} minus />}
              </div>
              <div className="iv-total">
                <span className="iv-label" style={{ color: "#111827" }}>
                  {isFinance ? "Customer payable" : "Total payable"}
                </span>
                <span className="amt iv-money">{formatLKR(totalPayable)}</span>
              </div>
              <div className="iv-sum-row" style={{ marginTop: "6px", padding: "3px 12px" }}>
                <span>{isFinance ? "Paid now (down payment)" : "Paid now"}</span>
                <strong><Money value={paidNow} /></strong>
              </div>
              <div className={`iv-balance${balanceDue > 0 ? " due" : ""}`}>
                <span>Balance due</span>
                <span className="iv-money" data-testid="invoice-balance-due">{formatLKR(balanceDue)}</span>
              </div>
            </div>
          </div>

          <p className="iv-terms">
            <strong style={{ color: "#4b5563" }}>Terms &amp; conditions. </strong>
            {terms}
          </p>

          <section className="iv-sign" aria-label="Acknowledgements">
            <div>
              <div className="line" />
              <div className="who">Customer signature</div>
              <div className="sub">{sale.customer.name} · Date: ____ / ____ / ________</div>
            </div>
            <div>
              <div className="line" />
              <div className="who">Authorized signature</div>
              <div className="sub">{sale.soldBy.name || sale.soldBy.email} · {sale.branch.name}</div>
            </div>
          </section>

          <p className="iv-muted" style={{ textAlign: "center", marginTop: "14px", fontSize: "12px" }}>
            Thank you for choosing {org.businessName}.
          </p>
        </div>

        <footer className="iv-footer">
          <span>
            {invoiceNumber} · Sale ref {sale.id.slice(0, 8)}
          </span>
          <span>Powered by Code GN</span>
        </footer>
      </article>
    </main>
  )
}
