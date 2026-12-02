import Image from "next/image"
import Link from "next/link"
import { Bike, CalendarCheck, FileCheck2, Gift, Landmark, MapPin, Phone, MessageCircle, ArrowRight, Scale, ShieldCheck, Wrench, Zap, Clock, type LucideIcon } from "lucide-react"
import { LeadButton } from "@/components/site/lead-dialog"
import { Reveal } from "@/components/site/reveal"
import { formatRs, whatsappDigits, type Spotlight, type WhyUsIcon, type WhyUsPoint } from "@/lib/storefront-content"
import type { PublicModel, PublicShowroom } from "@/lib/storefront-data"

const pill =
  "inline-flex items-center justify-center rounded-full px-6 py-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sf-accent)]"
export const primaryPill = `${pill} bg-[var(--sf-accent)] text-[var(--sf-on-accent)] hover:brightness-110`
export const outlinePill = `${pill} border border-neutral-300 text-neutral-950 hover:border-neutral-950`

export function SectionHeading({ eyebrow, title, text }: { eyebrow?: string; title: string; text?: string }) {
  return (
    <div className="max-w-2xl">
      {eyebrow && <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--sf-accent-text)]">{eyebrow}</p>}
      <h2 className="text-balance text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl lg:text-5xl">{title}</h2>
      {text && <p className="mt-4 text-pretty text-base text-neutral-600 sm:text-lg">{text}</p>}
    </div>
  )
}

/** Neutral stand-in until the dealer uploads a photo of the model. */
export function ModelPlaceholder({ name, className = "" }: { name: string; className?: string }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-neutral-100 via-neutral-50 to-neutral-200 text-neutral-500 ${className}`} role="img" aria-label={`${name} (photo coming soon)`}>
      <Bike className="size-14 stroke-[1.25]" aria-hidden />
      <span className="text-xs font-medium uppercase tracking-widest">Photo coming soon</span>
    </div>
  )
}

export function QuickActions({ base }: { base: string }) {
  const tile =
    "group flex items-center gap-4 rounded-2xl px-5 py-5 text-left transition hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--sf-accent)] sm:flex-col sm:items-start sm:gap-5 sm:py-7"
  const icon = "flex size-12 shrink-0 items-center justify-center rounded-full bg-[var(--sf-accent-soft)] text-[var(--sf-accent-text)]"
  return (
    <section aria-label="Quick actions" className="border-b border-neutral-200 bg-white">
      <div className="mx-auto grid max-w-7xl grid-cols-1 divide-y divide-neutral-200 px-3 sm:grid-cols-4 sm:divide-x sm:divide-y-0 sm:px-8">
        <LeadButton kind="test-ride" className={tile}>
          <span className={icon}><CalendarCheck className="size-6" aria-hidden /></span>
          <span><span className="block text-base font-semibold text-neutral-950">Test ride</span><span className="text-sm text-neutral-600">Feel it for yourself</span></span>
        </LeadButton>
        <a href={`${base}/#compare`} className={tile}>
          <span className={icon}><Scale className="size-6" aria-hidden /></span>
          <span><span className="block text-base font-semibold text-neutral-950">Compare models</span><span className="text-sm text-neutral-600">Side by side specs</span></span>
        </a>
        <a href={`${base}/#why-finance`} className={tile}>
          <span className={icon}><Landmark className="size-6" aria-hidden /></span>
          <span><span className="block text-base font-semibold text-neutral-950">Finance options</span><span className="text-sm text-neutral-600">Ride out with easy EMI</span></span>
        </a>
        <a href={`${base}/#showrooms`} className={tile}>
          <span className={icon}><MapPin className="size-6" aria-hidden /></span>
          <span><span className="block text-base font-semibold text-neutral-950">Visit showroom</span><span className="text-sm text-neutral-600">Find your nearest</span></span>
        </a>
      </div>
    </section>
  )
}

export function EmiNote({ emi, term, className = "" }: { emi: number | null; term: number; className?: string }) {
  if (emi === null) return null
  return (
    <p className={className}>
      From <span className="font-semibold text-neutral-950">{formatRs(emi)}</span>/month
      <span className="text-neutral-600"> · estimate, {term} months</span>
    </p>
  )
}

