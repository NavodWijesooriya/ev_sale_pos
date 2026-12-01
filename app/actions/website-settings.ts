"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireOwner } from "@/lib/authorize"
import { prisma } from "@/lib/prisma"
import {
  DEFAULT_HERO_INTERVAL_SECONDS,
  MAX_GALLERY_IMAGES,
  parseHeroSlides,
  parseSectionImages,
  parseSocialLinks,
  parseSpotlight,
  parseWhyUs,
  safeAccent,
  storefrontContentSchema,
  type StorefrontContent,
} from "@/lib/storefront-content"

/** Settings → Website. Owner only; everything is scoped to the owner's own dealership. */

type Result = { success: true; message: string } | { success: false; error: string }

/** An uploaded image is only accepted if it sits in this dealership's own folder of the public bucket. */
function isOwnImage(orgId: string, url: string): boolean {
  return url === "" || (url.startsWith("https://") && url.includes(`/storage/v1/object/public/public-media/${orgId}/`))
}

function fail(error: unknown, fallback: string): Result {
  if (error instanceof z.ZodError) return { success: false, error: error.issues[0]?.message ?? fallback }
  return { success: false, error: error instanceof Error ? error.message : fallback }
}

function refreshSite(slugs: Array<string | null | undefined>) {
  revalidatePath("/dashboard/settings/website")
  for (const slug of slugs) if (slug) revalidatePath(`/site/${encodeURIComponent(slug)}`, "layout")
}

export interface WebsiteSettingsData {
  logoUrl: string
  content: StorefrontContent
  models: Array<{
    id: string
    name: string
    price: number
    showOnWebsite: boolean
    tagline: string
    description: string
    colors: string
    galleryUrls: string[]
    imageUrl: string
    inStock: number
  }>
  branches: Array<{ id: string; name: string; location: string; contactNumber: string; whatsappNumber: string; mapUrl: string; openingHours: string; showOnWebsite: boolean }>
  siteUrl: string | null
}

export async function getWebsiteSettings(): Promise<WebsiteSettingsData> {
  const owner = await requireOwner()
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: owner.organizationId },
    select: {
      logoUrl: true,
      subdomain: true,
      customDomain: true,
      storefrontSettings: true,
      branches: { orderBy: { createdAt: "asc" } },
      vehicleModels: {
        orderBy: { defaultPrice: "asc" },
        include: { _count: { select: { vehicles: { where: { status: "AVAILABLE" } } } } },
      },
    },
  })
  const s = org.storefrontSettings
  return {
    logoUrl: org.logoUrl ?? "",
    content: {
      accentColor: safeAccent(s?.accentColor),
      tagline: s?.tagline ?? "",
      heroSlides: parseHeroSlides(s?.heroSlides),
      spotlight: parseSpotlight(s?.spotlight),
      whyUs: parseWhyUs(s?.whyUs),
      socialLinks: parseSocialLinks(s?.socialLinks),
      sectionImages: parseSectionImages(s?.sectionImages),
      heroIntervalSeconds: s?.heroIntervalSeconds ?? DEFAULT_HERO_INTERVAL_SECONDS,
      emiRatePercent: s?.emiRatePercent ?? 12,
      emiTermMonths: s?.emiTermMonths ?? 48,
    },
    models: org.vehicleModels.map((m) => ({
      id: m.id,
      name: `${m.brand} ${m.modelName}`,
      price: m.defaultPrice,
      showOnWebsite: m.showOnWebsite,
      tagline: m.tagline ?? "",
      description: m.description ?? "",
      colors: m.colors.join(", "),
      galleryUrls: m.galleryUrls,
      imageUrl: m.imageUrl ?? "",
      inStock: m._count.vehicles,
    })),
    branches: org.branches.map((b) => ({
      id: b.id,
      name: b.name,
      location: b.location ?? "",
      contactNumber: b.contactNumber ?? "",
      whatsappNumber: b.whatsappNumber ?? "",
      mapUrl: b.mapUrl ?? "",
      openingHours: b.openingHours ?? "",
      showOnWebsite: b.showOnWebsite,
    })),
    siteUrl: org.customDomain ? `https://${org.customDomain}` : org.subdomain ? `/site/${org.subdomain}` : null,
  }
}

