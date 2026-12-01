"use client"

import * as React from "react"
import { X } from "lucide-react"
import type { LeadKind } from "@/app/actions/storefront-leads"
import { LeadForm, type LeadModelOption, type LeadShowroomOption } from "@/components/site/lead-form"

interface LeadDialogContextValue {
  open: (kind: LeadKind, modelId?: string) => void
}

const LeadDialogContext = React.createContext<LeadDialogContextValue>({ open: () => {} })

export function useLeadDialog() {
  return React.useContext(LeadDialogContext)
}

/** Opens the test ride / enquiry form in a modal from any button on the site (native dialog: focus trap and Esc included). */
export function LeadDialogProvider({
  slug,
  models,
  showrooms,
  children,
}: {
  slug: string
  models: LeadModelOption[]
  showrooms: LeadShowroomOption[]
  children: React.ReactNode
}) {
  const ref = React.useRef<HTMLDialogElement>(null)
  const [state, setState] = React.useState<{ kind: LeadKind; modelId: string; key: number }>({ kind: "test-ride", modelId: "", key: 0 })

  const open = React.useCallback((kind: LeadKind, modelId = "") => {
    setState((s) => ({ kind, modelId, key: s.key + 1 }))
    requestAnimationFrame(() => ref.current?.showModal())
  }, [])

  const value = React.useMemo(() => ({ open }), [open])

  return (
    <LeadDialogContext.Provider value={value}>
      {children}
      <dialog
        ref={ref}
        aria-labelledby="sf-lead-title"
        onClick={(event) => {
          if (event.target === ref.current) ref.current?.close()
        }}
        className="m-auto max-h-[92dvh] w-[min(32rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl bg-white p-0 text-neutral-950 shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm"
      >
        <div className="relative p-6 sm:p-8">
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="Close"
            className="absolute right-4 top-4 rounded-full p-2 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-[var(--sf-accent)]"
          >
            <X className="size-5" aria-hidden />
          </button>
          <h2 id="sf-lead-title" className="pr-10 text-2xl font-semibold tracking-tight">
            {state.kind === "test-ride" ? "Book a test ride" : "Enquire about a model"}
          </h2>
          <p className="mb-6 mt-1 text-sm text-neutral-600">
            {state.kind === "test-ride" ? "Pick a model, showroom and date. We will call to confirm." : "Tell us what you need and our team will call you back."}
          </p>
          <LeadForm key={state.key} kind={state.kind} slug={slug} models={models} showrooms={showrooms} defaultModelId={state.modelId} onDone={() => ref.current?.close()} />
        </div>
      </dialog>
    </LeadDialogContext.Provider>
  )
}

/** A button that opens the lead dialog. Styled by the caller. */
export function LeadButton({
  kind,
  modelId,
  className,
  children,
}: {
  kind: LeadKind
  modelId?: string
  className?: string
  children: React.ReactNode
}) {
  const { open } = useLeadDialog()
  return (
    <button type="button" onClick={() => open(kind, modelId)} className={className}>
      {children}
    </button>
  )
}
