"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Check, LoaderCircle, MessageCircle, Printer, ShieldCheck } from "lucide-react"
import {
  handOverRmvDocument,
  recordRmvReceived,
  saveRmvRegistrationNumber,
  setRmvInsurance,
  setRmvSubmitted,
  undoRmvHandover,
  undoRmvReceived,
  updateRmvDocuments,
} from "@/app/actions/documents"
import { logCustomerNotification } from "@/app/actions/sales"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { DMT_STATUS_LABELS, RMV_DOCUMENTS, RMV_DOCUMENT_COUNT, documentsCollectedCount, type DocumentKey } from "@/lib/dmt"
import type { HandoverTarget } from "@/lib/documents"
import type { RmvDocumentsInfo } from "@/lib/rmv-info"
import { cn } from "@/lib/utils"

const today = () => new Date().toLocaleDateString("en-CA")
type Doc = "CR" | "PLATE"
type Dialogs = { kind: "submit" } | { kind: "received"; doc: Doc } | { kind: "handover"; doc: Doc } | null
type Outcome = { success: boolean; error?: string; message?: string }

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

function phoneForWhatsApp(phone: string) {
  const digits = phone.replace(/\D/g, "")
  if (digits.startsWith("94")) return digits
  if (digits.startsWith("0")) return `94${digits.slice(1)}`
  if (digits.length === 9) return `94${digits}`
  return digits
}

export interface RmvChecklistProps {
  saleId: string
  info: RmvDocumentsInfo
  /** MANAGE_DOCUMENTS (and the sale is not cancelled). Without it the checklist is read-only. */
  canManage: boolean
  vehicleLabel?: string
  dealershipName?: string
  lastNotifiedAt?: string | null
}

/**
 * THE RMV checklist: one numbered flow used on the sale page and on Received Documents → RMV Documents.
 * 1 Documents (4) → 2 Submitted to RMV → 3 Registration no. → 4 Number plate received → 5 CR received → 6 Handed over.
 * A step is enabled only when the earlier ones are done; the status is derived (never picked). Every server error is shown
 * here (inline and as a toast).
 */
