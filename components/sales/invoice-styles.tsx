import * as React from "react"
import { Zap } from "lucide-react"
import { brandTint, safeBrandColor, shadeHex, type InvoiceOrganization } from "@/lib/invoice-branding"

/**
 * One stylesheet for the invoice and receipt. `data-keep` stops the PDF export (html2canvas) from stripping it with
 * the app's other stylesheets, so the PDF looks like the screen. Plain CSS only (no oklch / lab / color-mix).
 *
 * Print: A4, zero page margin so the header band is full-bleed; colours are forced on (print-color-adjust) and every
 * key figure also has a text label, so a black & white print stays readable. The totals / signature block never splits.
 */
export function InvoiceStyles() {
  return (
    <style data-keep="true">{`
.iv-page { box-sizing: border-box; min-height: 100vh; padding: 24px 16px; background: #e5e7eb; color: #0b1220;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.iv-sheet { box-sizing: border-box; width: 210mm; min-height: 297mm; margin: 0 auto; padding: 0; background: #ffffff; overflow: hidden;
  color: #0b1220; font-size: 12.5px; line-height: 1.45; position: relative; box-shadow: 0 10px 40px rgba(0,0,0,0.12);
  font-variant-numeric: tabular-nums; print-color-adjust: exact; -webkit-print-color-adjust: exact;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.iv-sheet * { box-sizing: border-box; }
.iv-sheet h1, .iv-sheet h2, .iv-sheet h3, .iv-sheet p { margin: 0; }
.iv-label { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.14em; color: #64748b; }
.iv-muted { color: #64748b; }
.iv-money { white-space: nowrap; font-variant-numeric: tabular-nums; }
.iv-mono { font-family: ui-monospace, SFMono-Regular, Consolas, "Courier New", monospace; }

/* hero band */
.iv-hero { position: relative; overflow: hidden; color: #ffffff; padding: 28px 40px 62px;
  background: #0b1220; background: linear-gradient(135deg, #0b1220 0%, #13233a 60%, var(--iv-accent) 140%); }
.iv-hero::after { content: ""; position: absolute; right: -60px; top: -60px; width: 240px; height: 240px; border-radius: 50%;
  background: radial-gradient(circle, var(--iv-glow), transparent 70%); }
.iv-hero-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; position: relative; z-index: 1; }
.iv-brand { display: flex; gap: 14px; align-items: center; min-width: 0; }
.iv-logo { width: 52px; height: 52px; object-fit: contain; flex-shrink: 0; border-radius: 12px; background: #ffffff; padding: 3px; }
.iv-logo-fallback { width: 52px; height: 52px; border-radius: 14px; flex-shrink: 0; display: flex; align-items: center; justify-content: center;
  background: var(--iv-accent); background: linear-gradient(135deg, var(--iv-accent2), var(--iv-accent)); box-shadow: 0 6px 18px var(--iv-glow); }
.iv-name { font-size: 22px; font-weight: 800; letter-spacing: -0.3px; line-height: 1.2; color: #ffffff; }
.iv-contact { margin-top: 3px; font-size: 11px; color: #cbd5e1; line-height: 1.5; }
.iv-title-block { text-align: right; flex-shrink: 0; }
.iv-title { font-size: 30px; font-weight: 300; letter-spacing: 6px; line-height: 1.1; color: #ffffff; margin-right: -6px; }
.iv-number { margin-top: 4px; font-size: 13px; font-weight: 600; color: var(--iv-accent3); }
.iv-pill { display: inline-flex; align-items: center; gap: 6px; margin-top: 10px; padding: 4px 12px; border-radius: 999px; font-size: 10px; font-weight: 700;
  letter-spacing: 1px; text-transform: uppercase; background: rgba(255,255,255,0.12); color: #ffffff; border: 1px solid rgba(255,255,255,0.4); }
.iv-pill-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--iv-accent3); display: inline-block; }
.iv-meta-row { display: flex; flex-wrap: wrap; gap: 8px 28px; margin-top: 20px; position: relative; z-index: 1; }
.iv-meta-row > div { font-size: 10px; color: #94a3b8; letter-spacing: 1px; text-transform: uppercase; }
.iv-meta-row b { display: block; color: #ffffff; font-size: 13px; font-weight: 600; letter-spacing: 0; text-transform: none; margin-top: 3px; }

.iv-body { padding: 0 40px 24px; }
.iv-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: -44px; position: relative; z-index: 2; }
.iv-card { background: #ffffff; border-radius: 14px; padding: 15px 18px; box-shadow: 0 8px 24px rgba(15,23,42,0.1); border: 1px solid #e2e8f0; }
.iv-card h3 { font-size: 15px; font-weight: 700; margin: 5px 0 9px; }
.iv-kv { display: grid; grid-template-columns: 96px 1fr; gap: 4px 10px; font-size: 11.5px; margin: 0; }
.iv-kv dt { color: #64748b; margin: 0; }
.iv-kv dd { margin: 0; color: #0b1220; font-weight: 500; overflow-wrap: anywhere; }

.iv-section { margin-top: 22px; }
.iv-section-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 9px; }
.iv-vehicle { display: flex; align-items: stretch; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; break-inside: avoid; page-break-inside: avoid; }
.iv-vbar { width: 6px; flex-shrink: 0; background: var(--iv-accent); background: linear-gradient(var(--iv-accent2), var(--iv-accent)); }
.iv-vmain { flex: 1; min-width: 0; padding: 15px 18px 15px 16px; }
.iv-vtitle { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
.iv-vtitle h2 { font-size: 18px; font-weight: 800; letter-spacing: -0.2px; }
.iv-vtitle .price { font-size: 18px; font-weight: 700; }
.iv-specs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 9px 12px; margin-top: 11px; }
.iv-spec { background: #f8fafc; border-radius: 10px; padding: 7px 10px; min-width: 0; }
.iv-spec span { display: block; font-size: 8.5px; color: #64748b; letter-spacing: 1px; text-transform: uppercase; font-weight: 600; }
.iv-spec b { display: block; font-size: 11.5px; font-weight: 600; margin-top: 2px; overflow-wrap: anywhere; }
.iv-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 11px; align-items: center; }
.iv-chip { font-size: 10.5px; padding: 3px 10px; border-radius: 999px; font-weight: 500; color: #0b1220;
  background: var(--iv-tint); border: 1px solid var(--iv-tint-line); }

.iv-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
.iv-table thead { display: table-header-group; }
.iv-table th { font-size: 9.5px; color: #64748b; text-transform: uppercase; letter-spacing: 1.2px; font-weight: 700; text-align: left; padding: 8px 10px; background: #f8fafc; }
.iv-table th:first-child { border-radius: 8px 0 0 8px; }
.iv-table th:last-child { border-radius: 0 8px 8px 0; }
.iv-table td { padding: 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
.iv-table tr { break-inside: avoid; page-break-inside: avoid; }
.iv-table .r { text-align: right; }
.iv-table .c { text-align: center; }

.iv-bottom { break-inside: avoid; page-break-inside: avoid; margin-top: 20px; }
.iv-bottom-grid { display: grid; grid-template-columns: 1fr 300px; gap: 22px; align-items: start; }
.iv-info { margin-bottom: 14px; }
.iv-info p { font-size: 12px; margin-top: 5px; line-height: 1.5; }
.iv-info .small { color: #64748b; font-size: 11px; }
.iv-totals { border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; }
.iv-t-rows { padding: 12px 18px; }
.iv-t-row { display: flex; justify-content: space-between; gap: 12px; font-size: 12px; padding: 4px 0; color: #334155; }
.iv-t-row b { color: #0b1220; font-weight: 600; }
.iv-t-row.minus b { color: #b91c1c; }
.iv-t-row.sub { border-top: 1px solid #e2e8f0; margin-top: 4px; padding-top: 7px; font-weight: 700; color: #0b1220; }
.iv-grand { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 14px 18px; color: #ffffff;
  background: var(--iv-accent); background: linear-gradient(135deg, var(--iv-accent), var(--iv-accent-dark)); }
.iv-grand span { font-size: 10px; letter-spacing: 1.5px; text-transform: uppercase; font-weight: 700; }
.iv-grand b { font-size: 23px; font-weight: 800; letter-spacing: -0.5px; white-space: nowrap; }
.iv-paid { display: flex; justify-content: space-between; gap: 10px; padding: 9px 18px; font-size: 12px; background: var(--iv-tint); }
.iv-paid b { color: var(--iv-accent-dark); font-weight: 700; }
.iv-due { display: flex; justify-content: space-between; gap: 10px; padding: 9px 18px; font-size: 12px; background: #ffffff; font-weight: 600; }
.iv-due.owing { background: #fef2f2; color: #991b1b; border-top: 2px solid #991b1b; font-weight: 700; }

.iv-sign { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 34px; }
.iv-sign > div { border-top: 1.5px solid #94a3b8; padding-top: 6px; font-size: 10.5px; color: #64748b; }
.iv-sign b { display: block; color: #0b1220; font-size: 11px; margin-top: 2px; }
.iv-terms { margin-top: 18px; font-size: 9.5px; color: #64748b; line-height: 1.6; border-top: 1px dashed #cbd5e1; padding-top: 10px; }
.iv-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; font-size: 9.5px; color: #94a3b8; }
.iv-thanks { font-size: 13px; font-weight: 700; color: var(--iv-accent-dark); }
.iv-watermark { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; z-index: 20; }
.iv-watermark div { transform: rotate(-30deg); color: rgba(220,38,38,0.5); font-size: 110px; font-weight: 800; letter-spacing: 8px; border: 9px solid rgba(220,38,38,0.5); border-radius: 16px; padding: 4px 26px; }

/* 80 mm receipt: same look, simplified */
.iv-receipt { width: 80mm; min-height: 0; padding: 0; font-size: 11px; line-height: 1.4; border-radius: 0; }
.iv-receipt .iv-r-head { padding: 12px 12px 14px; text-align: center; color: #ffffff;
  background: #0b1220; background: linear-gradient(135deg, #0b1220 0%, #13233a 65%, var(--iv-accent) 150%); }
.iv-receipt .iv-name { font-size: 15px; font-weight: 800; }
.iv-receipt .iv-r-head .sm { font-size: 9.5px; color: #cbd5e1; }
.iv-receipt .iv-r-head .ttl { margin-top: 6px; font-weight: 300; letter-spacing: 0.3em; font-size: 13px; }
.iv-receipt .iv-r-body { padding: 8px 12px 12px; }
.iv-receipt .rule { border-top: 1px dashed #94a3b8; margin: 6px 0; }
.iv-receipt .row { display: flex; justify-content: space-between; gap: 8px; }
.iv-receipt .grand { display: flex; justify-content: space-between; align-items: center; margin: 6px 0; padding: 7px 9px; border-radius: 8px; color: #ffffff; font-weight: 800; font-size: 14px;
  background: var(--iv-accent); background: linear-gradient(135deg, var(--iv-accent), var(--iv-accent-dark)); }
.iv-receipt .center { text-align: center; }

@media print {
  @page { size: A4; margin: 0; }
  html, body { height: auto !important; overflow: visible !important; background: #ffffff !important; }
  .iv-page { padding: 0 !important; background: #ffffff !important; min-height: 0 !important; }
  .iv-toolbar { display: none !important; }
  .iv-sheet { position: static !important; width: 100% !important; min-height: 0 !important; margin: 0 !important; box-shadow: none !important;
    border-radius: 0 !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .iv-sheet.iv-receipt { width: 80mm !important; }
  .iv-sheet * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}
`}</style>
  )
}

