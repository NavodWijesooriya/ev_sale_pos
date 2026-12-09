import * as React from "react"
import { Phone } from "lucide-react"
import {
  FALLBACK_BRAND_COLOR,
  FALLBACK_SECONDARY_COLOR,
  brandTint,
  safeBrandColor,
  shadeHex,
  type InvoiceOrganization,
} from "@/lib/invoice-branding"

/** The two letterhead colours of an organization, validated, with their derived shades. */
export function letterheadColors(org: Pick<InvoiceOrganization, "primaryColor" | "secondaryColor">) {
  const primary = safeBrandColor(org.primaryColor, FALLBACK_BRAND_COLOR)
  const secondary = safeBrandColor(org.secondaryColor, FALLBACK_SECONDARY_COLOR)
  return {
    primary,
    deep: shadeHex(primary, -0.25),
    blue: shadeHex(primary, 0.14),
    secondary,
    goldLight: shadeHex(secondary, 0.45),
    goldDark: shadeHex(secondary, -0.15),
  }
}

/** CSS variables for the letterhead colours (used by the stylesheet). */
export function brandVars(org: Pick<InvoiceOrganization, "primaryColor" | "secondaryColor">): React.CSSProperties {
  const c = letterheadColors(org)
  return {
    ["--iv-primary" as string]: c.primary,
    ["--iv-deep" as string]: c.deep,
    ["--iv-blue" as string]: c.blue,
    ["--iv-gold" as string]: c.secondary,
    ["--iv-gold-2" as string]: c.goldLight,
    ["--iv-tint" as string]: brandTint(c.primary, 0.07),
    ["--iv-gold-tint" as string]: brandTint(c.secondary, 0.14),
    ["--iv-gold-line" as string]: brandTint(c.secondary, 0.5),
  }
}

/** Compact A4 layout (print, PDF export and the pre-print measurement): body 11px, labels 9px, tighter spacing. */
function compactCss(prefix: string): string {
  const prefixes = prefix.split(",").map((p) => p.trim())
  const rules: Array<[string, string]> = [
    ["", "font-size: 11px; line-height: 1.35;"],
    [" .iv-label", "font-size: 9px; letter-spacing: 1.1px;"],
    [" .iv-lh-top", "height: 110px;"],
    [" .iv-lh-logo", "left: 24px; top: 14px; max-height: 52px; max-width: 220px;"],
    [" .iv-lh-name", "left: 24px; top: 26px; font-size: 20px;"],
    [" .iv-lh-doc", "right: 24px; top: 14px;"],
    [" .iv-lh-doc .type", "font-size: 22px; letter-spacing: 5px; margin-right: -5px;"],
    [" .iv-lh-doc .no", "font-size: 11.5px; margin-top: 2px;"],
    [" .iv-pill", "margin-top: 5px; padding: 2px 10px; font-size: 9px;"],
    [" .iv-contact", "padding: 5px 24px 7px; gap: 12px;"],
    [" .iv-contact .addr", "font-size: 9.5px; line-height: 1.4;"],
    [" .iv-phone", "font-size: 12px;"],
    [" .iv-phone i", "width: 18px; height: 18px;"],
    [" .iv-lh-bottom", "height: 50px; margin-top: 4px;"],
    [" .iv-lh-bottom .pb", "right: 24px; bottom: 8px;"],
    [" .iv-body", "padding: 10px 24px 2px;"],
    [" .iv-meta", "border-radius: 9px;"],
    [" .iv-meta > div", "padding: 5px 10px; font-size: 9px; letter-spacing: 0.8px;"],
    [" .iv-meta b", "font-size: 11px; margin-top: 1px;"],
    [" .iv-cards", "gap: 10px; margin-top: 8px;"],
    [" .iv-card", "padding: 7px 12px; border-radius: 10px;"],
    [" .iv-card h3", "font-size: 13px; margin: 2px 0 5px;"],
    [" .iv-kv", "font-size: 10.5px; gap: 2px 8px; grid-template-columns: 88px 1fr;"],
    [" .iv-section", "margin-top: 9px;"],
    [" .iv-section-head", "margin-bottom: 5px;"],
    [" .iv-vehicle", "border-radius: 10px;"],
    [" .iv-v-top", "padding: 6px 12px;"],
    [" .iv-v-top h2", "font-size: 14px;"],
    [" .iv-v-top .price", "font-size: 14px;"],
    [" .iv-specs", "gap: 5px 10px; padding: 7px 12px 8px;"],
    [" .iv-spec", "padding: 3px 8px; border-radius: 7px;"],
    [" .iv-spec span", "font-size: 8.5px; letter-spacing: 0.8px;"],
    [" .iv-spec b", "font-size: 10.5px; margin-top: 0;"],
    [" .iv-chips", "margin-top: 6px; gap: 5px;"],
    [" .iv-chip", "height: 18px; line-height: 14px; font-size: 9.5px; padding: 0 8px;"],
    [" .iv-table", "font-size: 10.5px;"],
    [" .iv-table th", "padding: 4px 8px; font-size: 9px;"],
    [" .iv-table td", "padding: 3px 8px;"],
    [" .iv-bottom", "margin-top: 9px;"],
    [" .iv-bottom-grid", "grid-template-columns: 1fr 270px; gap: 16px;"],
    [" .iv-info", "margin-bottom: 0;"],
    [" .iv-info p", "font-size: 10.5px; margin-top: 3px; line-height: 1.35;"],
    [" .iv-info .small", "font-size: 9.5px;"],
    [" .iv-totals", "border-radius: 11px;"],
    [" .iv-t-rows", "padding: 4px 14px;"],
    [" .iv-t-row", "font-size: 10.5px; padding: 2px 0;"],
    [" .iv-t-row.sub", "margin-top: 3px; padding-top: 4px;"],
    [" .iv-grand", "padding: 8px 14px;"],
    [" .iv-grand span", "font-size: 9px;"],
    [" .iv-grand b", "font-size: 18px;"],
    [" .iv-paid", "padding: 5px 14px; font-size: 10.5px;"],
    [" .iv-due", "padding: 5px 14px; font-size: 10.5px;"],
    [" .iv-sign", "margin-top: 16px; gap: 28px;"],
    [" .iv-sign > div", "padding-top: 4px; font-size: 9px;"],
    [" .iv-sign b", "font-size: 10px; margin-top: 1px;"],
    [" .iv-terms", "margin-top: 6px; font-size: 8px; line-height: 1.4; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;"],
    [" .iv-thanks", "margin-top: 4px; font-size: 10.5px;"],
    [" .iv-frame", "min-height: var(--iv-frame-h, 297mm);"],
  ]
  return rules.map(([suffix, decl]) => `${prefixes.map((p) => p + suffix).join(", ")} { ${decl} }`).join("\n")
}

