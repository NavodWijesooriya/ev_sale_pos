"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, Download, Printer } from "lucide-react"
import { PaymentMethod, FinanceStatus } from "@prisma/client"
import { Button } from "@/components/ui/button"
import { extendedWarrantyPrice, saleWarrantyOptions } from "@/lib/validations/new-sale"
import { downloadDocumentPdf } from "@/lib/download-document-pdf"
import { invoiceTermLines, type InvoiceOrganization } from "@/lib/invoice-branding"
import { ClassicInvoiceStyles, useClassicPrintFit } from "@/components/sales/classic-invoice-styles"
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
  financeCompany?: { id: string; name: string; headOfficeAddress?: string | null; contactNo?: string | null } | null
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

/** Whole rupees with thousands separators (the column / row titles say LKR). */
function num(value: number): string {
  return new Intl.NumberFormat("en-LK", { maximumFractionDigits: 0 }).format(Math.round(value))
}

function Field({ label, children, testId }: { label: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="field">
      <span>{label}</span>
      <b data-testid={testId}>{children}</b>
    </div>
  )
}

interface PurchasedRow {
  key: string
  name: string
  sku?: string
  qty: number
  unit: number
  discount: number
  amount: number
  testId?: string
}

export function PrintableInvoice({ sale }: PrintableInvoiceProps) {
  const documentRef = React.useRef<HTMLDivElement>(null)
  useClassicPrintFit(documentRef)
  const [isDownloading, setIsDownloading] = React.useState(false)
  const org = sale.organization

  const invoiceNumber = `INV-${sale.id.slice(0, 8).toUpperCase()}`
  const formattedSaleDate = new Date(sale.saleDate).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Colombo",
  })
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
  // Spare parts & accessories are sold on the same invoice but are never part of the bike price.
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
  const paidNow = isFinance ? downPaymentPaid + warrantyNow + chargesTotal + partsPaidByCustomer : paidAmount

  const cancelled = sale.status === "CANCELLED"
  const isTaxInvoice = Boolean(org.vatNumber?.trim())
  const title = isTaxInvoice ? "TAX INVOICE" : "INVOICE"
  const dealerName = org.legalName?.trim() || org.businessName
  const phones = [org.phone || sale.branch.contactNumber, org.phone2].filter((p, i, arr): p is string => Boolean(p) && arr.indexOf(p) === i)
  const free = (sale.freeItems ?? []).filter(Boolean)
  const freeServices = sale.freeServices ?? 0
  const address = org.address || sale.branch.location
  const termLines = invoiceTermLines(org.invoiceTerms, dealerName)

  // Everything that is sold besides the motorcycle itself.
  const purchased: PurchasedRow[] = [
    ...partLines.map((line) => ({
      key: line.id,
      name: line.itemName,
      sku: line.sku,
      qty: line.quantity,
      unit: line.unitPrice,
      discount: line.discount,
      amount: line.lineTotal,
    })),
    ...(additionalCharges > 0 ? [{ key: "additional", name: "Additional charges", qty: 1, unit: additionalCharges, discount: 0, amount: additionalCharges }] : []),
    ...(warrantyCharge > 0 ? [{ key: "warranty", name: "Extended warranty", qty: 1, unit: warrantyCharge, discount: 0, amount: warrantyCharge }] : []),
    ...(rmvCharge > 0 ? [{ key: "rmv", name: "RMV registration charge", qty: 1, unit: rmvCharge, discount: 0, amount: rmvCharge, testId: "invoice-rmv-charge" }] : []),
    ...(thirdPartyInsurance > 0
      ? [{ key: "tpi", name: "Third-party insurance", qty: 1, unit: thirdPartyInsurance, discount: 0, amount: thirdPartyInsurance, testId: "invoice-third-party-insurance" }]
      : []),
    ...(insurancePremium > 0
      ? [{ key: "premium", name: "Full insurance premium", qty: 1, unit: insurancePremium, discount: 0, amount: insurancePremium, testId: "invoice-insurance-premium" }]
      : []),
  ]
  const purchasedTotal = grandTotal - itemSubtotal
  const showDiscountColumn = purchased.some((row) => row.discount > 0)

  // Information only: the customer pays every premium straight to the insurer, so no amount is shown in the totals.
  // Older sales that saved an insurance amount inside the total keep their own row (and no note).
  const insuranceNote =
    insurancePremium > 0 || thirdPartyInsurance > 0
      ? null
      : sale.insuranceType === "THIRD_PARTY" || sale.insuranceType === "FULL_DEALER"
        ? `${sale.insuranceType === "THIRD_PARTY" ? "Third-party" : "Full"} insurance arranged with ${sale.insuranceCompany?.name ?? "the insurance company"}${sale.insurancePolicyNo ? ` (policy ${sale.insurancePolicyNo})` : ""} — premium paid directly to the insurer.`
        : sale.insuranceType === "CUSTOMER_OWN"
          ? `Customer's own insurance${sale.insurancePolicyNo ? ` (policy ${sale.insurancePolicyNo})` : ""}.`
          : null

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

  const single = sale.items.length === 1
  const vehicleColumns = isFinance ? 8 : 6

  return (
    <main className="invoice-page cl-page">
      <ClassicInvoiceStyles />
      <nav className="invoice-toolbar cl-toolbar" aria-label="Invoice actions">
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

      <article ref={documentRef} data-pdf-document="invoice-classic" className="cl" aria-label={`Invoice ${invoiceNumber}`}>
        {cancelled && (
          <div className="cl-watermark" data-testid="cancelled-watermark" aria-label="Cancelled">
            <div>CANCELLED</div>
          </div>
        )}

        <div className="top">
          {org.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={org.logoUrl} alt={dealerName} />
          ) : (
            <div className="dealer">{dealerName}</div>
          )}
          <div className="addr">
            <b>{dealerName}</b>
            {address && (
              <>
                <br />
                {address}
              </>
            )}
            {phones.length > 0 && (
              <>
                <br />
                <b>Tel:</b> {phones.join(" / ")}
              </>
            )}
            {org.websiteDisplay && (
              <>
                <br />
                <b>Web:</b> {org.websiteDisplay}
              </>
            )}
            {org.brNumber && (
              <>
                <br />
                BR No: {org.brNumber}
              </>
            )}
            {org.vatNumber && (
              <>
                <br />
                VAT No: {org.vatNumber}
              </>
            )}
          </div>
        </div>

        <div className="title">
          <div className="box">{title}</div>
          <div className="no">{invoiceNumber}</div>
        </div>

        <div className="field date">
          <span>Date</span>
          <b>{formattedSaleDate}</b>
        </div>

        <div className="grid">
          <div className="stack" aria-label="Customer">
            <Field label="Customer Name:">{sale.customer.name}</Field>
            {sale.customer.address && <Field label="Address:">{sale.customer.address}</Field>}
            {sale.customer.nic && <Field label="NIC No:">{sale.customer.nic}</Field>}
            {sale.tinNumber && (
              <Field label="TIN No:" testId="invoice-tin">
                {sale.tinNumber}
              </Field>
            )}
            <Field label="Contact No:">{sale.customer.phone}</Field>
          </div>
          {isFinance && (
            <div className="stack" aria-label="Leasing or finance company">
              <Field label="Leasing/Finance by:">{financeCompanyName}</Field>
              {sale.financeCompany?.headOfficeAddress && <Field label="Address:">{sale.financeCompany.headOfficeAddress}</Field>}
              {sale.financeCompany?.contactNo && <Field label="Contact No:">{sale.financeCompany.contactNo}</Field>}
              {sale.financeOfficeName && (
                <Field label="Branch:" testId="invoice-finance-office">
                  {sale.financeOfficeName}
                </Field>
              )}
            </div>
          )}
        </div>

        <table aria-label="Motorcycle">
          <caption>{isFinance ? "Details of Motorcycle to be Leased / Finance" : "Details of Motorcycle"}</caption>
          <thead>
            <tr>
              <th>Model</th>
              <th>Manufacture Year</th>
              <th>Color</th>
              <th>Motor No</th>
              <th>Chassis No</th>
              <th>Unit Price</th>
              {isFinance && <th>Down Payment (LKR)</th>}
              {isFinance && <th>Amount to be Leased (LKR)</th>}
            </tr>
          </thead>
          <tbody>
            {sale.items.map((item, index) => {
              const v = item.vehicle
              return (
                <tr key={item.id}>
                  <td>
                    {v.vehicleModel.brand} {v.vehicleModel.modelName}
                    {v.batterySerialNumber && (
                      <div className="sub">
                        Battery: <span className="mono">{v.batterySerialNumber}</span>
                      </div>
                    )}
                  </td>
                  <td className="c">{v.year ?? ""}</td>
                  <td className="c">{v.color || ""}</td>
                  <td className="mono">{v.motorNumber ?? ""}</td>
                  <td className="mono">{v.chassisNumber}</td>
                  <td className="num">{num(item.price)}</td>
                  {isFinance && (single || index === 0) && (
                    <td className="num" rowSpan={single ? 1 : sale.items.length}>
                      {num(downPaymentPaid)}
                    </td>
                  )}
                  {isFinance && (single || index === 0) && (
                    <td className="num" rowSpan={single ? 1 : sale.items.length}>
                      {num(financeAmount)}
                    </td>
                  )}
                </tr>
              )
            })}
            <tr className="totrow">
              <td colSpan={vehicleColumns - 1} style={{ textAlign: "right" }}>
                Total Amount (LKR)
              </td>
              <td className="num">{num(itemSubtotal)}</td>
            </tr>
          </tbody>
        </table>

        {(free.length > 0 || freeServices > 0 || purchased.length > 0) && (
          <div className={`two${free.length === 0 && freeServices === 0 ? " solo" : ""}${purchased.length === 0 ? " free-only" : ""}`}>
            {(free.length > 0 || freeServices > 0) && (
              <div className="free" data-testid="invoice-free-items">
                <div className="h">Complimentary Items (Free)</div>
                <ul>
                  {free.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                  {freeServices > 0 && (
                    <li>
                      {freeServices} free service{freeServices === 1 ? "" : "s"}
                    </li>
                  )}
                </ul>
              </div>
            )}
            {purchased.length > 0 && (
              <table style={{ marginTop: 0 }} data-testid={partLines.length > 0 ? "invoice-parts-section" : undefined}>
                <caption>Purchased Items &amp; Charges</caption>
                <thead>
                  <tr>
                    <th style={{ textAlign: "left" }}>Item</th>
                    <th>Qty</th>
                    <th>Unit Price</th>
                    {showDiscountColumn && <th>Discount</th>}
                    <th>Amount (LKR)</th>
                  </tr>
                </thead>
                <tbody>
                  {purchased.map((row) => (
                    <tr key={row.key}>
                      <td>
                        {row.name}
                        {row.sku && <span className="sub"> {row.sku}</span>}
                      </td>
                      <td className="c">{row.qty}</td>
                      <td className="num">{num(row.unit)}</td>
                      {showDiscountColumn && <td className="num">{row.discount > 0 ? num(row.discount) : "—"}</td>}
                      <td className="num" data-testid={row.testId}>
                        {num(row.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        {partLines.length > 0 && (
          <span hidden data-testid="invoice-parts-total">
            {num(partLines.reduce((sum, l) => sum + l.lineTotal, 0))}
          </span>
        )}

        <div className="end">
          <div className="summary">
            <div>
              <span>Motorcycle (Unit Price)</span>
              <b className="num">{num(itemSubtotal)}</b>
            </div>
            {purchasedTotal > 0 && (
              <div>
                <span>Purchased items &amp; charges</span>
                <b className="num">{num(purchasedTotal)}</b>
              </div>
            )}
            <div className="grand">
              <span>GRAND TOTAL (LKR)</span>
              <span className="num" data-testid="invoice-grand-total">
                {num(grandTotal)}
              </span>
            </div>
            {discount > 0 && (
              <div>
                <span>Discount</span>
                <span className="num">− {num(discount)}</span>
              </div>
            )}
            {advanceDeduction > 0 && (
              <div>
                <span>Advance deducted</span>
                <span className="num">− {num(advanceDeduction)}</span>
              </div>
            )}
            {isFinance && (
              <div>
                <span>Amount to be Leased ({financeCompanyName})</span>
                <span className="num">{num(financeAmount)}</span>
              </div>
            )}
            {isFinance && additionalDue > 0 && (
              <div data-testid="invoice-additional-down-payment">
                <span>Additional down payment{additionalBalance > 0 ? " due" : " (paid)"}</span>
                <span className="num">{num(additionalBalance > 0 ? additionalBalance : additionalDue)}</span>
              </div>
            )}
            <div>
              <span>Paid by customer</span>
              <span className="num">{num(paidNow)}</span>
            </div>
            <div className={balanceDue > 0 ? "owing" : undefined}>
              <span>Balance due</span>
              <span className="num" data-testid="invoice-balance-due">
                {num(balanceDue)}
              </span>
            </div>
          </div>

          <ul className="terms">
            {termLines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
            {insuranceNote && (
              <li data-testid="invoice-insurance-note">
                {insuranceNote}
                {sale.insuranceOfficeName ? ` (${sale.insuranceOfficeName})` : ""}
              </li>
            )}
          </ul>

          <div className="sign">
            <div>Customer Signature</div>
            <div>
              Authorized Signature
              <br />
              {dealerName}
            </div>
          </div>
          <div className="foot">Powered by Code GN</div>
        </div>
      </article>
    </main>
  )
}
