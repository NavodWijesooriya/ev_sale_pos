/**
 * Optimises a dealership's storefront photos and puts them on its website (Settings -> Website).
 * Safe to run again: files are named from their content, so an unchanged photo keeps the same URL and a changed one
 * replaces the old file.
 *
 *   node --env-file=.env scripts/upload-storefront-images.mjs --slug jayakodi --dir <folder with the photos>
 *
 * Expects in <folder>: hero-1-ride.jpg, hero-2-studio.jpg, hero-3-galleface.jpg, hero-4-hills.jpg,
 * spotlight-gallefort.jpg, why-us-rain.jpg, showroom.jpg.
 *
 *  - hero photos: WebP, at most 2400 px wide (desktop) + a 1200x1200 square crop around the scooter (mobile)
 *  - other photos: WebP, at most 1600 px wide
 *  - stored in the public "public-media" bucket at <organizationId>/website/<record>/<uuid>.webp (the same layout the
 *    dashboard uploader uses), then written to the dealership's StorefrontSettings.
 * Other settings (accent colour, "why us" points, social links, EMI ...) are left untouched.
 * Uses the service-role key: run it from a trusted machine only.
 */
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { PrismaClient } from "@prisma/client"
import { createClient } from "@supabase/supabase-js"
import sharp from "sharp"

const BUCKET = "public-media"
const QUALITY = 80

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, arg, i, all) => (arg.startsWith("--") ? [...pairs, [arg.slice(2), all[i + 1]]] : pairs), []))
if (!args.slug || !args.dir) {
  console.error("Usage: node --env-file=.env scripts/upload-storefront-images.mjs --slug <subdomain> --dir <folder>")
  process.exit(1)
}

/** Where the scooter is: centerX in source pixels of the 2576-wide originals (mobile square crop), focalX/Y in percent (desktop crop). */
const HEROES = [
  { file: "hero-1-ride.jpg", centerX: 1316, focalX: 52, focalY: 65, alt: "A rider in a black helmet and jacket on a grey electric scooter along a seaside road at sunset." },
  { file: "hero-2-studio.jpg", centerX: 1303, focalX: 50, focalY: 60, alt: "A grey electric scooter with its headlight on, standing in a dark, misty studio." },
  { file: "hero-3-galleface.jpg", centerX: 1800, focalX: 70, focalY: 75, alt: "A dark grey electric scooter parked on a seafront promenade at sunset, with the city skyline in the distance." },
  { file: "hero-4-hills.jpg", centerX: 1948, focalX: 76, focalY: 75, alt: "A red electric scooter on a winding road through misty green tea hills." },
]
const SLIDE_TEXT = [
  { headline: "Ride the future of Sri Lanka.", subline: "Silent, smart electric scooters — now at Jayakodi Motors.", cta1Label: "Book a test ride", cta1Href: "", cta2Label: "Explore models", cta2Href: "#models" },
  { headline: "Engineered to impress.", subline: "Premium electric performance, zero fuel.", cta1Label: "View models", cta1Href: "#models", cta2Label: "Finance options", cta2Href: "#why-finance" },
  { headline: "Your city. Your sunset. Zero fuel.", subline: "Everyday rides from Colombo to anywhere.", cta1Label: "Book a test ride", cta1Href: "", cta2Label: "", cta2Href: "" },
  { headline: "Built for every road in Sri Lanka.", subline: "From city streets to the hill country.", cta1Label: "Visit a showroom", cta1Href: "#showrooms", cta2Label: "", cta2Href: "" },
]
const SPOTLIGHT = {
  file: "spotlight-gallefort.jpg",
  alt: "A white electric scooter parked on a cobbled lane lined with old white houses and flowering bougainvillea.",
  headline: "Old streets. New energy.",
  text: "Finance is easy to arrange, and we handle your RMV registration for you. All that is left to do is ride.",
  ctaLabel: "Explore models",
  ctaHref: "#models",
}
const WHY_US = { file: "why-us-rain.jpg", alt: "A pale green electric scooter parked on a wet street at dusk, reflected in a puddle under street lights." }
const SHOWROOM = { file: "showroom.jpg", alt: "A bright, modern showroom with an orange electric scooter on a lit display platform and more scooters and charging points behind it." }