/**
 * Fits the A4 sheet on one printed page. Just before the browser prints it switches the sheet to the compact layout
 * at the printable width (190 mm) and measures it: up to 10% too tall it is scaled down to fit; taller still, it
 * flows onto more pages (page numbers, letterhead footer on the last page only).
 */
export function useA4PrintFit(ref: React.RefObject<HTMLElement | null>) {
  React.useEffect(() => {
    const MM = 96 / 25.4
    const onBefore = () => {
      const el = ref.current
      if (!el || !el.classList.contains("iv-a4")) return
      el.classList.add("iv-compact")
      el.style.width = "190mm"
      el.style.setProperty("--iv-frame-h", "0px")
      const height = el.scrollHeight
      el.style.removeProperty("--iv-frame-h")
      el.style.removeProperty("width")
      const avail = 274 * MM - 2
      if (height <= avail) return
      const scale = avail / height
      if (scale >= 0.9) {
        el.classList.add("iv-fit")
        el.style.zoom = String(scale)
        el.style.setProperty("--iv-fit-h", `${(274 / scale).toFixed(2)}mm`)
      } else {
        el.classList.add("iv-multi")
        document.body.style.setProperty("page", "iv-a4-multi")
      }
    }
    const onAfter = () => {
      const el = ref.current
      if (!el) return
      el.classList.remove("iv-compact", "iv-fit", "iv-multi")
      el.style.removeProperty("zoom")
      el.style.removeProperty("--iv-fit-h")
      document.body.style.removeProperty("page")
    }
    window.addEventListener("beforeprint", onBefore)
    window.addEventListener("afterprint", onAfter)
    return () => {
      window.removeEventListener("beforeprint", onBefore)
      window.removeEventListener("afterprint", onAfter)
    }
  }, [ref])
}