/** Saves the site-wide content: logo, accent colour, slides, spotlight, "why us", social links, EMI settings. */
export async function saveWebsiteContent(input: { logoUrl: string; content: StorefrontContent }): Promise<Result> {
  try {
    const owner = await requireOwner()
    const content = storefrontContentSchema.parse(input.content)
    const logoUrl = z.string().trim().max(600).parse(input.logoUrl)

    const images = [logoUrl, content.spotlight.imageUrl, content.sectionImages.whyUs.url, content.sectionImages.showroom.url, ...content.heroSlides.flatMap((s) => [s.imageUrl, s.mobileImageUrl])]
    if (images.some((url) => !isOwnImage(owner.organizationId, url))) {
      return { success: false, error: "One of the images was not uploaded through this dashboard. Please upload it again." }
    }

    const data = {
      accentColor: content.accentColor,
      tagline: content.tagline || null,
      heroSlides: content.heroSlides,
      spotlight: content.spotlight,
      whyUs: content.whyUs,
      socialLinks: content.socialLinks,
      sectionImages: content.sectionImages,
      heroIntervalSeconds: Math.round(content.heroIntervalSeconds),
      emiRatePercent: content.emiRatePercent,
      emiTermMonths: content.emiTermMonths,
    }
    const [org] = await prisma.$transaction([
      prisma.organization.update({
        where: { id: owner.organizationId },
        data: { logoUrl: logoUrl || null },
        select: { subdomain: true, customDomain: true },
      }),
      prisma.storefrontSettings.upsert({
        where: { organizationId: owner.organizationId },
        create: { organizationId: owner.organizationId, ...data },
        update: data,
      }),
    ])
    refreshSite([org.subdomain, org.customDomain])
    return { success: true, message: "Website saved." }
  } catch (error) {
    console.error("saveWebsiteContent error:", error)
    return fail(error, "Could not save the website.")
  }
}

const modelSchema = z.object({
  showOnWebsite: z.boolean(),
  tagline: z.string().trim().max(100),
  description: z.string().trim().max(1500),
  colors: z.string().trim().max(200),
  galleryUrls: z.array(z.string().trim().max(600)).max(MAX_GALLERY_IMAGES),
})

export async function saveModelWebsite(modelId: string, input: z.input<typeof modelSchema>): Promise<Result> {
  try {
    const owner = await requireOwner()
    const data = modelSchema.parse(input)
    if (data.galleryUrls.some((url) => url === "" || !isOwnImage(owner.organizationId, url))) {
      return { success: false, error: "One of the images was not uploaded through this dashboard. Please upload it again." }
    }
    const model = await prisma.vehicleModel.findFirst({ where: { id: modelId, organizationId: owner.organizationId }, select: { id: true } })
    if (!model) return { success: false, error: "Model not found." }
    const colors = Array.from(new Set(data.colors.split(",").map((c) => c.trim()).filter(Boolean))).slice(0, 12)
    await prisma.vehicleModel.update({
      where: { id: model.id },
      data: { showOnWebsite: data.showOnWebsite, tagline: data.tagline || null, description: data.description || null, colors, galleryUrls: data.galleryUrls },
    })
    const org = await prisma.organization.findUnique({ where: { id: owner.organizationId }, select: { subdomain: true, customDomain: true } })
    refreshSite([org?.subdomain, org?.customDomain])
    return { success: true, message: "Model saved." }
  } catch (error) {
    console.error("saveModelWebsite error:", error)
    return fail(error, "Could not save the model.")
  }
}

const branchSchema = z.object({
  whatsappNumber: z.string().trim().max(32),
  mapUrl: z.string().trim().max(500).refine((v) => v === "" || /^https:\/\//i.test(v), "The map link must start with https://"),
  openingHours: z.string().trim().max(200),
  showOnWebsite: z.boolean(),
})

export async function saveBranchWebsite(branchId: string, input: z.input<typeof branchSchema>): Promise<Result> {
  try {
    const owner = await requireOwner()
    const data = branchSchema.parse(input)
    const branch = await prisma.branch.findFirst({ where: { id: branchId, organizationId: owner.organizationId }, select: { id: true } })
    if (!branch) return { success: false, error: "Showroom not found." }
    await prisma.branch.update({
      where: { id: branch.id },
      data: { whatsappNumber: data.whatsappNumber || null, mapUrl: data.mapUrl || null, openingHours: data.openingHours || null, showOnWebsite: data.showOnWebsite },
    })
    const org = await prisma.organization.findUnique({ where: { id: owner.organizationId }, select: { subdomain: true, customDomain: true } })
    refreshSite([org?.subdomain, org?.customDomain])
    return { success: true, message: "Showroom saved." }
  } catch (error) {
    console.error("saveBranchWebsite error:", error)
    return fail(error, "Could not save the showroom.")
  }
}
