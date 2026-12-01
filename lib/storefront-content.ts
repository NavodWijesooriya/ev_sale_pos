import { z } from "zod"

/**
 * Content of the public website that the owner edits under Settings → Website.
 * Pure (no I/O): shared by the settings form, the server actions and the public pages.
 * The JSON columns of StorefrontSettings are always parsed through these schemas, so a bad row can never break the site.
 */

export const MAX_HERO_SLIDES = 6
/** How long each hero slide stays on screen unless the owner changes it in Settings → Website. */
export const DEFAULT_HERO_INTERVAL_SECONDS = 4
export const MIN_HERO_INTERVAL_SECONDS = 2
export const MAX_HERO_INTERVAL_SECONDS = 20
export const MAX_WHY_US = 4
export const MAX_GALLERY_IMAGES = 8

export const WHY_US_ICONS = ["finance", "rmv", "service", "gift", "shield", "bolt"] as const
export type WhyUsIcon = (typeof WHY_US_ICONS)[number]

/** A link target the owner may type: a path on the site, an anchor, a phone link or an https address. */
const safeHref = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === "" || /^(\/|#|https:\/\/|tel:|mailto:)/i.test(v), "Links must start with /, #, https://, tel: or mailto:")

const imageUrl = z.string().trim().max(600).refine((v) => v === "" || /^https:\/\//i.test(v), "Image must be an uploaded https image")
const text = (max: number) => z.string().trim().max(max)

export const heroSlideSchema = z.object({
  id: z.string().min(1).max(60),
  imageUrl,
  mobileImageUrl: imageUrl,
  /** Describes the scene for screen readers (not shown). */
  alt: text(160).default(""),
  /** Where the subject sits in the photo (percent from the left / top), used when a screen shape forces a crop. */
  focalX: z.number().min(0).max(100).default(50),
  focalY: z.number().min(0).max(100).default(50),
  headline: text(90),
  subline: text(200),
  cta1Label: text(30),
  cta1Href: safeHref,
  cta2Label: text(30),
  cta2Href: safeHref,
})
export type HeroSlide = z.infer<typeof heroSlideSchema>

export const spotlightSchema = z.object({
  enabled: z.boolean(),
  imageUrl,
  imageAlt: text(160).default(""),
  /** A direct link to a short looping .mp4 / .webm (optional). When set it plays muted instead of the image. */
  videoUrl: z.string().trim().max(600).refine((v) => v === "" || /^https:\/\/\S+\.(mp4|webm)(\?\S*)?$/i.test(v), "Use a direct https link to an .mp4 or .webm file"),
  headline: text(90),
  text: text(400),
  ctaLabel: text(30),
  ctaHref: safeHref,
})
export type Spotlight = z.infer<typeof spotlightSchema>

export const whyUsPointSchema = z.object({
  id: z.string().min(1).max(60),
  icon: z.enum(WHY_US_ICONS),
  title: text(60),
  text: text(220),
})
export type WhyUsPoint = z.infer<typeof whyUsPointSchema>

const socialUrl = z.string().trim().max(300).refine((v) => v === "" || /^https:\/\//i.test(v), "Use a full https:// link")
export const socialLinksSchema = z.object({
  facebook: socialUrl,
  instagram: socialUrl,
  tiktok: socialUrl,
  youtube: socialUrl,
})
export type SocialLinks = z.infer<typeof socialLinksSchema>

export const accentColorSchema = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour")

const sectionImageSchema = z.object({ url: imageUrl, alt: text(160).default("") })
export const sectionImagesSchema = z.object({ whyUs: sectionImageSchema, showroom: sectionImageSchema })
export type SectionImages = z.infer<typeof sectionImagesSchema>
export const EMPTY_SECTION_IMAGES: SectionImages = { whyUs: { url: "", alt: "" }, showroom: { url: "", alt: "" } }

export function parseSectionImages(value: unknown): SectionImages {
  const result = sectionImagesSchema.safeParse(value)
  return result.success ? result.data : EMPTY_SECTION_IMAGES
}

export const storefrontContentSchema = z.object({
  sectionImages: sectionImagesSchema,
  accentColor: accentColorSchema,
  tagline: text(160),
  heroSlides: z.array(heroSlideSchema).max(MAX_HERO_SLIDES),
  spotlight: spotlightSchema,
  whyUs: z.array(whyUsPointSchema).max(MAX_WHY_US),
  socialLinks: socialLinksSchema,
  heroIntervalSeconds: z.number().min(MIN_HERO_INTERVAL_SECONDS).max(MAX_HERO_INTERVAL_SECONDS),
  emiRatePercent: z.number().min(0).max(60),
  emiTermMonths: z.number().int().min(6).max(120),
})
export type StorefrontContent = z.infer<typeof storefrontContentSchema>

export const DEFAULT_ACCENT = "#0f766e"

export const DEFAULT_SPOTLIGHT: Spotlight = {
  enabled: false,
  imageUrl: "",
  imageAlt: "",
  videoUrl: "",
  headline: "",
  text: "",
  ctaLabel: "",
  ctaHref: "",
}

export const DEFAULT_WHY_US: WhyUsPoint[] = [
  { id: "finance", icon: "finance", title: "Finance made simple", text: "We work with leading finance companies and help you with the paperwork from start to finish." },
  { id: "rmv", icon: "rmv", title: "RMV registration handled", text: "Your number plate and registration are taken care of, so you ride out ready for the road." },
  { id: "service", icon: "service", title: "Trusted service centre", text: "Genuine parts and trained technicians keep your EV running at its best." },
  { id: "gift", icon: "gift", title: "Free items with every bike", text: "Helmet, accessories and more are included with your purchase." },
]

export const EMPTY_SOCIAL: SocialLinks = { facebook: "", instagram: "", tiktok: "", youtube: "" }

/** Parses a JSON column, falling back (and never throwing) when the stored value is missing or malformed. */
function parseOr<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  const result = schema.safeParse(value)
  return result.success ? result.data : fallback
}

export function parseHeroSlides(value: unknown): HeroSlide[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const parsed = heroSlideSchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

export function parseWhyUs(value: unknown): WhyUsPoint[] {
  if (!Array.isArray(value)) return DEFAULT_WHY_US
  const points = value.flatMap((item) => {
    const parsed = whyUsPointSchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
  // An empty list means "never set up" (the column default), so show the standard points rather than hide the section.
  return points.length > 0 ? points.slice(0, MAX_WHY_US) : DEFAULT_WHY_US
}

export function parseSpotlight(value: unknown): Spotlight {
  return parseOr(spotlightSchema, value, DEFAULT_SPOTLIGHT)
}

export function parseSocialLinks(value: unknown): SocialLinks {
  return parseOr(socialLinksSchema, value, EMPTY_SOCIAL)
}

export function safeAccent(value: string | null | undefined): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : DEFAULT_ACCENT
}

/** Black or white, whichever reads better on the accent colour (WCAG relative luminance). */
export function readableOn(hex: string): "#ffffff" | "#0a0a0a" {
  const channel = (start: number) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  return luminance > 0.4 ? "#0a0a0a" : "#ffffff"
}

/**
 * Estimated monthly instalment for a loan of (price - down payment) at a yearly rate over `months` months.
 * Only an estimate: the real figure depends on the finance company. Returns null when it cannot be worked out.
 */
export function estimateMonthlyInstalment(price: number, downPayment: number | null | undefined, ratePercent: number, months: number): number | null {
  const principal = price - Math.max(0, downPayment ?? 0)
  if (!Number.isFinite(principal) || principal <= 0 || months <= 0) return null
  const r = ratePercent / 100 / 12
  const payment = r === 0 ? principal / months : (principal * r * (1 + r) ** months) / ((1 + r) ** months - 1)
  return Number.isFinite(payment) ? Math.round(payment / 100) * 100 : null
}

export function formatRs(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString("en-LK")}`
}

/** Digits only, with Sri Lanka's country code for wa.me links (0771234567 -> 94771234567). */
export function whatsappDigits(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "")
  if (digits.length < 9) return null
  if (digits.startsWith("94")) return digits
  if (digits.startsWith("0")) return `94${digits.slice(1)}`
  return digits
}

export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value)
}
