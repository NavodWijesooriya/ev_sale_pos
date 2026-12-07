"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, Download, Printer, Zap } from "lucide-react"
import { toast } from "sonner"
import { CancelPartsSaleButton } from "@/components/sales/cancel-parts-sale-button"
import { brandVars, InvoiceStyles } from "@/components/sales/invoice-styles"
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

const mono = 'ui-monospace, SFMono-Regular, Consolas, "Courier New", monospace'

/** Parts & accessories only sale: a compact 80 mm receipt by default, with an A4 invoice option (print and PDF). */
export function PartsSaleInvoice({ sale, canCancel }: { sale: PartsSaleInvoiceData; canCancel: boolean }) {
  const documentRef = React.useRef<HTMLDivElement>(null)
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
      <InvoiceStyles />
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
        className={`iv-sheet${layout === "RECEIPT" ? " iv-receipt" : ""}`}
        aria-label={`Receipt ${sale.invoiceNumber}`}
        style={brandVars(org.brandColor)}
      >
        {cancelled && (
          <div className="iv-watermark" data-testid="cancelled-watermark" aria-label="Cancelled">
            <div style={layout === "RECEIPT" ? { fontSize: "34px", borderWidth: "5px" } : undefined}>CANCELLED</div>
          </div>
        )}

        {layout === "RECEIPT" ? (
          <>
            <header className="center">
              <div className="iv-name">{dealerName}</div>
              <div className="iv-muted">
                {sale.branch.name}
                {sale.branch.location ? `, ${sale.branch.location}` : ""}
              </div>
              {(sale.branch.contactNumber || org.phone) && <div className="iv-muted">Tel {sale.branch.contactNumber || org.phone}</div>}
              {(org.brNumber || org.vatNumber) && (
                <div className="iv-muted">
                  {org.brNumber ? `BR ${org.brNumber}` : ""}
                  {org.brNumber && org.vatNumber ? " · " : ""}
                  {org.vatNumber ? `VAT ${org.vatNumber}` : ""}
                </div>
              )}
              {org.websiteDisplay && <div className="iv-muted">{org.websiteDisplay}</div>}
              <div style={{ marginTop: "6px", fontWeight: 600, letterSpacing: "0.12em" }}>SALES RECEIPT</div>
            </header>
            <div className="rule" />
            <div>
              No: <strong>{sale.invoiceNumber}</strong>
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
            <div className="row" style={{ fontSize: "15px", fontWeight: 700, marginTop: "2px" }}>
              <span>TOTAL</span>
              <span className="iv-money" data-testid="receipt-total">{formatLKR(sale.totalAmount)}</span>
            </div>
            <div className="row">
              <span>Paid ({sale.paymentMethod})</span>
              <span className="iv-money">{formatLKR(cancelled ? 0 : sale.totalAmount)}</span>
            </div>
            <div className="row" style={{ fontWeight: 600 }}>
              <span>Balance</span>
              <span className="iv-money">{formatLKR(0)}</span>
            </div>
            {sale.note && <p className="iv-muted" style={{ margin: "6px 0 0" }}>Note: {sale.note}</p>}
            {cancelled && sale.cancelReason && <p style={{ color: "#b91c1c", margin: "4px 0 0" }}>Cancelled: {sale.cancelReason}</p>}
            <div className="rule" />
            <p className="center iv-muted">Thank you for your business.</p>
            <p className="center" style={{ fontSize: "9px", color: "#9ca3af", marginTop: "4px" }}>Powered by Code GN</p>
          </>
        ) : (
          <>
            <header className="iv-header">
              <div className="iv-brand">
                {org.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="iv-logo" src={org.logoUrl} alt="" />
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
                    {((sale.branch.contactNumber || org.phone) || org.email) && (
                      <div>
                        {sale.branch.contactNumber || org.phone ? `Tel ${sale.branch.contactNumber || org.phone}` : ""}
                        {(sale.branch.contactNumber || org.phone) && org.email ? " · " : ""}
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
                <h2 className="iv-title">{org.vatNumber?.trim() ? "TAX INVOICE" : "INVOICE"}</h2>
                <p className="iv-number" style={{ fontFamily: mono }}>{sale.invoiceNumber}</p>
                <p className="iv-meta">{date}</p>
                <p className="iv-meta">Payment · {sale.paymentMethod}</p>
                <span className="iv-pill">
                  <span className="iv-pill-dot" aria-hidden="true" />
                  {cancelled ? "Cancelled" : "Paid"}
                </span>
              </div>
            </header>

            <section className="iv-cards">
              <div className="iv-card">
                <p className="iv-label">Bill to</p>
                <h3>{sale.customerName}</h3>
                <dl className="iv-kv" style={{ margin: 0 }}>
                  {sale.customerPhone && (
                    <>
                      <dt>Phone</dt>
                      <dd>{sale.customerPhone}</dd>
                    </>
                  )}
                </dl>
              </div>
              <div className="iv-card">
                <p className="iv-label">Sale details</p>
                <h3>{sale.branch.name}</h3>
                <dl className="iv-kv" style={{ margin: 0 }}>
                  <dt>Served by</dt>
                  <dd>{sale.soldByName}</dd>
                  <dt>Invoice no.</dt>
                  <dd style={{ fontFamily: mono }}>{sale.invoiceNumber}</dd>
                </dl>
              </div>
            </section>

            <section className="iv-section" data-testid="invoice-parts-section">
              <div className="iv-section-head">
                <span className="iv-label">Spare parts &amp; accessories</span>
                <span className="iv-label" style={{ letterSpacing: "0.08em" }}>Amounts in LKR</span>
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
                  {sale.lines.map((line) => (
                    <tr key={line.id}>
                      <td style={{ fontFamily: mono, fontSize: "10.5px", overflowWrap: "anywhere" }}>{line.sku}</td>
                      <td>{line.itemName}</td>
                      <td className="c">{line.quantity}</td>
                      <td className="r iv-money">{formatLKR(line.unitPrice)}</td>
                      <td className="r iv-money">{line.discount > 0 ? formatLKR(line.discount) : "–"}</td>
                      <td className="r iv-money" style={{ fontWeight: 600 }}>{formatLKR(line.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <div className="iv-bottom">
              <div className="iv-bottom-grid">
                <div>
                  {sale.note && (
                    <>
                      <p className="iv-label">Note</p>
                      <p style={{ marginTop: "4px", fontSize: "11.5px" }}>{sale.note}</p>
                    </>
                  )}
                  {cancelled && sale.cancelReason && <p style={{ color: "#b91c1c", marginTop: "6px", fontSize: "11.5px" }}>Cancelled: {sale.cancelReason}</p>}
                </div>
                <div>
                  <div className="iv-sum">
                    <div className="iv-sum-row">
                      <span>Items</span>
                      <strong>{totalQty}</strong>
                    </div>
                  </div>
                  <div className="iv-total">
                    <span className="iv-label" style={{ color: "#111827" }}>Total</span>
                    <span className="amt iv-money" data-testid="receipt-total">{formatLKR(sale.totalAmount)}</span>
                  </div>
                  <div className="iv-sum-row" style={{ marginTop: "6px", padding: "3px 12px" }}>
                    <span>Paid ({sale.paymentMethod})</span>
                    <strong className="iv-money">{formatLKR(cancelled ? 0 : sale.totalAmount)}</strong>
                  </div>
                  <div className="iv-balance">
                    <span>Balance due</span>
                    <span className="iv-money">{formatLKR(0)}</span>
                  </div>
                </div>
              </div>
              <p className="iv-terms">
                <strong style={{ color: "#4b5563" }}>Terms &amp; conditions. </strong>
                {org.invoiceTerms?.trim() || DEFAULT_INVOICE_TERMS}
              </p>
              <section className="iv-sign">
                <div>
                  <div className="line" />
                  <div className="who">Customer signature</div>
                  <div className="sub">{sale.customerName} · Date: ____ / ____ / ________</div>
                </div>
                <div>
                  <div className="line" />
                  <div className="who">Authorized signature</div>
                  <div className="sub">{sale.soldByName} · {sale.branch.name}</div>
                </div>
              </section>
              <p className="iv-muted" style={{ textAlign: "center", marginTop: "14px", fontSize: "12px" }}>Thank you for your business.</p>
            </div>
            <footer className="iv-footer">
              <span>{sale.invoiceNumber}</span>
              <span>Powered by Code GN</span>
            </footer>
          </>
        )}
      </article>
    </main>
  )
}
