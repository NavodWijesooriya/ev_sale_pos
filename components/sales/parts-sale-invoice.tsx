"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, Download, Printer } from "lucide-react"
import { toast } from "sonner"
import { CancelPartsSaleButton } from "@/components/sales/cancel-parts-sale-button"
import { brandVars, InvoiceStyles, LetterheadBottom, LetterheadFrame, LetterheadTop, letterheadColors, useA4PrintFit } from "@/components/sales/invoice-styles"
import { Button } from "@/components/ui/button"
import { formatLKR } from "@/lib/currency"
import { downloadDocumentPdf } from "@/lib/download-document-pdf"
import { DEFAULT_INVOICE_TERMS, type InvoiceOrganization } from "@/lib/invoice-branding"
import type { PartInvoiceLine } from "@/lib/parts-sale"

export interface PartsSaleInvoiceData {
  id: string
  invoiceNumber: string
  saleDate: Date | string
  customerName: string
  customerPhone: string | null
  soldByName: string
  paymentMethod: string
  note: string | null
  status: string
  cancelledAt: Date | string | null
  cancelReason: string | null
  totalAmount: number
  organization: InvoiceOrganization
  branch: { name: string; location: string | null; contactNumber: string | null }
  lines: PartInvoiceLine[]
}

type Layout = "RECEIPT" | "A4"

