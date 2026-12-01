import type { Metadata } from "next"
import { HeroCarousel } from "@/components/site/hero-carousel"
import { CompareModels, FeatureSpotlight, ModelsGrid, QuickActions, Showrooms, WhyUs } from "@/components/site/sections"
import { getSiteBase, getStorefront } from "@/lib/storefront-data"

export const instant = false

interface PageProps {
  params: Promise<{ domain: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { domain } = await params
  const site = await getStorefront(domain)
  if (!site || site.suspended) return { title: "Dealership not found", robots: { index: false } }
  const title = `${site.businessName} | Electric bikes and scooters in Sri Lanka`
  const description = site.tagline || `Explore electric bikes and scooters, prices and easy finance at ${site.businessName}. Book a test ride today.`
  const image = site.heroSlides.find((s) => s.imageUrl)?.imageUrl || site.models.find((m) => m.imageUrl)?.imageUrl || site.logoUrl
  return {
    title,
    description,
    openGraph: { title, description, type: "website", siteName: site.businessName, ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, description },
  }
}

export default async function SiteHomePage({ params }: PageProps) {
  const { domain } = await params
  const site = await getStorefront(domain)
  if (!site || site.suspended) return null // the layout shows the "not found" screen
  const base = await getSiteBase(domain)

  return (
    <>
      <HeroCarousel
        slides={site.heroSlides}
        base={base}
        intervalSeconds={site.heroIntervalSeconds}
        fallbackHeadline={site.businessName}
        fallbackSubline={site.tagline || "Electric bikes and scooters. Honest prices. Easy finance."}
      />
      <QuickActions base={base} />
      <ModelsGrid models={site.models} base={base} emiTerm={site.emiTermMonths} />
      <CompareModels models={site.models} />
      <FeatureSpotlight spotlight={site.spotlight} base={base} />
      <WhyUs points={site.whyUs} name={site.businessName} image={site.sectionImages.whyUs} />
      <Showrooms showrooms={site.showrooms} fallbackPhone={site.phone} image={site.sectionImages.showroom} />
    </>
  )
}
