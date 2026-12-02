import * as React from "react"
import { formatLKR } from "@/lib/currency"
import type { PartInvoiceLine } from "@/lib/parts-sale"

const cell: React.CSSProperties = { padding: "6px 8px", verticalAlign: "middle" }

/**
 * "Spare parts & accessories" table printed on a bike invoice (below the bike) and on an A4 parts-only invoice:
 * SKU, name, qty, unit price, line total, then the free items at Rs. 0.
 */
export function PartsInvoiceSection({ lines, freeItems = [], title = "Spare parts & accessories" }: { lines: PartInvoiceLine[]; freeItems?: string[]; title?: string }) {
  if (lines.length === 0) return null
  const total = lines.reduce((sum, l) => sum + l.lineTotal, 0)
  return (
    <section aria-labelledby="invoice-parts-title" style={{ marginTop: "12px" }} data-testid="invoice-parts-section">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: "6px" }}>
        <span id="invoice-parts-title" style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#0f172a" }}>
          {title} ({lines.length} {lines.length === 1 ? "line" : "lines"})
        </span>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "11px", tableLayout: "fixed" }}>
        <thead>
          <tr style={{ backgroundColor: "#0f172a", color: "#ffffff" }}>
            <th style={{ ...cell, textAlign: "left", width: "16%", fontWeight: 600 }}>SKU</th>
            <th style={{ ...cell, textAlign: "left", fontWeight: 600 }}>Item</th>
            <th style={{ ...cell, textAlign: "center", width: "8%", fontWeight: 600 }}>Qty</th>
            <th style={{ ...cell, textAlign: "right", width: "17%", fontWeight: 600 }}>Unit price</th>
            <th style={{ ...cell, textAlign: "right", width: "17%", fontWeight: 600 }}>Line total</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
              <td style={{ ...cell, fontFamily: 'Consolas, "Courier New", monospace', fontSize: "10px" }}>{line.sku}</td>
              <td style={cell}>
                {line.itemName}
                {line.discount > 0 && <span style={{ color: "#64748b" }}> (discount {formatLKR(line.discount)})</span>}
              </td>
              <td style={{ ...cell, textAlign: "center" }}>{line.quantity}</td>
              <td style={{ ...cell, textAlign: "right" }}>{formatLKR(line.unitPrice)}</td>
              <td style={{ ...cell, textAlign: "right", fontWeight: 700 }}>{formatLKR(line.lineTotal)}</td>
            </tr>
          ))}
          {freeItems.map((name) => (
            <tr key={`free-${name}`} style={{ borderBottom: "1px solid #e2e8f0", color: "#475569" }}>
              <td style={{ ...cell, fontSize: "10px" }}>FREE</td>
              <td style={cell}>{name} (complimentary)</td>
              <td style={{ ...cell, textAlign: "center" }}>1</td>
              <td style={{ ...cell, textAlign: "right" }}>{formatLKR(0)}</td>
              <td style={{ ...cell, textAlign: "right" }}>{formatLKR(0)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4} style={{ ...cell, textAlign: "right", fontWeight: 700 }}>
              Parts &amp; accessories total
            </td>
            <td style={{ ...cell, textAlign: "right", fontWeight: 800 }} data-testid="invoice-parts-total">
              {formatLKR(total)}
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  )
}
