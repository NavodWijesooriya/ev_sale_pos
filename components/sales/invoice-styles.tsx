import * as React from "react"
import { brandTint, safeBrandColor } from "@/lib/invoice-branding"

/**
 * One stylesheet for the redesigned invoice and receipt. `data-keep` stops the PDF export (html2canvas) from
 * stripping it with the app's other stylesheets, so the PDF looks like the screen. Plain CSS only (no oklch / lab).
 *
 * Print: the page margins come from @page, so a long invoice flows onto a second page with the same margins;
 * table headers repeat and the totals / signature block is never split.
 */
export function InvoiceStyles() {
  return (
    <style data-keep="true">{`
.iv-page { box-sizing: border-box; min-height: 100vh; padding: 24px 16px; background: #f3f4f6; color: #111827;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.iv-sheet { box-sizing: border-box; width: 210mm; min-height: 297mm; margin: 0 auto; padding: 14mm 15mm 12mm; background: #ffffff;
  color: #111827; font-size: 12.5px; line-height: 1.45; position: relative; box-shadow: 0 10px 30px -10px rgba(17,24,39,0.18);
  border-radius: 3px; font-variant-numeric: tabular-nums;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.iv-sheet * { box-sizing: border-box; }
.iv-sheet h1, .iv-sheet h2, .iv-sheet h3, .iv-sheet p { margin: 0; }
.iv-label { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.12em; color: #6b7280; }
.iv-muted { color: #6b7280; }
.iv-money { white-space: nowrap; font-variant-numeric: tabular-nums; }
.iv-header { display: flex; justify-content: space-between; gap: 24px; align-items: flex-start; padding-bottom: 16px; border-bottom: 1px solid var(--iv-accent); }
.iv-brand { display: flex; gap: 14px; align-items: flex-start; min-width: 0; }
.iv-logo { width: 54px; height: 54px; object-fit: contain; flex-shrink: 0; }
.iv-logo-fallback { width: 48px; height: 48px; border-radius: 12px; background: #111827; color: #fff; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.iv-name { font-size: 21px; font-weight: 600; letter-spacing: -0.01em; line-height: 1.2; color: #111827; }
.iv-contact { margin-top: 4px; font-size: 11.5px; color: #6b7280; line-height: 1.55; }
.iv-title-block { text-align: right; flex-shrink: 0; }
.iv-title { font-size: 28px; font-weight: 300; letter-spacing: 0.14em; line-height: 1; color: #111827; }
.iv-number { margin-top: 8px; font-size: 14px; font-weight: 600; color: var(--iv-accent); letter-spacing: 0.02em; }
.iv-meta { margin-top: 4px; font-size: 11.5px; color: #6b7280; }
.iv-pill { display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; padding: 3px 10px; border-radius: 999px; font-size: 10.5px; font-weight: 600;
  letter-spacing: 0.06em; text-transform: uppercase; background: #f3f4f6; color: #111827; border: 1px solid #e5e7eb; }
.iv-pill-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--iv-accent); display: inline-block; }
.iv-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 16px; }
.iv-card { background: #f9fafb; border-radius: 10px; padding: 12px 14px; }
.iv-card h3 { font-size: 14px; font-weight: 600; margin: 3px 0 6px; }
.iv-kv { display: grid; grid-template-columns: 88px 1fr; gap: 3px 10px; font-size: 11.5px; }
.iv-kv dt { color: #6b7280; margin: 0; }
.iv-kv dd { margin: 0; color: #111827; overflow-wrap: anywhere; }
.iv-section { margin-top: 18px; }
.iv-section-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 6px; }
.iv-table { width: 100%; border-collapse: collapse; }
.iv-table thead { display: table-header-group; }
.iv-table th { padding: 6px 8px; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.1em; color: #6b7280; text-align: left; border-bottom: 1px solid #d1d5db; }
.iv-table td { padding: 10px 8px; border-bottom: 1px solid #eef0f3; vertical-align: top; }
.iv-table tr { break-inside: avoid; page-break-inside: avoid; }
.iv-table .r { text-align: right; }
.iv-table .c { text-align: center; }
.iv-vehicle-name { font-size: 14px; font-weight: 600; }
.iv-specs { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 18px; margin-top: 5px; font-size: 11px; color: #4b5563; }
.iv-specs span.k { color: #9ca3af; }
.iv-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; align-items: center; }
.iv-chip { padding: 2px 10px; border-radius: 999px; background: #f3f4f6; border: 1px solid #e5e7eb; font-size: 10.5px; color: #374151; }
.iv-bottom { break-inside: avoid; page-break-inside: avoid; margin-top: 18px; }
.iv-bottom-grid { display: grid; grid-template-columns: 1fr 0.95fr; gap: 20px; align-items: start; }
.iv-sum { background: #f9fafb; border-radius: 10px; padding: 12px 14px; }
.iv-sum-row { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; font-size: 12px; color: #4b5563; }
.iv-sum-row strong { color: #111827; font-weight: 600; }
.iv-sum-row.sub { border-top: 1px solid #e5e7eb; margin-top: 3px; padding-top: 6px; color: #111827; font-weight: 600; }
.iv-total { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 8px; padding: 10px 12px; border-radius: 8px;
  background: var(--iv-tint); border-left: 3px solid var(--iv-accent); }
.iv-total .amt { font-size: 22px; font-weight: 700; color: var(--iv-accent); white-space: nowrap; }
.iv-balance { display: flex; justify-content: space-between; gap: 12px; margin-top: 6px; padding: 6px 12px; font-size: 12.5px; font-weight: 600; }
.iv-balance.due { background: #f3f4f6; border: 1.5px solid #111827; border-radius: 8px; }
.iv-terms { margin-top: 14px; font-size: 9.5px; color: #6b7280; line-height: 1.5; }
.iv-sign { display: grid; grid-template-columns: 1fr 1fr; gap: 44px; margin-top: 26px; }
.iv-sign .line { height: 24px; border-bottom: 1px solid #9ca3af; margin-bottom: 5px; }
.iv-sign .who { font-size: 11px; font-weight: 600; }
.iv-sign .sub { font-size: 10px; color: #6b7280; }
.iv-footer { display: flex; justify-content: space-between; margin-top: 14px; padding-top: 8px; border-top: 1px solid #e5e7eb; font-size: 9.5px; color: #9ca3af; }
.iv-watermark { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; z-index: 20; }
.iv-watermark div { transform: rotate(-30deg); color: rgba(220,38,38,0.5); font-size: 110px; font-weight: 800; letter-spacing: 8px; border: 9px solid rgba(220,38,38,0.5); border-radius: 16px; padding: 4px 26px; }
/* 80 mm receipt */
.iv-receipt { width: 80mm; min-height: 0; padding: 5mm 4mm; font-size: 11px; line-height: 1.4; border-radius: 0; }
.iv-receipt .iv-name { font-size: 15px; text-align: center; }
.iv-receipt .center { text-align: center; }
.iv-receipt .rule { border-top: 1px dashed #9ca3af; margin: 6px 0; }
.iv-receipt .row { display: flex; justify-content: space-between; gap: 8px; }

@media print {
  @page { size: A4; margin: 12mm 14mm 16mm; @bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 9px; color: #9ca3af; } }
  html, body { height: auto !important; overflow: visible !important; background: #ffffff !important; }
  .iv-page { padding: 0 !important; background: #ffffff !important; min-height: 0 !important; }
  .iv-toolbar { display: none !important; }
  .iv-sheet { position: static !important; width: 100% !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important;
    box-shadow: none !important; border-radius: 0 !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .iv-sheet.iv-receipt { width: 80mm !important; }
  .iv-footer .page-note { display: none; }
}
`}</style>
  )
}

/** CSS variables for the dealer's brand colour (accent) and its soft tint. */
export function brandVars(color: string | null | undefined): React.CSSProperties {
  const accent = safeBrandColor(color)
  return { ["--iv-accent" as string]: accent, ["--iv-tint" as string]: brandTint(accent, 0.09) }
}
