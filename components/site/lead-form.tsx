"use client"

import * as React from "react"
import { CheckCircle2, Loader2 } from "lucide-react"
import { submitStorefrontLead, type LeadKind } from "@/app/actions/storefront-leads"

export interface LeadModelOption {
  id: string
  name: string
}
export interface LeadShowroomOption {
  id: string
  name: string
}

const field =
  "w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-neutral-950 placeholder:text-neutral-500 focus-visible:border-[var(--sf-accent)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--sf-accent)]"

/** The "Book a test ride" / "Enquire" form. Submits to the CRM of the dealership that owns this site. */
export function LeadForm({
  kind,
  slug,
  models,
  showrooms,
  defaultModelId = "",
  onDone,
}: {
  kind: LeadKind
  slug: string
  models: LeadModelOption[]
  showrooms: LeadShowroomOption[]
  defaultModelId?: string
  onDone?: () => void
}) {
  const [pending, startTransition] = React.useTransition()
  const [error, setError] = React.useState<string | null>(null)
  const [done, setDone] = React.useState<string | null>(null)
  const today = React.useMemo(() => new Date().toLocaleDateString("en-CA"), [])
  const isRide = kind === "test-ride"
  const uid = React.useId()

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const get = (key: string) => String(data.get(key) ?? "")
    setError(null)
    startTransition(async () => {
      const result = await submitStorefrontLead({
        slug,
        kind,
        name: get("name"),
        phone: get("phone"),
        email: get("email"),
        modelId: get("modelId"),
        branchId: get("branchId"),
        date: get("date"),
        message: get("message"),
        website: get("website"),
      })
      if (result.success) setDone(result.message)
      else setError(result.error)
    })
  }

  if (done) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-8 text-center">
        <CheckCircle2 className="size-10 text-[var(--sf-accent)]" aria-hidden />
        <p className="text-lg font-semibold text-neutral-950">{done}</p>
        {onDone && (
          <button type="button" onClick={onDone} className="mt-2 rounded-full border border-neutral-300 px-5 py-2 text-sm font-medium hover:bg-neutral-100">
            Close
          </button>
        )}
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {/* Honeypot: hidden from people, tempting to bots. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-name`} className="mb-1.5 block text-sm font-medium text-neutral-800">Full name</label>
          <input id={`${uid}-name`} name="name" required minLength={2} maxLength={100} autoComplete="name" className={field} placeholder="Your name" />
        </div>
        <div>
          <label htmlFor={`${uid}-phone`} className="mb-1.5 block text-sm font-medium text-neutral-800">Phone</label>
          <input id={`${uid}-phone`} name="phone" type="tel" required inputMode="tel" autoComplete="tel" pattern="\+?[0-9\s\-]{9,16}" title="A phone number, e.g. 0771234567" className={field} placeholder="077 123 4567" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-model`} className="mb-1.5 block text-sm font-medium text-neutral-800">Model</label>
          <select id={`${uid}-model`} name="modelId" required={isRide} defaultValue={defaultModelId} className={field}>
            <option value="">{isRide ? "Choose a model" : "Not sure yet"}</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${uid}-branch`} className="mb-1.5 block text-sm font-medium text-neutral-800">Preferred showroom</label>
          <select id={`${uid}-branch`} name="branchId" required={isRide && showrooms.length > 0} defaultValue={showrooms.length === 1 ? showrooms[0].id : ""} className={field}>
            <option value="">{showrooms.length ? "Choose a showroom" : "Any showroom"}</option>
            {showrooms.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
      </div>

      {isRide ? (
        <div>
          <label htmlFor={`${uid}-date`} className="mb-1.5 block text-sm font-medium text-neutral-800">Preferred date</label>
          <input id={`${uid}-date`} name="date" type="date" required min={today} className={field} />
        </div>
      ) : (
        <div>
          <label htmlFor={`${uid}-email`} className="mb-1.5 block text-sm font-medium text-neutral-800">Email <span className="font-normal text-neutral-600">(optional)</span></label>
          <input id={`${uid}-email`} name="email" type="email" autoComplete="email" maxLength={200} className={field} placeholder="you@example.com" />
        </div>
      )}

      <div>
        <label htmlFor={`${uid}-msg`} className="mb-1.5 block text-sm font-medium text-neutral-800">Message <span className="font-normal text-neutral-600">(optional)</span></label>
        <textarea id={`${uid}-msg`} name="message" rows={3} maxLength={600} className={field} placeholder={isRide ? "Anything we should know?" : "How can we help?"} />
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-800">{error}</p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--sf-accent)] px-6 py-3 text-sm font-semibold text-[var(--sf-on-accent)] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-950 disabled:opacity-60"
      >
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {isRide ? "Book my test ride" : "Send enquiry"}
      </button>
      <p className="text-center text-xs text-neutral-600">We only use your details to contact you about your request.</p>
    </form>
  )
}