/**
 * One stylesheet for the invoice and receipt. `data-keep` stops the PDF export (html2canvas) from stripping it with
 * the app's other stylesheets, so the PDF looks like the screen. Plain CSS only (no oklch / lab / color-mix).
 *
 * Print: A4 with 10mm margins; the compact layout (also used for the PDF) fits a normal sale on ONE page and
 * useA4PrintFit scales it down up to 10% as a safety net. Only a longer document goes to page 2+, where the page
 * number strip comes from @page margin boxes (Chrome 131+) and the letterhead footer shows on the last page only. Colours are forced on
 * and every key figure also has a text label, so a black & white print stays readable. Totals / signatures never split.
 */
export function InvoiceStyles({ primary }: { primary: string }) {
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
.iv-label { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.4px; color: #64748b; }
.iv-muted { color: #64748b; }
.iv-money { white-space: nowrap; font-variant-numeric: tabular-nums; }
.iv-mono { font-family: ui-monospace, SFMono-Regular, Consolas, "Courier New", monospace; }

/* letterhead frame: header and footer repeat on every printed page */
.iv-frame { width: 100%; min-height: var(--iv-frame-h, 297mm); border-collapse: collapse; border-spacing: 0; table-layout: fixed; }
.iv-frame > thead { display: table-header-group; }
.iv-frame > tfoot { display: table-footer-group; }
.iv-frame > thead > tr > td, .iv-frame > tfoot > tr > td { padding: 0; }
.iv-frame > tbody > tr > td { padding: 0; vertical-align: top; height: 100%; }

.iv-lh-top { position: relative; height: 150px; }
.iv-lh-top svg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.iv-lh-logo { position: absolute; left: 38px; top: 30px; max-height: 70px; max-width: 280px; object-fit: contain; }
.iv-lh-name { position: absolute; left: 38px; top: 38px; max-width: 330px; font-size: 24px; font-weight: 800; letter-spacing: -0.3px; line-height: 1.15; color: var(--iv-primary); }
.iv-lh-doc { position: absolute; right: 38px; top: 26px; text-align: right; color: #ffffff; z-index: 2; }
.iv-lh-doc .type { font-size: 28px; font-weight: 300; letter-spacing: 6px; line-height: 1.15; margin-right: -6px; }
.iv-lh-doc .no { font-size: 13px; color: var(--iv-gold-2); margin-top: 4px; font-weight: 700; }
.iv-pill { display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; padding: 3px 12px; border-radius: 999px; font-size: 10px; font-weight: 700;
  letter-spacing: 1px; text-transform: uppercase; background: rgba(255,255,255,0.15); color: #ffffff; border: 1px solid var(--iv-gold-line); }
.iv-pill::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #4ade80; }

.iv-contact { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 10px 40px 12px; border-bottom: 2px solid var(--iv-gold); }
.iv-contact .addr { font-size: 10.5px; color: #64748b; line-height: 1.5; }
.iv-contact .addr b { color: var(--iv-primary); font-weight: 700; }
.iv-phones { display: flex; gap: 18px; flex-shrink: 0; }
.iv-phone { display: flex; align-items: center; gap: 7px; font-weight: 800; color: var(--iv-primary); font-size: 14px; white-space: nowrap; }
.iv-phone i { width: 22px; height: 22px; border-radius: 50%; background: var(--iv-primary); display: flex; align-items: center; justify-content: center; }

.iv-lh-bottom { position: relative; height: 70px; margin-top: 8px; }
.iv-lh-bottom svg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.iv-lh-bottom .pb { position: absolute; right: 40px; bottom: 12px; font-size: 9px; color: rgba(255,255,255,0.8); z-index: 2; }

.iv-body { padding: 16px 40px 6px; }
.iv-meta { display: flex; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
.iv-meta > div { flex: 1; min-width: 0; padding: 9px 14px; font-size: 9.5px; color: #64748b; letter-spacing: 1px; text-transform: uppercase; font-weight: 600; border-right: 1px solid #e2e8f0; }
.iv-meta > div:last-child { border-right: none; }
.iv-meta b { display: block; color: #0b1220; font-size: 12.5px; font-weight: 600; letter-spacing: 0; text-transform: none; margin-top: 2px; overflow-wrap: anywhere; }

.iv-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 12px; }
.iv-card { background: #f6f8fc; border-radius: 14px; padding: 11px 18px; border-left: 4px solid var(--iv-primary); }
.iv-card.gold { border-left-color: var(--iv-gold); }
.iv-card h3 { font-size: 15px; font-weight: 700; margin: 5px 0 9px; color: var(--iv-primary); }
.iv-kv { display: grid; grid-template-columns: 96px 1fr; gap: 4px 10px; font-size: 11.5px; margin: 0; }
.iv-kv dt { color: #64748b; margin: 0; }
.iv-kv dd { margin: 0; color: #0b1220; font-weight: 500; overflow-wrap: anywhere; }

.iv-section { margin-top: 14px; }
.iv-section-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 9px; }
.iv-vehicle { border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; break-inside: avoid; page-break-inside: avoid; }
.iv-v-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; color: #ffffff; padding: 11px 18px;
  background: var(--iv-primary); background: linear-gradient(90deg, var(--iv-primary), var(--iv-blue)); }
.iv-v-top h2 { font-size: 17px; font-weight: 800; letter-spacing: -0.2px; }
.iv-v-top .price { font-size: 17px; font-weight: 700; color: var(--iv-gold-2); }
.iv-specs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px 14px; padding: 10px 16px 12px; }
.iv-spec { background: #f6f8fc; border-radius: 10px; padding: 7px 10px; min-width: 0; }
.iv-spec span { display: block; font-size: 9px; color: #64748b; letter-spacing: 1px; text-transform: uppercase; font-weight: 600; }
.iv-spec b { display: block; font-size: 11.5px; font-weight: 600; margin-top: 2px; overflow-wrap: anywhere; }
.iv-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; align-items: center; }
.iv-chip { display: inline-flex; align-items: center; height: 20px; line-height: 16px; font-size: 10.5px; padding: 0 10px; border-radius: 999px; font-weight: 600; color: #7a5c0a; background: var(--iv-gold-tint); border: 1px solid var(--iv-gold-line); }

.iv-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
.iv-table thead { display: table-header-group; }
.iv-table th { font-size: 9.5px; color: var(--iv-primary); text-transform: uppercase; letter-spacing: 1.2px; font-weight: 700; text-align: left; padding: 8px 10px; border-bottom: 2px solid var(--iv-primary); }
.iv-table td { padding: 7px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
.iv-table tr { break-inside: avoid; page-break-inside: avoid; }
.iv-table .r { text-align: right; }

.iv-bottom { break-inside: avoid; page-break-inside: avoid; margin-top: 14px; }
.iv-bottom-grid { display: grid; grid-template-columns: 1fr 300px; gap: 22px; align-items: start; }
.iv-info { margin-bottom: 8px; }
.iv-info p { font-size: 12px; margin-top: 5px; line-height: 1.5; }
.iv-info .small { color: #64748b; font-size: 11px; }
.iv-totals { border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; }
.iv-t-rows { padding: 8px 18px; }
.iv-t-row { display: flex; justify-content: space-between; gap: 12px; font-size: 12px; padding: 4px 0; color: #334155; }
.iv-t-row b { color: #0b1220; font-weight: 600; }
.iv-t-row.minus b { color: #b91c1c; }
.iv-t-row.sub { border-top: 1px solid #e2e8f0; margin-top: 4px; padding-top: 7px; font-weight: 700; color: #0b1220; }
.iv-grand { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 14px 18px; color: #ffffff; border-top: 3px solid var(--iv-gold);
  background: var(--iv-primary); background: linear-gradient(90deg, var(--iv-primary), var(--iv-blue)); }
.iv-grand span { font-size: 10px; letter-spacing: 1.5px; text-transform: uppercase; font-weight: 700; }
.iv-grand b { font-size: 23px; font-weight: 800; color: var(--iv-gold-2); white-space: nowrap; }
.iv-paid { display: flex; justify-content: space-between; gap: 10px; padding: 9px 18px; font-size: 12px; background: var(--iv-tint); }
.iv-paid b { color: var(--iv-primary); font-weight: 700; }
.iv-due { display: flex; justify-content: space-between; gap: 10px; padding: 9px 18px; font-size: 12px; background: #ffffff; font-weight: 600; }
.iv-due.owing { background: #fef2f2; color: #991b1b; border-top: 2px solid #991b1b; font-weight: 700; }

.iv-sign { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 22px; }
.iv-sign > div { border-top: 1.5px solid #94a3b8; padding-top: 6px; font-size: 10.5px; color: #64748b; }
.iv-sign b { display: block; color: #0b1220; font-size: 11px; margin-top: 2px; }
.iv-sheet .iv-terms { margin-top: 12px; font-size: 9.5px; color: #64748b; line-height: 1.6; }
.iv-sheet .iv-thanks { margin-top: 10px; font-size: 13px; font-weight: 800; color: var(--iv-primary); }
.iv-thanks span { color: var(--iv-gold); }
.iv-watermark { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; z-index: 20; }
.iv-watermark div { transform: rotate(-30deg); color: rgba(220,38,38,0.5); font-size: 110px; font-weight: 800; letter-spacing: 8px; border: 9px solid rgba(220,38,38,0.5); border-radius: 16px; padding: 4px 26px; }

/* 80 mm receipt: same colours and logo, simplified */
.iv-receipt { width: 80mm; min-height: 0; padding: 0; font-size: 11px; line-height: 1.4; border-radius: 0; }
.iv-receipt .iv-r-head { padding: 12px 12px 12px; text-align: center; color: #ffffff; border-bottom: 3px solid var(--iv-gold);
  background: var(--iv-primary); background: linear-gradient(135deg, var(--iv-deep), var(--iv-blue)); }
.iv-receipt .iv-r-logo { display: block; margin: 0 auto 6px; max-height: 40px; max-width: 60mm; object-fit: contain; background: #ffffff; border-radius: 6px; padding: 3px 6px; }
.iv-receipt .iv-r-name { font-size: 15px; font-weight: 800; }
.iv-receipt .iv-r-head .sm { font-size: 9.5px; color: #dbe5f5; }
.iv-receipt .iv-r-head .ttl { margin-top: 6px; font-weight: 300; letter-spacing: 0.3em; font-size: 13px; color: var(--iv-gold-2); }
.iv-receipt .iv-r-body { padding: 8px 12px 12px; }
.iv-receipt .rule { border-top: 1px dashed #94a3b8; margin: 6px 0; }
.iv-receipt .row { display: flex; justify-content: space-between; gap: 8px; }
.iv-receipt .grand { display: flex; justify-content: space-between; align-items: center; margin: 6px 0; padding: 7px 9px; border-radius: 8px; color: #ffffff; font-weight: 800; font-size: 14px; border-bottom: 3px solid var(--iv-gold);
  background: var(--iv-primary); background: linear-gradient(90deg, var(--iv-primary), var(--iv-blue)); }
.iv-receipt .center { text-align: center; }

${compactCss(".iv-sheet.iv-a4.iv-compact, .iv-sheet.iv-a4.pdf-export")}

@media print {
  @page { size: A4; margin: 10mm; }
  @page iv-a4-multi {
    size: A4;
    margin: 10mm 10mm 14mm 10mm;
    @bottom-left { content: "Page " counter(page) " of " counter(pages); background: ${primary}; color: rgba(255,255,255,0.85); font-size: 9px; padding-left: 4mm; text-align: left; }
    @bottom-center { content: ""; background: ${primary}; }
    @bottom-right { content: "Powered by Code GN"; background: ${primary}; color: rgba(255,255,255,0.85); font-size: 9px; padding-right: 4mm; text-align: right; }
  }
  html, body { height: auto !important; overflow: visible !important; background: #ffffff !important; }
  .iv-page { padding: 0 !important; background: #ffffff !important; min-height: 0 !important; }
  .iv-page, .iv-page * { visibility: visible !important; }
  .iv-toolbar { display: none !important; }
  .iv-sheet { position: static !important; width: 100% !important; min-height: 0 !important; margin: 0 !important; box-shadow: none !important;
    border-radius: 0 !important; overflow: visible !important; }
  ${compactCss(".iv-sheet.iv-a4")}
  .iv-sheet.iv-a4 { --iv-frame-h: 274mm; }
  .iv-sheet.iv-a4.iv-fit { --iv-frame-h: var(--iv-fit-h, 274mm); }
  .iv-sheet.iv-a4 .iv-lh-bottom .pb { display: none; }
  .iv-sheet.iv-a4.iv-multi { --iv-frame-h: 0px; }
  .iv-sheet.iv-a4.iv-multi .iv-frame > tfoot { display: table-row-group; }
  .iv-sheet.iv-receipt { width: 80mm !important; }
  .iv-sheet, .iv-sheet * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}
`}</style>
  )
}

/** Blue + gold swoosh header with the logo (or the dealer name as text), title block and contact strip. */
export function LetterheadTop({
  org,
  dealerName,
  title,
  number,
  status,
  addressLine,
  phones,
}: {
  org: InvoiceOrganization
  dealerName: string
  title: string
  number: string
  status: string
  addressLine?: string
  phones: string[]
}) {
  const c = letterheadColors(org)
  const tagline = org.tagline?.trim()
  const line1 = [addressLine].filter(Boolean).join("")
  const line2 = [org.websiteDisplay, org.email, org.brNumber ? `BR: ${org.brNumber}` : null, org.vatNumber ? `VAT: ${org.vatNumber}` : null]
    .filter(Boolean)
    .join(" · ")
  return (
    <>
      <div className="iv-lh-top">
        <svg viewBox="0 0 800 150" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="iv-nv" x1="0" x2="1">
              <stop offset="0" stopColor={c.deep} />
              <stop offset="1" stopColor={c.blue} />
            </linearGradient>
            <linearGradient id="iv-gd" x1="0" x2="1">
              <stop offset="0" stopColor={c.goldDark} />
              <stop offset="0.5" stopColor={c.goldLight} />
              <stop offset="1" stopColor={c.secondary} />
            </linearGradient>
          </defs>
          <path d="M470 0 H800 V118 C700 108 600 120 520 140 C560 90 520 40 470 0 Z" fill="url(#iv-nv)" />
          <path d="M0 132 C200 112 420 150 800 104 L800 112 C430 158 200 122 0 142 Z" fill="url(#iv-gd)" />
          <path d="M0 146 C220 126 440 162 800 120 L800 124 C440 166 220 132 0 150 Z" fill={c.primary} opacity="0.9" />
          <path d="M0 6 C200 18 360 0 470 4 L470 7 C360 4 200 22 0 10 Z" fill="url(#iv-gd)" opacity="0.8" />
        </svg>
        {org.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="iv-lh-logo" src={org.logoUrl} alt={dealerName} />
        ) : (
          <div className="iv-lh-name">{dealerName}</div>
        )}
        <div className="iv-lh-doc">
          <div className="type">{title}</div>
          <div className="no iv-mono">{number}</div>
          <span className="iv-pill" data-testid="invoice-status-pill">
            {status}
          </span>
        </div>
      </div>
      <div className="iv-contact">
        <div className="addr">
          {(tagline || line1) && (
            <div>
              {tagline && <b>{tagline}</b>}
              {tagline && line1 ? " · " : ""}
              {line1}
            </div>
          )}
          {line2 && <div>{line2}</div>}
        </div>
        {phones.length > 0 && (
          <div className="iv-phones">
            {phones.slice(0, 2).map((p) => (
              <div key={p} className="iv-phone">
                <i>
                  <Phone size={11} color="#ffffff" />
                </i>
                {p}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

/** Blue swoosh footer. The page number is printed by the @page margin box; this copy is for the screen and PDF. */
export function LetterheadBottom({ org }: { org: InvoiceOrganization }) {
  const c = letterheadColors(org)
  return (
    <div className="iv-lh-bottom">
      <svg viewBox="0 0 800 70" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="iv-nv2" x1="0" x2="1">
            <stop offset="0" stopColor={c.deep} />
            <stop offset="1" stopColor={c.blue} />
          </linearGradient>
          <linearGradient id="iv-gd2" x1="0" x2="1">
            <stop offset="0" stopColor={c.goldDark} />
            <stop offset="0.5" stopColor={c.goldLight} />
            <stop offset="1" stopColor={c.secondary} />
          </linearGradient>
        </defs>
        <path d="M0 22 C260 2 520 34 800 8 L800 70 L0 70 Z" fill="url(#iv-nv2)" />
        <path d="M0 16 C260 -4 520 28 800 2 L800 8 C520 34 260 2 0 22 Z" fill="url(#iv-gd2)" />
      </svg>
      <div className="pb">Powered by Code GN</div>
    </div>
  )
}

/** Header + body + footer in one table so the letterhead repeats on every printed page. */
export function LetterheadFrame({ top, bottom, children }: { top: React.ReactNode; bottom: React.ReactNode; children: React.ReactNode }) {
  return (
    <table className="iv-frame">
      <thead>
        <tr>
          <td>{top}</td>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>{children}</td>
        </tr>
      </tbody>
      <tfoot>
        <tr>
          <td>{bottom}</td>
        </tr>
      </tfoot>
    </table>
  )
}
