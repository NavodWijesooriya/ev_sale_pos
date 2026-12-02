"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, Download, Printer } from "lucide-react"
import { toast } from "sonner"
import { CancelPartsSaleButton } from "@/components/sales/cancel-parts-sale-button"
import { PartsInvoiceSection } from "@/components/sales/parts-invoice-section"
import { Button } from "@/components/ui/button"
import { formatLKR } from "@/lib/currency"
import { downloadDocumentPdf, printDocumentA4 } from "@/lib/download-document-pdf"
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
  organization: { businessName: string; phone: string | null; logoUrl: string | null }
  branch: { name: string; location: string | null; contactNumber: string | null }
  lines: PartInvoiceLine[]
}

type Layout = "RECEIPT" | "A4"

const mono = 'Consolas, "Courier New", monospace'
const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

/** Parts & accessories only sale: a compact 80 mm receipt by default, with an A4 invoice option (print and PDF). */
export function PartsSaleInvoice({ sale, canCancel }: { sale: PartsSaleInvoiceData; canCancel: boolean }) {
  const documentRef = React.useRef<HTMLDivElement>(null)
  const [layout, setLayout] = React.useState<Layout>("RECEIPT")
  const [downloading, setDownloading] = React.useState(false)
  const cancelled = sale.status === "CANCELLED"
  const date = new Date(sale.saleDate).toLocaleString("en-LK", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
  const totalQty = sale.lines.reduce((sum, l) => sum + l.quantity, 0)

  function print() {
    const element = documentRef.current
    if (!element) return
    if (layout === "A4") {
      printDocumentA4(element)
      return
    }
    // Compact receipt: print on a roll (80 mm wide, height follows the content).
    const style = document.createElement("style")
    style.textContent = "@page { size: 80mm auto; margin: 2mm; }"
    document.head.appendChild(style)
    element.classList.add("pdf-export")
    try {
      window.print()
    } finally {
      element.classList.remove("pdf-export")
      style.remove()
    }
  }

  async function download() {
    if (!documentRef.current) return
    setDownloading(true)
    try {
      await downloadDocumentPdf(documentRef.current, `receipt-${sale.invoiceNumber}`)
    } catch (error) {
      console.error("Failed to download the receipt PDF.", error)
      toast.error("Failed to download the PDF. Please try again.")
    } finally {
      setDownloading(false)
    }
  }

  return (
    <main className="invoice-page" style={{ boxSizing: "border-box", minHeight: "100vh", padding: "24px 16px", backgroundColor: "#f1f5f9", color: "#0f172a", fontFamily: font }}>
      <nav className="invoice-toolbar" aria-label="Receipt actions" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "12px", width: "100%", maxWidth: "210mm", margin: "0 auto 20px" }}>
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
        className="print-document"
        aria-label={`Receipt ${sale.invoiceNumber}`}
        style={{
          boxSizing: "border-box",
          width: layout === "RECEIPT" ? "80mm" : "210mm",
          minHeight: layout === "RECEIPT" ? undefined : "297mm",
          margin: "0 auto",
          padding: layout === "RECEIPT" ? "5mm 4mm" : "12mm 14mm",
          backgroundColor: "#ffffff",
          color: "#0f172a",
          boxShadow: "0 10px 25px -5px rgba(0,0,0,0.1)",
          fontFamily: layout === "RECEIPT" ? mono : font,
          fontSize: layout === "RECEIPT" ? "11px" : "12px",
          lineHeight: 1.35,
          position: "relative",
        }}
      >
        {cancelled && (
          <div data-testid="cancelled-watermark" aria-label="Cancelled" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", zIndex: 20 }}>
            <div style={{ transform: "rotate(-30deg)", color: "rgba(220,38,38,0.55)", fontSize: layout === "RECEIPT" ? "34px" : "100px", fontWeight: 900, letterSpacing: "4px", border: "6px solid rgba(220,38,38,0.55)", borderRadius: "12px", padding: "4px 16px" }}>CANCELLED</div>
          </div>
        )}

        <header style={{ textAlign: layout === "RECEIPT" ? "center" : "left", paddingBottom: "8px", borderBottom: layout === "RECEIPT" ? "1px dashed #0f172a" : "2px solid #0f172a" }}>
          {sale.organization.logoUrl && layout === "A4" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={sale.organization.logoUrl} alt="" style={{ width: "52px", height: "52px", objectFit: "contain", marginBottom: "6px" }} />
          )}
          <div style={{ fontSize: layout === "RECEIPT" ? "14px" : "20px", fontWeight: 800 }}>{sale.organization.businessName}</div>
          <div style={{ color: "#475569" }}>
            {sale.branch.name}
            {sale.branch.location ? `, ${sale.branch.location}` : ""}
          </div>
          {(sale.branch.contactNumber || sale.organization.phone) && <div style={{ color: "#475569" }}>Tel: {sale.branch.contactNumber || sale.organization.phone}</div>}
          <div style={{ marginTop: "6px", fontWeight: 700, letterSpacing: "0.06em" }}>{layout === "RECEIPT" ? "SALES RECEIPT" : "INVOICE: SPARE PARTS & ACCESSORIES"}</div>
        </header>

        <section style={{ display: "grid", gridTemplateColumns: layout === "RECEIPT" ? "1fr" : "1fr 1fr", gap: "2px 16px", padding: "8px 0", borderBottom: layout === "RECEIPT" ? "1px dashed #0f172a" : "1px solid #cbd5e1" }}>
          <div>
            No: <strong>{sale.invoiceNumber}</strong>
          </div>
          <div>Date: {date}</div>
          <div>
            Customer: <strong>{sale.customerName}</strong>
            {sale.customerPhone ? ` (${sale.customerPhone})` : ""}
          </div>
          <div>Served by: {sale.soldByName}</div>
        </section>

        {layout === "A4" ? (
          <PartsInvoiceSection lines={sale.lines} title="Items" />
        ) : (
          <section style={{ padding: "6px 0", borderBottom: "1px dashed #0f172a" }} data-testid="receipt-lines">
            {sale.lines.map((line) => (
              <div key={line.id} style={{ marginBottom: "5px" }}>
                <div style={{ fontWeight: 700 }}>{line.itemName}</div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#475569" }}>
                    {line.sku} · {line.quantity} x {formatLKR(line.unitPrice)}
                    {line.discount > 0 ? ` - ${formatLKR(line.discount)}` : ""}
                  </span>
                  <strong>{formatLKR(line.lineTotal)}</strong>
                </div>
              </div>
            ))}
          </section>
        )}

        <section style={{ padding: "8px 0", display: "flex", flexDirection: "column", gap: "3px", marginLeft: layout === "A4" ? "auto" : undefined, width: layout === "A4" ? "55%" : undefined }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Items</span>
            <span>{totalQty}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: layout === "RECEIPT" ? "14px" : "16px", fontWeight: 800 }}>
            <span>TOTAL</span>
            <span data-testid="receipt-total">{formatLKR(sale.totalAmount)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>Paid ({sale.paymentMethod})</span>
            <span>{formatLKR(cancelled ? 0 : sale.totalAmount)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
            <span>Balance</span>
            <span>{formatLKR(0)}</span>
          </div>
        </section>
        {sale.note && <p style={{ color: "#475569", margin: "4px 0" }}>Note: {sale.note}</p>}
        {cancelled && sale.cancelReason && <p style={{ color: "#b91c1c", margin: "4px 0" }}>Cancelled: {sale.cancelReason}</p>}
        <footer style={{ textAlign: "center", paddingTop: "8px", borderTop: layout === "RECEIPT" ? "1px dashed #0f172a" : "1px solid #cbd5e1", color: "#475569" }}>Thank you for your business.</footer>
      </article>
    </main>
  )
}