/** Parts & accessories only sale: a compact 80 mm receipt by default, with an A4 invoice option (print and PDF). */
export function PartsSaleInvoice({ sale, canCancel }: { sale: PartsSaleInvoiceData; canCancel: boolean }) {
  const documentRef = React.useRef<HTMLDivElement>(null)
  useA4PrintFit(documentRef)
  const [layout, setLayout] = React.useState<Layout>("RECEIPT")
  const [downloading, setDownloading] = React.useState(false)
  const org = sale.organization
  const dealerName = org.legalName?.trim() || org.businessName
  const cancelled = sale.status === "CANCELLED"
  const date = new Date(sale.saleDate).toLocaleString("en-LK", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
  const totalQty = sale.lines.reduce((sum, l) => sum + l.quantity, 0)

  function print() {
    if (layout === "A4") {
      window.print()
      return
    }
    // Compact receipt: print on a roll (80 mm wide, height follows the content).
    const style = document.createElement("style")
    style.textContent = "@page { size: 80mm auto; margin: 2mm; }"
    document.head.appendChild(style)
    try {
      window.print()
    } finally {
      style.remove()
    }
  }

  async function download() {
    if (!documentRef.current) return
    setDownloading(true)
    try {
      await downloadDocumentPdf(documentRef.current, `receipt-${sale.invoiceNumber}`, { paginate: layout === "A4" })
    } catch (error) {
      console.error("Failed to download the receipt PDF.", error)
      toast.error("Failed to download the PDF. Please try again.")
    } finally {
      setDownloading(false)
    }
  }

  return (
    <main className="invoice-page iv-page">
      <InvoiceStyles primary={letterheadColors(org).primary} />
      <nav className="invoice-toolbar iv-toolbar" aria-label="Receipt actions" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "12px", width: "100%", maxWidth: "210mm", margin: "0 auto 20px" }}>
        <Link href="/dashboard/sales/parts">
          <Button variant="ghost" size="sm" className="gap-2" style={{ backgroundColor: "transparent", color: "#334155" }}>
            <ArrowLeft className="size-4" /> Back to parts sales
          </Button>
        </Link>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <div role="group" aria-label="Layout" style={{ display: "inline-flex", border: "1px solid #cbd5e1", borderRadius: "8px", overflow: "hidden", background: "#fff" }}>
            {(["RECEIPT", "A4"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setLayout(value)}
                aria-pressed={layout === value}
                style={{ padding: "6px 12px", fontSize: "12px", fontWeight: 600, border: 0, cursor: "pointer", background: layout === value ? "#0f172a" : "#ffffff", color: layout === value ? "#ffffff" : "#334155" }}
              >
                {value === "RECEIPT" ? "Compact receipt" : "A4 invoice"}
              </button>
            ))}
          </div>
          {canCancel && !cancelled && <CancelPartsSaleButton saleId={sale.id} invoiceNumber={sale.invoiceNumber} maxRefund={sale.totalAmount} />}
          <Button onClick={print} className="gap-2" style={{ backgroundColor: "#000000", color: "#ffffff" }}>
            <Printer className="size-4" /> Print
          </Button>
          <Button onClick={download} disabled={downloading} variant="outline" className="gap-2" style={{ backgroundColor: "#ffffff", color: "#000000", borderColor: "#cbd5e1" }}>
            <Download className="size-4" /> {downloading ? "Preparing PDF..." : "Download PDF"}
          </Button>
        </div>
      </nav>

      <article
        ref={documentRef}
        data-pdf-document="parts-receipt"
        className={`iv-sheet${layout === "RECEIPT" ? " iv-receipt" : " iv-a4"}`}
        aria-label={`Receipt ${sale.invoiceNumber}`}
        style={brandVars(org)}
      >
        {cancelled && (
          <div className="iv-watermark" data-testid="cancelled-watermark" aria-label="Cancelled">
            <div style={layout === "RECEIPT" ? { fontSize: "34px", borderWidth: "5px" } : undefined}>CANCELLED</div>
          </div>
        )}

        {layout === "RECEIPT" ? (
          <>
            <header className="iv-r-head">
              {org.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="iv-r-logo" src={org.logoUrl} alt={dealerName} />
              ) : (
                <div className="iv-r-name">{dealerName}</div>
              )}
              <div className="sm">
                {sale.branch.name}
                {sale.branch.location ? `, ${sale.branch.location}` : ""}
              </div>
              {(sale.branch.contactNumber || org.phone) && <div className="sm">Tel {sale.branch.contactNumber || org.phone}</div>}
              {(org.brNumber || org.vatNumber) && (
                <div className="sm">
                  {org.brNumber ? `BR ${org.brNumber}` : ""}
                  {org.brNumber && org.vatNumber ? " · " : ""}
                  {org.vatNumber ? `VAT ${org.vatNumber}` : ""}
                </div>
              )}
              {org.websiteDisplay && <div className="sm">{org.websiteDisplay}</div>}
              <div className="ttl">{org.vatNumber?.trim() ? "TAX RECEIPT" : "RECEIPT"}</div>
            </header>
            <div className="iv-r-body">
              <div>
                No: <strong className="iv-mono">{sale.invoiceNumber}</strong>
              </div>
              <div>Date: {date}</div>
              <div>
                Customer: <strong>{sale.customerName}</strong>
                {sale.customerPhone ? ` (${sale.customerPhone})` : ""}
              </div>
              <div>Served by: {sale.soldByName}</div>
              <div className="rule" />
              <section data-testid="receipt-lines">
                {sale.lines.map((line) => (
                  <div key={line.id} style={{ marginBottom: "5px" }}>
                    <div style={{ fontWeight: 600 }}>{line.itemName}</div>
                    <div className="row">
                      <span className="iv-muted">
                        {line.sku} · {line.quantity} x {formatLKR(line.unitPrice)}
                        {line.discount > 0 ? ` - ${formatLKR(line.discount)}` : ""}
                      </span>
                      <strong className="iv-money">{formatLKR(line.lineTotal)}</strong>
                    </div>
                  </div>
                ))}
              </section>
              <div className="rule" />
              <div className="row">
                <span>Items</span>
                <span>{totalQty}</span>
              </div>
              <div className="grand">
                <span>TOTAL</span>
                <span className="iv-money" data-testid="receipt-total">{formatLKR(sale.totalAmount)}</span>
              </div>
              <div className="row">
                <span>Paid ({sale.paymentMethod})</span>
                <span className="iv-money">{formatLKR(cancelled ? 0 : sale.totalAmount)}</span>
              </div>
              <div className="row" style={{ fontWeight: 600 }}>
                <span>Balance due</span>
                <span className="iv-money">{formatLKR(0)}</span>
              </div>
              {sale.note && <p className="iv-muted" style={{ margin: "6px 0 0" }}>Note: {sale.note}</p>}
              {cancelled && sale.cancelReason && <p style={{ color: "#b91c1c", margin: "4px 0 0" }}>Cancelled: {sale.cancelReason}</p>}
              <div className="rule" />
              <p className="center" style={{ fontWeight: 700, color: "var(--iv-primary)" }}>Thank you for your business! ⚡</p>
              <p className="center" style={{ fontSize: "9px", color: "#94a3b8", marginTop: "4px" }}>Powered by Code GN</p>
            </div>
          </>
        ) : (
          <>
            <LetterheadFrame
              top={
                <LetterheadTop
                  org={org}
                  dealerName={dealerName}
                  title={org.vatNumber?.trim() ? "TAX INVOICE" : "INVOICE"}
                  number={sale.invoiceNumber}
                  status={cancelled ? "Cancelled" : "Paid"}
                  addressLine={org.address || [sale.branch.location].filter(Boolean).join(" · ")}
                  phones={[org.phone || sale.branch.contactNumber, org.phone2].filter((p, i, arr): p is string => Boolean(p) && arr.indexOf(p) === i)}
                />
              }
              bottom={<LetterheadBottom org={org} />}
            >
            <div className="iv-body">
              <div className="iv-meta">
                {[
                  ["Issue date", date],
                  ["Payment", sale.paymentMethod],
                  ["Served by", sale.soldByName],
                  ["Branch", sale.branch.name],
                ].map(([label, value]) => (
                  <div key={label}>
                    {label}
                    <b>{value}</b>
                  </div>
                ))}
              </div>
              <section className="iv-cards">
                <div className="iv-card">
                  <p className="iv-label">Bill to</p>
                  <h3>{sale.customerName}</h3>
                  <dl className="iv-kv">
                    {sale.customerPhone && (
                      <>
                        <dt>Phone</dt>
                        <dd>{sale.customerPhone}</dd>
                      </>
                    )}
                  </dl>
                </div>
                <div className="iv-card gold">
                  <p className="iv-label">Sale details</p>
                  <h3>{sale.branch.name}</h3>
                  <dl className="iv-kv">
                    <dt>Served by</dt>
                    <dd>{sale.soldByName}</dd>
                    <dt>Invoice no.</dt>
                    <dd className="iv-mono">{sale.invoiceNumber}</dd>
                  </dl>
                </div>
              </section>

              <section className="iv-section" data-testid="invoice-parts-section">
                <div className="iv-section-head">
                  <span className="iv-label">Spare parts &amp; accessories</span>
                  <span className="iv-label">Amounts in LKR</span>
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
                    {sale.lines.map((line) => (
                      <tr key={line.id}>
                        <td className="iv-mono iv-muted" style={{ fontSize: "10.5px", overflowWrap: "anywhere" }}>{line.sku}</td>
                        <td>{line.itemName}</td>
                        <td className="r">{line.quantity}</td>
                        <td className="r iv-money">{formatLKR(line.unitPrice)}</td>
                        <td className="r iv-money">{line.discount > 0 ? formatLKR(line.discount) : "—"}</td>
                        <td className="r iv-money" style={{ fontWeight: 600 }}>{formatLKR(line.lineTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <div className="iv-bottom">
                <div className="iv-bottom-grid">
                  <div className="iv-info">
                    {sale.note && (
                      <>
                        <p className="iv-label">Note</p>
                        <p className="small">{sale.note}</p>
                      </>
                    )}
                    {cancelled && sale.cancelReason && <p style={{ color: "#b91c1c" }}>Cancelled: {sale.cancelReason}</p>}
                  </div>
                  <div className="iv-totals">
                    <div className="iv-t-rows">
                      <div className="iv-t-row">
                        <span>Items</span>
                        <b>{totalQty}</b>
                      </div>
                    </div>
                    <div className="iv-grand">
                      <span>Grand total</span>
                      <b data-testid="receipt-total">{formatLKR(sale.totalAmount)}</b>
                    </div>
                    <div className="iv-paid">
                      <span>Paid ({sale.paymentMethod})</span>
                      <b className="iv-money">{formatLKR(cancelled ? 0 : sale.totalAmount)}</b>
                    </div>
                    <div className="iv-due">
                      <span>Balance due</span>
                      <span className="iv-money">{formatLKR(0)}</span>
                    </div>
                  </div>
                </div>
                <section className="iv-sign">
                  <div>
                    Customer signature · Date: ____ / ____ / ______
                    <b>{sale.customerName}</b>
                  </div>
                  <div>
                    Authorized signature
                    <b>
                      {dealerName} · {sale.soldByName}
                    </b>
                  </div>
                </section>
                <p className="iv-terms">{org.invoiceTerms?.trim() || DEFAULT_INVOICE_TERMS}</p>
                <p className="iv-thanks">
                  Thank you for your business! <span>⚡</span>
                </p>
              </div>
            </div>
            </LetterheadFrame>
          </>
        )}
      </article>
    </main>
  )
}
