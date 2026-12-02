import { cache } from "react"
import { VehicleStatus } from "@prisma/client"
import { getHostContext } from "@/lib/host-tenant"
import { prisma } from "@/lib/prisma"
import {
  DEFAULT_HERO_INTERVAL_SECONDS,
  estimateMonthlyInstalment,
  parseHeroSlides,
  parseSectionImages,
  parseSocialLinks,
  parseSpotlight,
  parseWhyUs,
  safeAccent,
  type HeroSlide,
  type SectionImages,
  type SocialLinks,
  type Spotlight,
  type WhyUsPoint,
} from "@/lib/storefront-content"

/**
 * Everything the public website needs, for ONE dealership (resolved from the slug or domain in the URL).
 * Every query below is filtered by that dealership's id: a visitor can never see another dealership's data.
 * Server only. Returns only fields that are meant to be public (no costs, no customers, no staff).
 */

export interface PublicModel {
  id: string
  name: string
  brand: string
  tagline: string | null
  description: string | null
  imageUrl: string | null
  gallery: string[]
  price: number
  /** "From Rs. X / month" estimate, null when it cannot be worked out. */
  emi: number | null
  specs: { range: string | null; topSpeed: string | null; chargingTime: string | null; battery: string | null; motor: string | null }
  colors: string[]
  inStock: number
}

export interface PublicShowroom {
  id: string
  name: string
  address: string | null
  phone: string | null
  whatsappNumber: string | null
  mapUrl: string | null
  openingHours: string | null
}

export interface StorefrontData {
  orgId: string
  slug: string
  businessName: string
  phone: string | null
  logoUrl: string | null
  accent: string
  tagline: string | null
  heroSlides: HeroSlide[]
  spotlight: Spotlight
  sectionImages: SectionImages
  whyUs: WhyUsPoint[]
  social: SocialLinks
  heroIntervalSeconds: number
  emiRatePercent: number
  emiTermMonths: number
  models: PublicModel[]
  showrooms: PublicShowroom[]
  suspended: boolean
}

export function normalizeSlug(raw: string): string {
  return decodeURIComponent(raw).toLowerCase().trim()
}

export function displayModelName(brand: string, modelName: string): string {
  const b = brand.trim()
  const m = modelName.trim()
  return b && !m.toLowerCase().startsWith(b.toLowerCase()) ? `${b} ${m}` : m
}

export const getStorefront = cache(async (rawSlug: string): Promise<StorefrontData | null> => {
  const slug = normalizeSlug(rawSlug)
  const org = await prisma.organization.findFirst({
    where: {
      OR: [
        { subdomain: { equals: slug, mode: "insensitive" } },
        { domain: { equals: slug, mode: "insensitive" } },
        { customDomain: { equals: slug, mode: "insensitive" } },
      ],
    },
    select: {
      id: true,
      businessName: true,
      phone: true,
      logoUrl: true,
      subscriptionStatus: true,
      storefrontSettings: true,
    },
  })
  if (!org) return null

  const settings = org.storefrontSettings
  const emiRatePercent = settings?.emiRatePercent ?? 12
  const emiTermMonths = settings?.emiTermMonths ?? 48

  const [models, branches] = await Promise.all([
    prisma.vehicleModel.findMany({
      where: {
        organizationId: org.id,
        OR: [{ showOnWebsite: true }, { vehicles: { some: { organizationId: org.id, status: VehicleStatus.AVAILABLE } } }],
      },
      include: {
        vehicles: { where: { organizationId: org.id, status: VehicleStatus.AVAILABLE }, select: { color: true } },
      },
      orderBy: { defaultPrice: "asc" },
    }),
    prisma.branch.findMany({
      where: { organizationId: org.id, showOnWebsite: true },
      orderBy: { createdAt: "asc" },
    }),
  ])

  return {
    orgId: org.id,
    slug,
    businessName: org.businessName,
    phone: org.phone,
    logoUrl: org.logoUrl,
    accent: safeAccent(settings?.accentColor),
    tagline: settings?.tagline ?? null,
    heroSlides: parseHeroSlides(settings?.heroSlides),
    spotlight: parseSpotlight(settings?.spotlight),
    sectionImages: parseSectionImages(settings?.sectionImages),
    whyUs: parseWhyUs(settings?.whyUs),
    social: parseSocialLinks(settings?.socialLinks),
    heroIntervalSeconds: settings?.heroIntervalSeconds ?? DEFAULT_HERO_INTERVAL_SECONDS,
    emiRatePercent,
    emiTermMonths,
    suspended: org.subscriptionStatus === "Suspended",
    models: models.map((m) => {
      const stockColors = m.vehicles.map((v) => v.color).filter((c): c is string => Boolean(c?.trim()))
      return {
        id: m.id,
        name: displayModelName(m.brand, m.modelName),
        brand: m.brand,
        tagline: m.tagline,
        description: m.description,
        imageUrl: m.imageUrl,
        gallery: m.galleryUrls,
        price: m.defaultPrice,
        emi: estimateMonthlyInstalment(m.defaultPrice, m.minDownPayment, emiRatePercent, emiTermMonths),
        specs: {
          range: m.rangePerCharge || m.range,
          topSpeed: m.topSpeed,
          chargingTime: m.chargingTime,
          battery: m.batteryCapacity,
          motor: m.motorPower,
        },
        colors: Array.from(new Set([...m.colors, ...stockColors].map((c) => c.trim()).filter(Boolean))),
        inStock: m.vehicles.length,
      }
    }),
    showrooms: branches.map((b) => ({
      id: b.id,
      name: b.name,
      address: b.location,
      phone: b.contactNumber,
      whatsappNumber: b.whatsappNumber,
      mapUrl: b.mapUrl,
      openingHours: b.openingHours,
    })),
  }
})

/** Where this site's pages live in the visitor's address bar: "" on the dealership's own domain, /site/<slug> elsewhere. */
export async function getSiteBase(slug: string): Promise<string> {
  const host = await getHostContext()
  return host.info.kind === "custom" ? "" : `/site/${encodeURIComponent(normalizeSlug(slug))}`
}
