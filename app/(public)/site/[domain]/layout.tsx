import { Suspense } from "react"
import type { CSSProperties } from "react"
import { DealershipNotFoundView } from "@/components/storefront/not-found-view"
import { LeadDialogProvider } from "@/components/site/lead-dialog"
import { SiteHeader } from "@/components/site/site-header"
import { SiteFooter } from "@/components/site/site-footer"
import { readableOn } from "@/lib/storefront-content"
import { getSiteBase, getStorefront, normalizeSlug } from "@/lib/storefront-data"

export const instant = false

async function SiteFrame({ params, children }: { params: Promise<{ domain: string }>; children: React.ReactNode }) {
  const { domain } = await params
  const site = await getStorefront(domain)
  if (!site) return <DealershipNotFoundView domain={normalizeSlug(domain)} />
  if (site.suspended) return <DealershipNotFoundView domain={normalizeSlug(domain)} isSuspended dealershipName={site.businessName} />

  const base = await getSiteBase(domain)
  const style = {
    "--sf-accent": site.accent,
    "--sf-on-accent": readableOn(site.accent),
    "--sf-accent-soft": `color-mix(in oklab, ${site.accent} 12%, white)`,
    "--sf-accent-text": `color-mix(in oklab, ${site.accent} 62%, black)`,
    colorScheme: "light",
  } as CSSProperties

  return (
    <div style={style} className="min-h-screen bg-white font-sans text-neutral-950 antialiased">
      <a href="#main" className="sr-only z-50 rounded-full bg-white px-4 py-2 text-sm font-semibold text-neutral-950 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to content
      </a>
      <LeadDialogProvider slug={site.slug} models={site.models.map((m) => ({ id: m.id, name: m.name }))} showrooms={site.showrooms.map((s) => ({ id: s.id, name: s.name }))}>
        <SiteHeader base={base} name={site.businessName} logoUrl={site.logoUrl} />
        <main id="main">{children}</main>
        <SiteFooter name={site.businessName} phone={site.phone ?? site.showrooms[0]?.phone ?? null} social={site.social} tagline={site.tagline} />
      </LeadDialogProvider>
    </div>
  )
}

export default function SiteLayout({ params, children }: { params: Promise<{ domain: string }>; children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-white" aria-busy="true" />}>
      <SiteFrame params={params}>{children}</SiteFrame>
    </Suspense>
  )
}