/** CSS variables from the dealer's brand colour: accent, lighter accent, darker accent, soft tint and glow. */
export function brandVars(color: string | null | undefined): React.CSSProperties {
  const accent = safeBrandColor(color)
  return {
    ["--iv-accent" as string]: accent,
    ["--iv-accent2" as string]: shadeHex(accent, 0.25),
    ["--iv-accent3" as string]: shadeHex(accent, 0.55),
    ["--iv-accent-dark" as string]: shadeHex(accent, -0.35),
    ["--iv-tint" as string]: brandTint(accent, 0.09),
    ["--iv-tint-line" as string]: brandTint(accent, 0.3),
    ["--iv-glow" as string]: brandTint(shadeHex(accent, 0.25), 0.35),
  }
}

/** Dark gradient band: logo, dealer details, large light title, number, status pill and a meta row. */
export function InvoiceHero({
  org,
  dealerName,
  addressLine,
  phone,
  title,
  number,
  status,
  meta,
}: {
  org: InvoiceOrganization
  dealerName: string
  addressLine?: string
  phone?: string | null
  title: string
  number: string
  status: string
  meta: Array<[string, string | null | undefined]>
}) {
  const line2 = [phone ? `Tel ${phone}` : null, org.email, org.websiteDisplay].filter(Boolean).join(" · ")
  const line3 = [org.brNumber ? `BR ${org.brNumber}` : null, org.vatNumber ? `VAT ${org.vatNumber}` : null].filter(Boolean).join(" · ")
  return (
    <header className="iv-hero">
      <div className="iv-hero-top">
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
              {addressLine && <div>{addressLine}</div>}
              {line2 && <div>{line2}</div>}
              {line3 && <div>{line3}</div>}
            </div>
          </div>
        </div>
        <div className="iv-title-block">
          <h2 className="iv-title">{title}</h2>
          <p className="iv-number iv-mono">{number}</p>
          <span className="iv-pill" data-testid="invoice-status-pill">
            <span className="iv-pill-dot" aria-hidden="true" />
            {status}
          </span>
        </div>
      </div>
      <div className="iv-meta-row">
        {meta
          .filter(([, value]) => Boolean(value))
          .map(([label, value]) => (
            <div key={label}>
              {label}
              <b>{value}</b>
            </div>
          ))}
      </div>
    </header>
  )
}
