import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ChevronLeft } from "lucide-react"
import { LeadButton } from "@/components/site/lead-dialog"
import { LeadForm } from "@/components/site/lead-form"
import { ModelGallery } from "@/components/site/model-gallery"
import { EmiNote, outlinePill, primaryPill } from "@/components/site/sections"
import { formatRs, whatsappDigits } from "@/lib/storefront-content"
import { getSiteBase, getStorefront } from "@/lib/storefront-data"

export const instant = false

interface PageProps {
  params: Promise<{ domain: string; modelId: string }>
}

async function load(domain: string, modelId: string) {
  const site = await getStorefront(domain)
  if (!site || site.suspended) return null
  const model = site.models.find((m) => m.id === modelId)
  return model ? { site, model } : null
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { domain, modelId } = await params
  const found = await load(domain, modelId)
  if (!found) return { title: "Model not found", robots: { index: false } }
  const { site, model } = found
  const title = `${model.name} | ${site.businessName}`
  const description = model.tagline || `${model.name} at ${formatRs(model.price)}. Specs, colours, finance estimate and test rides at ${site.businessName}.`
  const image = model.imageUrl || model.gallery[0]
  return {
    title,
    description,
    openGraph: { title, description, type: "website", siteName: site.businessName, ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, description },
  }
}

export default async function ModelPage({ params }: PageProps) {
  const { domain, modelId } = await params
  const found = await load(domain, modelId)
  if (!found) notFound()
  const { site, model } = found
  const base = await getSiteBase(domain)

  const images = Array.from(new Set([model.imageUrl, ...model.gallery].filter((u): u is string => Boolean(u))))
  const specs = [
    ["Range", model.specs.range],
    ["Top speed", model.specs.topSpeed],
    ["Charging time", model.specs.chargingTime],
    ["Battery", model.specs.battery],
    ["Motor", model.specs.motor],
  ].filter((row): row is [string, string] => Boolean(row[1]))
  const wa = whatsappDigits(site.showrooms.find((s) => s.whatsappNumber)?.whatsappNumber ?? site.phone)

  return (
    <article className="pt-24 lg:pt-28">
      <div className="mx-auto max-w-7xl px-5 pb-20 sm:px-8">
        <Link href={`${base}/#models`} className="mb-6 inline-flex items-center gap-1 rounded text-sm font-medium text-neutral-600 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--sf-accent)]">
          <ChevronLeft className="size-4" aria-hidden /> All models
        </Link>

        <div className="grid gap-10 lg:grid-cols-[1.25fr_1fr] lg:gap-16">
          <ModelGallery images={images} name={model.name} />

          <div>
            <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl">{model.name}</h1>
            {model.tagline && <p className="mt-3 text-lg text-neutral-600">{model.tagline}</p>}

            <div className="mt-8 border-y border-neutral-200 py-6">
              <p className="text-3xl font-semibold">{formatRs(model.price)}</p>
              <EmiNote emi={model.emi} term={site.emiTermMonths} className="mt-1 text-base text-neutral-700" />
              {model.emi !== null && (
                <p className="mt-2 text-xs text-neutral-600">Estimate at {site.emiRatePercent}% a year over {site.emiTermMonths} months. The final amount depends on the finance company.</p>
              )}
            </div>

            {model.colors.length > 0 && (
              <div className="mt-6">
                <h2 className="text-sm font-semibold uppercase tracking-widest text-neutral-600">Colours</h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {model.colors.map((color) => (
                    <li key={color} className="rounded-full border border-neutral-300 px-4 py-1.5 text-sm">{color}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-8 flex flex-wrap gap-3">
              <LeadButton kind="test-ride" modelId={model.id} className={primaryPill}>Book a test ride</LeadButton>
              {wa && (
                <a href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hi, I am interested in the ${model.name}.`)}`} target="_blank" rel="noopener noreferrer" className={outlinePill}>
                  WhatsApp us
                </a>
              )}
            </div>
          </div>
        </div>

        {specs.length > 0 && (
          <section aria-labelledby="specs-title" className="mt-20">
            <h2 id="specs-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">Key specifications</h2>
            <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-neutral-200 bg-neutral-200 lg:grid-cols-5">
              {specs.map(([label, value]) => (
                <div key={label} className="bg-white p-6">
                  <dt className="text-xs font-semibold uppercase tracking-widest text-neutral-600">{label}</dt>
                  <dd className="mt-2 text-xl font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {model.description && (
          <section aria-labelledby="about-title" className="mt-16 max-w-3xl">
            <h2 id="about-title" className="text-2xl font-semibold tracking-tight">About this model</h2>
            <p className="mt-4 whitespace-pre-line text-pretty leading-relaxed text-neutral-700">{model.description}</p>
          </section>
        )}

        <section id="enquire" aria-labelledby="enquire-title" className="mt-20 grid gap-10 rounded-3xl bg-neutral-50 p-6 sm:p-10 lg:grid-cols-[1fr_1.2fr] lg:gap-16">
          <div>
            <h2 id="enquire-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">Interested in the {model.name}?</h2>
            <p className="mt-3 text-neutral-600">Leave your details and our team will call you with the best offer and finance options.</p>
          </div>
          <LeadForm kind="enquiry" slug={site.slug} models={site.models.map((m) => ({ id: m.id, name: m.name }))} showrooms={site.showrooms.map((s) => ({ id: s.id, name: s.name }))} defaultModelId={model.id} />
        </section>
      </div>
    </article>
  )
}