const prisma = new PrismaClient()
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const org = await prisma.organization.findFirst({ where: { subdomain: { equals: args.slug, mode: "insensitive" } }, select: { id: true, businessName: true } })
if (!org) {
  console.error(`No dealership with the website name "${args.slug}".`)
  process.exit(1)
}
console.log(`Dealership: ${org.businessName} (${org.id})`)

/** A uuid-shaped name made from the file's bytes: same photo, same path. */
function nameFor(buffer) {
  const h = createHash("sha1").update(buffer).digest("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

/** Uploads one WebP into its own folder (<org>/website/<record>/), removing anything older in that folder. */
async function store(record, buffer) {
  const folder = `${org.id}/website/${record}`
  const file = `${nameFor(buffer)}.webp`
  const { error } = await supabase.storage.from(BUCKET).upload(`${folder}/${file}`, buffer, { contentType: "image/webp", upsert: true, cacheControl: "31536000" })
  if (error) throw new Error(`${record}: ${error.message}`)
  const { data: existing } = await supabase.storage.from(BUCKET).list(folder)
  const stale = (existing ?? []).filter((f) => f.name !== file).map((f) => `${folder}/${f.name}`)
  if (stale.length) await supabase.storage.from(BUCKET).remove(stale)
  const url = supabase.storage.from(BUCKET).getPublicUrl(`${folder}/${file}`).data.publicUrl
  console.log(`${record.padEnd(18)} ${(buffer.length / 1024).toFixed(0).padStart(5)} KB  ${url}`)
  return url
}

const source = (file) => readFile(path.join(args.dir, file))
const webp = (input, width) => sharp(input).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: QUALITY }).toBuffer()

const heroSlides = []
for (const [i, hero] of HEROES.entries()) {
  const input = await source(hero.file)
  const { width, height } = await sharp(input).metadata()
  const side = Math.min(width, height)
  const left = Math.max(0, Math.min(width - side, Math.round(hero.centerX - side / 2)))
  const square = await sharp(input).rotate().extract({ left, top: 0, width: side, height: side }).resize(1200, 1200).webp({ quality: QUALITY }).toBuffer()
  const imageUrl = await store(`hero-${i + 1}`, await webp(input, 2400))
  const mobileImageUrl = await store(`hero-${i + 1}-mobile`, square)
  heroSlides.push({ id: `hero-${i + 1}`, imageUrl, mobileImageUrl, alt: hero.alt, focalX: hero.focalX, focalY: hero.focalY, ...SLIDE_TEXT[i] })
}

const spotlightUrl = await store("spotlight", await webp(await source(SPOTLIGHT.file), 1600))
const whyUsUrl = await store("section-whyUs", await webp(await source(WHY_US.file), 1600))
const showroomUrl = await store("section-showroom", await webp(await source(SHOWROOM.file), 1600))

const spotlight = {
  enabled: true,
  imageUrl: spotlightUrl,
  imageAlt: SPOTLIGHT.alt,
  videoUrl: "",
  headline: SPOTLIGHT.headline,
  text: SPOTLIGHT.text,
  ctaLabel: SPOTLIGHT.ctaLabel,
  ctaHref: SPOTLIGHT.ctaHref,
}
const sectionImages = { whyUs: { url: whyUsUrl, alt: WHY_US.alt }, showroom: { url: showroomUrl, alt: SHOWROOM.alt } }

await prisma.storefrontSettings.upsert({
  where: { organizationId: org.id },
  create: { organizationId: org.id, heroSlides, spotlight, sectionImages },
  update: { heroSlides, spotlight, sectionImages },
})
console.log("Saved: 4 hero slides, spotlight, 2 section photos. Edit them in Settings -> Website.")
await prisma.$disconnect()