export function ModelsGrid({ models, base, emiTerm }: { models: PublicModel[]; base: string; emiTerm: number }) {
  return (
    <section id="models" className="scroll-mt-20 bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Reveal>
          <SectionHeading eyebrow="Our range" title="Find the EV that fits your ride" text="Honest prices and a clear monthly estimate, so you know where you stand before you visit." />
        </Reveal>

        {models.length === 0 ? (
          <p className="mt-12 rounded-2xl border border-dashed border-neutral-300 p-10 text-center text-neutral-600">New models are on the way. Call us to find out what is arriving soon.</p>
        ) : (
          <ul className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {models.map((model, i) => (
              <Reveal as="li" key={model.id} delay={(i % 3) * 80} className="group flex flex-col overflow-hidden rounded-3xl border border-neutral-200 bg-white transition-shadow hover:shadow-xl motion-reduce:transition-none">
                <Link href={`${base}/models/${model.id}`} className="relative block aspect-[4/3] overflow-hidden bg-neutral-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--sf-accent)]" aria-label={`${model.name} details`}>
                  {model.imageUrl ? (
                    <Image src={model.imageUrl} alt={model.name} fill sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="object-cover transition-transform duration-700 group-hover:scale-105 motion-reduce:transition-none" />
                  ) : (
                    <ModelPlaceholder name={model.name} className="size-full" />
                  )}
                  {model.inStock > 0 && (
                    <span className="absolute left-4 top-4 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-neutral-900">In stock</span>
                  )}
                </Link>
                <div className="flex flex-1 flex-col p-6">
                  <h3 className="text-xl font-semibold tracking-tight text-neutral-950">{model.name}</h3>
                  {model.tagline && <p className="mt-1 text-sm text-neutral-600">{model.tagline}</p>}
                  <div className="mt-5">
                    <p className="text-2xl font-semibold text-neutral-950">{formatRs(model.price)}</p>
                    <EmiNote emi={model.emi} term={emiTerm} className="mt-1 text-sm text-neutral-700" />
                  </div>
                  <div className="mt-6 grid grid-cols-2 gap-3 pt-1">
                    <LeadButton kind="test-ride" modelId={model.id} className={primaryPill}>Test ride</LeadButton>
                    <Link href={`${base}/models/${model.id}`} className={outlinePill}>View details</Link>
                  </div>
                </div>
              </Reveal>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

export function CompareModels({ models }: { models: PublicModel[] }) {
  if (models.length < 2) return null
  const rows: Array<[string, (m: PublicModel) => string | null]> = [
    ["Price", (m) => formatRs(m.price)],
    ["Range", (m) => m.specs.range],
    ["Top speed", (m) => m.specs.topSpeed],
    ["Charging time", (m) => m.specs.chargingTime],
    ["Battery", (m) => m.specs.battery],
    ["Motor", (m) => m.specs.motor],
  ]
  return (
    <section id="compare" className="scroll-mt-20 bg-neutral-50 py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Reveal><SectionHeading eyebrow="Compare" title="Models side by side" /></Reveal>
        <Reveal className="mt-10 overflow-x-auto rounded-2xl border border-neutral-200 bg-white">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="sr-only">Comparison of the available models</caption>
            <thead>
              <tr className="border-b border-neutral-200">
                <td className="w-32 p-4" />
                {models.map((m) => (
                  <th key={m.id} scope="col" className="p-4 text-base font-semibold text-neutral-950">{m.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, read]) => (
                <tr key={label} className="border-b border-neutral-100 last:border-0">
                  <th scope="row" className="p-4 font-medium text-neutral-600">{label}</th>
                  {models.map((m) => (
                    <td key={m.id} className="p-4 text-neutral-950">{read(m) ?? "—"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Reveal>
      </div>
    </section>
  )
}

export function FeatureSpotlight({ spotlight, base }: { spotlight: Spotlight; base: string }) {
  if (!spotlight.enabled || !spotlight.headline) return null
  const href = spotlight.ctaHref.startsWith("#") ? `${base}/${spotlight.ctaHref}` : spotlight.ctaHref
  const hasMedia = Boolean(spotlight.imageUrl || spotlight.videoUrl)
  // Below 1024px: photo on top (4:3, framed on the bottom-right where the vehicle usually is), text underneath.
  // From 1024px: the section takes the photo's own 16:9 shape, so nothing is cropped, with the text over its left side.
  const mediaClass = "absolute inset-0 size-full object-cover object-[75%_85%]"
  return (
    <section aria-labelledby="spotlight-title" className="bg-neutral-950 text-white">
      <div className="w-full lg:relative lg:aspect-[2576/1438]">
        <div className="relative aspect-[4/3] w-full overflow-hidden sm:aspect-[16/9] lg:absolute lg:inset-0 lg:aspect-auto">
          {spotlight.videoUrl ? (
            <video className={`${mediaClass} motion-reduce:hidden`} src={spotlight.videoUrl} poster={spotlight.imageUrl || undefined} autoPlay muted loop playsInline preload="none" aria-hidden />
          ) : null}
          {spotlight.imageUrl ? (
            <Image src={spotlight.imageUrl} alt={spotlight.imageAlt} fill sizes="100vw" quality={80} className={`${mediaClass} ${spotlight.videoUrl ? "hidden motion-reduce:block" : ""}`} />
          ) : (
            !spotlight.videoUrl && <div className="absolute inset-0 bg-[radial-gradient(100%_100%_at_20%_100%,color-mix(in_oklab,var(--sf-accent)_50%,#0a0a0a)_0%,#0a0a0a_70%)]" aria-hidden />
          )}
          {hasMedia && <div className="absolute inset-0 hidden bg-gradient-to-r from-black/65 via-black/25 to-transparent lg:block" aria-hidden />}
        </div>
        <div className="relative px-5 py-12 sm:px-8 sm:py-14 lg:absolute lg:inset-0 lg:flex lg:items-center lg:p-0">
          <div className="mx-auto w-full max-w-7xl lg:px-8">
            <Reveal className="max-w-xl lg:max-w-md xl:max-w-lg">
              <h2 id="spotlight-title" className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl xl:text-6xl">{spotlight.headline}</h2>
              {spotlight.text && <p className="mt-5 text-pretty text-base text-white/90 sm:text-lg">{spotlight.text}</p>}
              {spotlight.ctaLabel && spotlight.ctaHref && (
                <a href={href} className="mt-8 inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                  {spotlight.ctaLabel} <ArrowRight className="size-4" aria-hidden />
                </a>
              )}
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  )
}

const WHY_ICONS: Record<WhyUsIcon, LucideIcon> = { finance: Landmark, rmv: FileCheck2, service: Wrench, gift: Gift, shield: ShieldCheck, bolt: Zap }

/** A wide mood photo under a section heading. Lazy-loaded; the owner gives it an alt text in Settings. */
function SectionBanner({ image }: { image: { url: string; alt: string } }) {
  if (!image.url) return null
  return (
    <Reveal className="relative mt-12 aspect-[2576/1438] overflow-hidden rounded-3xl bg-neutral-100">
      <Image src={image.url} alt={image.alt} fill sizes="(min-width: 1280px) 1216px, calc(100vw - 2.5rem)" quality={80} className="object-cover" />
    </Reveal>
  )
}

export function WhyUs({ points, name, image }: { points: WhyUsPoint[]; name: string; image: { url: string; alt: string } }) {
  if (points.length === 0) return null
  return (
    <section id="why-us" className="scroll-mt-20 bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Reveal><SectionHeading eyebrow={`Why ${name}`} title="Everything handled, from first ride to first service" /></Reveal>
        <SectionBanner image={image} />
        <ul className="mt-14 grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {points.map((point, i) => {
            const Icon = WHY_ICONS[point.icon]
            return (
              <Reveal as="li" key={point.id} delay={i * 90}>
                <div id={`why-${point.icon}`} className="scroll-mt-24">
                  <span className="flex size-14 items-center justify-center rounded-2xl bg-[var(--sf-accent-soft)] text-[var(--sf-accent-text)]"><Icon className="size-7" aria-hidden /></span>
                  <h3 className="mt-6 text-lg font-semibold text-neutral-950">{point.title}</h3>
                  <p className="mt-2 text-pretty text-sm leading-relaxed text-neutral-600">{point.text}</p>
                </div>
              </Reveal>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

export function Showrooms({ showrooms, fallbackPhone, image }: { showrooms: PublicShowroom[]; fallbackPhone: string | null; image: { url: string; alt: string } }) {
  return (
    <section id="showrooms" className="scroll-mt-20 bg-neutral-50 py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Reveal><SectionHeading eyebrow="Visit us" title="Our showrooms" text="Walk in, take a seat, and talk to people who ride what they sell." /></Reveal>
        <SectionBanner image={image} />
        {showrooms.length === 0 ? (
          <p className="mt-10 text-neutral-600">{fallbackPhone ? <>Call us on <a className="font-semibold text-neutral-950 underline" href={`tel:${fallbackPhone}`}>{fallbackPhone}</a> to arrange a visit.</> : "Showroom details are coming soon."}</p>
        ) : (
          <ul className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {showrooms.map((s, i) => {
              const phone = s.phone || fallbackPhone
              const wa = whatsappDigits(s.whatsappNumber)
              return (
                <Reveal as="li" key={s.id} delay={(i % 3) * 80} className="flex flex-col rounded-3xl border border-neutral-200 bg-white p-7">
                  <h3 className="text-xl font-semibold text-neutral-950">{s.name}</h3>
                  <dl className="mt-5 space-y-3 text-sm text-neutral-700">
                    {s.address && (<div className="flex gap-3"><dt className="sr-only">Address</dt><MapPin className="mt-0.5 size-4 shrink-0 text-[var(--sf-accent-text)]" aria-hidden /><dd>{s.address}</dd></div>)}
                    {phone && (<div className="flex gap-3"><dt className="sr-only">Phone</dt><Phone className="mt-0.5 size-4 shrink-0 text-[var(--sf-accent-text)]" aria-hidden /><dd><a href={`tel:${phone}`} className="hover:underline">{phone}</a></dd></div>)}
                    {s.openingHours && (<div className="flex gap-3"><dt className="sr-only">Opening hours</dt><Clock className="mt-0.5 size-4 shrink-0 text-[var(--sf-accent-text)]" aria-hidden /><dd className="whitespace-pre-line">{s.openingHours}</dd></div>)}
                  </dl>
                  <div className="mt-auto flex flex-wrap gap-3 pt-7">
                    {wa && (
                      <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className={primaryPill}>
                        <MessageCircle className="mr-2 size-4" aria-hidden /> WhatsApp
                      </a>
                    )}
                    {s.mapUrl && (
                      <a href={s.mapUrl} target="_blank" rel="noopener noreferrer" className={outlinePill}>
                        <MapPin className="mr-2 size-4" aria-hidden /> Directions
                      </a>
                    )}
                  </div>
                </Reveal>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