export function RmvChecklist({ saleId, info, canManage, vehicleLabel, dealershipName, lastNotifiedAt }: RmvChecklistProps) {
  const router = useRouter()
  const [dialog, setDialog] = React.useState<Dialogs>(null)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [dialogError, setDialogError] = React.useState<string | null>(null)
  const [date, setDate] = React.useState(today())
  const [regNo, setRegNo] = React.useState(info.registrationNumber ?? "")
  const [alsoSubmit, setAlsoSubmit] = React.useState(true)
  const [target, setTarget] = React.useState<HandoverTarget>("CUSTOMER")
  const [toName, setToName] = React.useState("")
  const [toNic, setToNic] = React.useState("")
  const [reference, setReference] = React.useState("")
  const [notes, setNotes] = React.useState("")
  const [notifyOpen, setNotifyOpen] = React.useState(false)
  const [message, setMessage] = React.useState("")
  const [regDraft, setRegDraft] = React.useState(info.registrationNumber ?? "")

  // Document ticks apply instantly; the server value takes over once the refreshed data arrives (or the tick is reverted on failure).
  const [pendingDocs, setPendingDocs] = React.useState<Partial<Record<DocumentKey, boolean>>>({})
  const [seenState, setSeenState] = React.useState(info.state)
  if (seenState !== info.state) {
    setSeenState(info.state)
    const stillPending = Object.fromEntries(Object.entries(pendingDocs).filter(([key, value]) => info.state[key as DocumentKey] !== value))
    if (Object.keys(stillPending).length !== Object.keys(pendingDocs).length) setPendingDocs(stillPending)
  }

  const { steps } = info
  const state = { ...info.state, ...pendingDocs }
  const [s1, s2, s3, s4, s5, s6] = steps
  const collected = documentsCollectedCount(state)
  const handedOver = state.crHandedOver && state.plateHandedOver
  const anyHandedOver = Boolean(info.crHandedOverAt || info.plateHandedOverAt)
  const locked = !canManage

  // Follow the saved number when it changes (after a save or an undo), without an effect.
  const [savedReg, setSavedReg] = React.useState(info.registrationNumber ?? "")
  if (savedReg !== (info.registrationNumber ?? "")) {
    setSavedReg(info.registrationNumber ?? "")
    setRegDraft(info.registrationNumber ?? "")
  }

  /** Runs a server action: shows any failure inline AND as a toast, refreshes on success. */
  async function run(label: string, action: () => Promise<Outcome>, inDialog = false) {
    setBusy(label)
    setError(null)
    setDialogError(null)
    try {
      const result = await action()
      if (result.success) {
        toast.success(result.message ?? "Saved.")
        setDialog(null)
        router.refresh()
        return true
      }
      const text = result.error ?? "Something went wrong."
      if (inDialog) setDialogError(text)
      else setError(text)
      toast.error(text)
      return false
    } catch (caught) {
      const text = caught instanceof Error ? caught.message : "Something went wrong."
      if (inDialog) setDialogError(text)
      else setError(text)
      toast.error(text)
      return false
    } finally {
      setBusy(null)
    }
  }

  function openDialog(next: NonNullable<Dialogs>) {
    setDialogError(null)
    setDate(today())
    setNotes("")
    setReference("")
    if (next.kind === "received") {
      setRegNo(info.registrationNumber ?? "")
      setAlsoSubmit(true)
    }
    if (next.kind === "handover") {
      // The certificate of a finance sale normally goes to the finance company (the absolute owner); otherwise to the
      // CURRENT registered owner, which is the new owner after an ownership transfer.
      const toFinance = next.doc === "CR" && info.isFinance
      setTarget(toFinance ? "FINANCE_COMPANY" : "CUSTOMER")
      setToName(toFinance ? (info.financeCompany ?? "") : info.currentOwner.name)
      setToNic(toFinance ? "" : (info.currentOwner.nic ?? ""))
    }
    setDialog(next)
  }

  async function toggleDocument(key: DocumentKey, value: boolean) {
    setError(null)
    setPendingDocs((current) => ({ ...current, [key]: value }))
    const revert = (text: string) => {
      setPendingDocs((current) => {
        const { [key]: _dropped, ...rest } = current
        return rest
      })
      setError(text)
      toast.error(text)
    }
    try {
      const result = await updateRmvDocuments({ saleId, [key]: value })
      if (result.success) {
        router.refresh()
        return
      }
      revert(result.error ?? "Could not save the document tick.")
    } catch (caught) {
      revert(caught instanceof Error ? caught.message : "Could not save the document tick.")
    }
  }

  async function undoHandover(doc: Doc) {
    if (!window.confirm(`Clear the ${doc === "CR" ? "registration certificate" : "number plate"} hand-over?`)) return
    await run(`undo-handover-${doc}`, () => undoRmvHandover({ saleId, document: doc }))
  }

  function openNotify() {
    const ready: string[] = []
    if (state.isBookOk) ready.push("Vehicle Registration Certificate (CR book)")
    if (state.numberPlateStatus === "ISSUED") ready.push(`Number Plate${info.registrationNumber ? ` (${info.registrationNumber})` : ""}`)
    if (state.isInsuranceOk) ready.push("Insurance Policy")
    const list = ready.length === 0 ? "documents" : ready.join(", ")
    setMessage(
      `Dear ${info.currentOwner.name || "Valued Customer"},\n\nWe are pleased to inform you that your vehicle${vehicleLabel ? ` (${vehicleLabel})` : ""}: ${list} ${ready.length > 1 ? "are" : "is"} now ready for collection${dealershipName ? ` at ${dealershipName}` : ""}.\n\nPlease bring your original sale invoice and National Identity Card (NIC) when visiting.\n\nThank you for choosing us!`,
    )
    setNotifyOpen(true)
  }

  async function sendNotice(channel: "whatsapp" | "sms") {
    const phone = phoneForWhatsApp(info.currentOwner.phone)
    if (!phone || phone.length < 9) {
      const text = "A valid customer phone number is required."
      setError(text)
      toast.error(text)
      return
    }
    window.open(channel === "whatsapp" ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}` : `sms:${phone}?&body=${encodeURIComponent(message)}`, "_blank")
    const result = await logCustomerNotification({ saleId })
    if (result.success) {
      toast.success("Message opened and the notification was logged.")
      setNotifyOpen(false)
      router.refresh()
    } else {
      const text = result.error ?? "Could not log the notification."
      setError(text)
      toast.error(text)
    }
  }

  const stepIcon = (step: { n: number; done: boolean }) => (
    <span
      className={cn(
        "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
        step.done ? "border-emerald-500 bg-emerald-500 text-white" : "border-border text-muted-foreground",
      )}
    >
      {step.done ? <Check className="size-3.5" /> : step.n}
    </span>
  )

  const reason = (text: string | null) => (text ? <p className="text-xs text-muted-foreground" data-testid="step-reason">{text}</p> : null)
  const undoButton = (label: string, onClick: () => void, key: string) =>
    canManage ? (
      <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" disabled={busy !== null} onClick={onClick} data-testid={key}>
        {busy === key ? <LoaderCircle className="size-3 animate-spin" /> : null} {label}
      </Button>
    ) : null

  return (
    <div className="space-y-4" data-testid="rmv-checklist" data-status={info.status}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-bold">RMV registration</p>
          <p className="text-xs text-muted-foreground" data-testid="rmv-docs-counter">
            {collected}/{RMV_DOCUMENT_COUNT} collected
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {info.waitingDays > 0 && info.stage === "RECEIVED_NOT_HANDED" && (
            <Badge variant={info.waitingDays >= 14 ? "destructive" : "outline"} className="font-mono" data-testid="rmv-waiting">
              waiting {info.waitingDays}d
            </Badge>
          )}
          <Badge
            variant="outline"
            data-testid="rmv-status"
            className={cn(
              info.status === "Completed" && "border-emerald-500/30 bg-emerald-500/10 text-emerald-600",
              info.status === "Processing" && "border-primary/30 bg-primary/10 text-primary",
              info.status === "Pending" && "border-amber-500/30 bg-amber-500/10 text-amber-600",
            )}
          >
            {DMT_STATUS_LABELS[info.status]}
          </Badge>
        </div>
      </div>

      {error && (
        <p role="alert" data-testid="rmv-error" className="rounded-md border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-600">
          {error}
        </p>
      )}

      <ol className="space-y-3">
        {/* 1. Documents */}
        <li className="flex gap-3" data-testid="step-1" data-done={s1.done}>
          {stepIcon(s1)}
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm font-semibold">1. Documents</p>
            <div className="grid gap-2">
              {RMV_DOCUMENTS.map(({ key, label, helper }) => (
                <label
                  key={key}
                  className={cn(
                    "flex items-start gap-2 rounded-md border p-2 text-sm",
                    state[key] ? "border-emerald-500/40 bg-emerald-500/5" : "border-border/60",
                    locked || state.rmvSubmitted ? "opacity-80" : "cursor-pointer",
                  )}
                  title={state.rmvSubmitted ? "Undo the RMV submission to change the documents." : undefined}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-emerald-600"
                    checked={state[key]}
                    disabled={locked || state.rmvSubmitted}
                    onChange={(event) => toggleDocument(key, event.target.checked)}
                    data-testid={`doc-${key}`}
                  />
                  <span>
                    <span className="block font-medium leading-tight">{label}</span>
                    {helper && <span className="block text-xs text-muted-foreground">{helper}</span>}
                  </span>
                </label>
              ))}
            </div>
            {state.rmvSubmitted && <p className="text-xs text-muted-foreground">Submitted to RMV: undo step 2 to change the documents.</p>}
          </div>
        </li>

        {/* 2. Submitted to RMV */}
        <li className="flex gap-3" data-testid="step-2" data-done={s2.done}>
          {stepIcon(s2)}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">2. Submitted to RMV</p>
              {canManage && !s2.done && (
                <Button type="button" size="sm" className="h-7 text-xs" disabled={!s2.enabled || busy !== null} onClick={() => openDialog({ kind: "submit" })} data-testid="submit-rmv">
                  Mark submitted
                </Button>
              )}
              {s2.done && !s4.done && !s5.done && undoButton("Undo", () => run("undo-submit", () => setRmvSubmitted({ saleId, submitted: false })), "undo-submit")}
            </div>
            {s2.done ? <p className="text-xs text-muted-foreground">Submitted {info.rmvSubmittedAt ?? "(date not recorded)"}</p> : reason(s2.reason)}
          </div>
        </li>

        {/* 3. Registration number */}
        <li className="flex gap-3" data-testid="step-3" data-done={s3.done}>
          {stepIcon(s3)}
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-sm font-semibold">3. Registration no.</p>
            {s2.done ? (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={regDraft}
                  onChange={(event) => setRegDraft(event.target.value.toUpperCase())}
                  placeholder="e.g. WP BHE-1234"
                  disabled={locked || s4.done}
                  className="h-8 max-w-[14rem] font-mono uppercase"
                  data-testid="reg-no-input"
                />
                {canManage && !s4.done && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={busy !== null || regDraft.trim() === (info.registrationNumber ?? "")}
                    onClick={() => run("reg-no", () => saveRmvRegistrationNumber({ saleId, registrationNumber: regDraft }))}
                    data-testid="save-reg-no"
                  >
                    {busy === "reg-no" && <LoaderCircle className="size-3 animate-spin" />} Save
                  </Button>
                )}
                {s4.done && <span className="text-xs text-muted-foreground">Locked: the number plate is recorded.</span>}
              </div>
            ) : (
              <>
                {info.registrationNumber && <p className="font-mono text-xs">{info.registrationNumber}</p>}
                {reason(s3.reason)}
              </>
            )}
          </div>
        </li>

        {/* 4. Number plate received */}
        <li className="flex gap-3" data-testid="step-4" data-done={s4.done}>
          {stepIcon(s4)}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">4. Number plate received</p>
              {canManage && !s4.done && (
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={!s4.enabled || busy !== null} onClick={() => openDialog({ kind: "received", doc: "PLATE" })} data-testid="received-PLATE">
                  Record received
                </Button>
              )}
              {s4.done && !s5.done && !info.plateHandedOverAt && undoButton("Undo", () => run("undo-PLATE", () => undoRmvReceived({ saleId, document: "PLATE" })), "undo-PLATE")}
            </div>
            {s4.done ? <p className="text-xs text-muted-foreground">Received {info.plateReceivedAt ?? "(date not recorded)"}</p> : reason(s4.reason)}
          </div>
        </li>

        {/* 5. CR received */}
        <li className="flex gap-3" data-testid="step-5" data-done={s5.done}>
          {stepIcon(s5)}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">5. Registration certificate (CR) received</p>
              {canManage && !s5.done && (
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={!s5.enabled || busy !== null} onClick={() => openDialog({ kind: "received", doc: "CR" })} data-testid="received-CR">
                  Record received
                </Button>
              )}
              {s5.done && !info.crHandedOverAt && undoButton("Undo", () => run("undo-CR", () => undoRmvReceived({ saleId, document: "CR" })), "undo-CR")}
            </div>
            {s5.done ? <p className="text-xs text-muted-foreground">Received {info.crReceivedAt ?? "(date not recorded)"}</p> : reason(s5.reason)}
          </div>
        </li>

        {/* 6. Handed over */}
        <li className="flex gap-3" data-testid="step-6" data-done={s6.done}>
          {stepIcon(s6)}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">
                6. Handed over <span className="font-normal text-muted-foreground">({info.isFinance ? "customer / finance company" : "to the customer"})</span>
              </p>
              {anyHandedOver && (
                <Link href={`/dashboard/documents/rmv/${saleId}/slip`} className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium hover:bg-muted" data-testid="rmv-slip-link">
                  <Printer className="size-3" /> Hand-over slip
                </Link>
              )}
            </div>
            {!s6.enabled && !s6.done && reason(s6.reason)}
            {(s6.enabled || s6.done || info.plateHandedOverAt || info.crHandedOverAt) && (
              <div className="space-y-1.5">
                {(["PLATE", "CR"] as const).map((doc) => {
                  const handedAt = doc === "CR" ? info.crHandedOverAt : info.plateHandedOverAt
                  const toWhom = doc === "CR" ? info.crHandedToName : info.plateHandedToName
                  return (
                    <div key={doc} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-background/60 p-2" data-testid={`handover-row-${doc}`}>
                      <div className="text-xs">
                        <p className="font-medium">{doc === "CR" ? "Registration certificate (CR)" : "Number plate"}</p>
                        {handedAt ? (
                          <p className="text-emerald-600 dark:text-emerald-400">
                            Handed over {handedAt}
                            {doc === "CR" && info.crHandoverTarget === "FINANCE_COMPANY" ? " to the finance company" : ""}
                            {toWhom ? `: ${toWhom}` : ""}
                            {doc === "CR" && info.crHandedToNic ? ` (${info.crHandedToNic})` : ""}
                            {doc === "CR" && info.crHandoverReference ? ` · ref ${info.crHandoverReference}` : ""}
                          </p>
                        ) : (
                          <p className="text-muted-foreground">Not handed over yet</p>
                        )}
                      </div>
                      {canManage && (
                        <div className="flex gap-1.5">
                          {!handedAt && (
                            <Button type="button" size="sm" className="h-7 text-xs" disabled={!s6.enabled || busy !== null} onClick={() => openDialog({ kind: "handover", doc })} data-testid={`handover-${doc}`}>
                              Hand over
                            </Button>
                          )}
                          {handedAt && undoButton("Undo", () => undoHandover(doc), `undo-handover-${doc}`)}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            {handedOver && <p className="text-xs font-medium text-emerald-600">Completed: everything is received and handed over.</p>}
          </div>
        </li>
      </ol>

      {(state.isBookOk || state.numberPlateStatus === "ISSUED") && canManage && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 p-2">
          <p className="text-xs text-muted-foreground">
            {lastNotifiedAt ? `Customer last notified ${new Date(lastNotifiedAt).toLocaleDateString("en-GB")}` : "Customer not notified yet"}
          </p>
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={openNotify} data-testid="notify-customer">
            <MessageCircle className="size-3" /> Notify customer
          </Button>
        </div>
      )}

      {/* Insurance is not part of RMV: its own small item, never affects the status. */}
      <div className="flex items-center gap-2 rounded-md border border-dashed border-border/70 p-2" data-testid="insurance-item">
        <ShieldCheck className="size-4 shrink-0 text-muted-foreground" />
        <label className="flex flex-1 items-center gap-2 text-xs">
          <input
            type="checkbox"
            className="size-4"
            checked={state.isInsuranceOk}
            disabled={locked || busy !== null}
            onChange={(event) => run("insurance", () => setRmvInsurance({ saleId, received: event.target.checked }))}
            data-testid="insurance-check"
          />
          <span>
            <span className="font-medium">Insurance policy received</span>
            <span className="block text-muted-foreground">Separate from RMV: it does not change the status.</span>
          </span>
        </label>
      </div>

      <Dialog open={dialog !== null} onOpenChange={(next) => busy === null && !next && setDialog(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          {dialog?.kind === "submit" && (
            <>
              <DialogHeader>
                <DialogTitle>Submitted to RMV</DialogTitle>
                <DialogDescription>All four documents are in. Record the day they were handed in to RMV.</DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <Label htmlFor="rmv-submit-date">Date submitted</Label>
                <Input id="rmv-submit-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
              </div>
              {dialogError && <p role="alert" data-testid="documents-error" className="rounded-md border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-600">{dialogError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={busy !== null} onClick={() => setDialog(null)}>Cancel</Button>
                <Button type="button" disabled={busy !== null} data-testid="confirm-submit" onClick={() => run("submit", () => setRmvSubmitted({ saleId, submitted: true, submittedAt: date }), true)}>
                  {busy === "submit" && <LoaderCircle className="size-4 animate-spin" />} Save
                </Button>
              </DialogFooter>
            </>
          )}

          {dialog?.kind === "received" && (
            <>
              <DialogHeader>
                <DialogTitle>{dialog.doc === "CR" ? "Registration certificate received" : "Number plate received"}</DialogTitle>
                <DialogDescription>Came back from RMV. The registration number is required.</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="rmv-received-date">Date received</Label>
                  <Input id="rmv-received-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rmv-reg-no">Registration number *</Label>
                  <Input id="rmv-reg-no" value={regNo} onChange={(event) => setRegNo(event.target.value.toUpperCase())} placeholder="e.g. WP BHE-1234" className="font-mono uppercase" />
                </div>
                {!state.rmvSubmitted && (
                  <label className="flex items-start gap-2 rounded-md border border-border/60 p-2 text-sm">
                    <input type="checkbox" className="mt-0.5 size-4" checked={alsoSubmit} onChange={(event) => setAlsoSubmit(event.target.checked)} data-testid="also-submit" />
                    <span>Also mark as submitted to RMV on {date}</span>
                  </label>
                )}
                {dialogError && <p role="alert" data-testid="documents-error" className="rounded-md border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-600">{dialogError}</p>}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={busy !== null} onClick={() => setDialog(null)}>Cancel</Button>
                <Button
                  type="button"
                  disabled={busy !== null}
                  data-testid="confirm-received"
                  onClick={() =>
                    run(
                      "received",
                      () => recordRmvReceived({ saleId, document: dialog.doc, receivedAt: date, registrationNumber: regNo, alsoSubmittedAt: !state.rmvSubmitted && alsoSubmit ? date : "" }),
                      true,
                    )
                  }
                >
                  {busy === "received" && <LoaderCircle className="size-4 animate-spin" />} Save
                </Button>
              </DialogFooter>
            </>
          )}

          {dialog?.kind === "handover" && (
            <>
              <DialogHeader>
                <DialogTitle>{dialog.doc === "CR" ? "Hand over the registration certificate" : "Hand over the number plate"}</DialogTitle>
                <DialogDescription>
                  {dialog.doc === "CR" && info.isFinance
                    ? `Finance sale: the certificate normally goes to ${info.financeCompany ?? "the finance company"} (the absolute owner).`
                    : `Current registered owner: ${info.currentOwner.name}.`}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                {dialog.doc === "CR" && info.isFinance && (
                  <div className="space-y-1.5">
                    <Label htmlFor="handover-target">Hand over to</Label>
                    <select
                      id="handover-target"
                      className={selectClass}
                      value={target}
                      onChange={(event) => {
                        const next = event.target.value as HandoverTarget
                        setTarget(next)
                        setToName(next === "FINANCE_COMPANY" ? (info.financeCompany ?? "") : info.currentOwner.name)
                        setToNic(next === "FINANCE_COMPANY" ? "" : (info.currentOwner.nic ?? ""))
                      }}
                    >
                      <option value="FINANCE_COMPANY">Finance company</option>
                      <option value="CUSTOMER">Customer (owner)</option>
                    </select>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="handover-date">{target === "FINANCE_COMPANY" ? "Date sent" : "Date handed over"}</Label>
                  <Input id="handover-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="handover-name">{target === "FINANCE_COMPANY" ? "Received by / company" : "Received by (name)"}</Label>
                  <Input id="handover-name" value={toName} onChange={(event) => setToName(event.target.value)} />
                </div>
                {dialog.doc === "CR" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="handover-nic">NIC (optional)</Label>
                      <Input id="handover-nic" value={toNic} onChange={(event) => setToNic(event.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="handover-ref">Reference (optional)</Label>
                      <Input id="handover-ref" value={reference} onChange={(event) => setReference(event.target.value)} />
                    </div>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="handover-notes">Notes (optional)</Label>
                  <Textarea id="handover-notes" rows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
                </div>
                {dialogError && <p role="alert" data-testid="documents-error" className="rounded-md border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-600">{dialogError}</p>}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={busy !== null} onClick={() => setDialog(null)}>Cancel</Button>
                <Button
                  type="button"
                  disabled={busy !== null}
                  data-testid="confirm-handover"
                  onClick={() =>
                    run(
                      "handover",
                      () =>
                        handOverRmvDocument({
                          saleId,
                          document: dialog.doc,
                          handedOverAt: date,
                          target: dialog.doc === "CR" ? target : undefined,
                          toName,
                          toNic,
                          reference,
                          notes,
                        }),
                      true,
                    )
                  }
                >
                  {busy === "handover" && <LoaderCircle className="size-4 animate-spin" />} Record hand-over
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={notifyOpen} onOpenChange={setNotifyOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Notify {info.currentOwner.name}</DialogTitle>
            <DialogDescription>The message opens in WhatsApp or your SMS app; the notification is logged.</DialogDescription>
          </DialogHeader>
          <Textarea rows={8} value={message} onChange={(event) => setMessage(event.target.value)} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => sendNotice("sms")}>SMS</Button>
            <Button type="button" onClick={() => sendNotice("whatsapp")}>WhatsApp</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
