/**
 * RMV (DMT) registration workflow rules (pure, shared by the UI and the server).
 *
 * ONE numbered checklist; the status is always DERIVED from it, never typed in:
 *
 *   1 Documents (4 items)  ->  2 Submitted to RMV (date)  ->  3 Registration no.
 *   ->  4 Number plate received  ->  5 CR received  ->  6 Handed over (to the customer, or to the finance company)
 *
 *   Pending     the four documents are not all collected yet
 *   Processing  all four documents are in (the work with RMV is under way)
 *   Completed   every step is done, including both hand-overs
 *
 * The insurance policy is NOT part of RMV: it is tracked on its own and never affects the status.
 */

export type DmtStatusKey = "Pending" | "Processing" | "Completed"
export type PlateStatusKey = "PENDING" | "PROCESSING" | "ISSUED"

export interface DmtState {
  hasNIC: boolean
  hasPassportPhotos: boolean
  hasMTA2: boolean
  hasFullDocsSigned: boolean
  /** Step 2: the documents were handed in to RMV. */
  rmvSubmitted: boolean
  /** Step 4 (ISSUED = number plate received). PROCESSING is a retired in-between value and counts as not received. */
  numberPlateStatus: PlateStatusKey
  /** Step 5: registration certificate (CR / book) received. */
  isBookOk: boolean
  /** Not part of RMV; tracked separately. */
  isInsuranceOk: boolean
  /** Step 3. */
  registrationNumber: string | null
  /** Step 6 is done when BOTH are handed over. */
  crHandedOver: boolean
  plateHandedOver: boolean
}

export type DocumentKey = "hasNIC" | "hasPassportPhotos" | "hasMTA2" | "hasFullDocsSigned"

/** The four required documents. The single place their wording lives (UI, reports and exports all read this). */
export const RMV_DOCUMENTS: ReadonlyArray<{ key: DocumentKey; label: string; shortLabel: string; helper?: string }> = [
  { key: "hasNIC", label: "NIC / Passport copy", shortLabel: "NIC / Passport" },
  { key: "hasPassportPhotos", label: "2 passport-size photos", shortLabel: "Photos" },
  { key: "hasMTA2", label: "MTA-2 form — signed", shortLabel: "MTA-2" },
  {
    key: "hasFullDocsSigned",
    label: "Full documents — signed",
    shortLabel: "Full docs",
    helper: "Documents sent by the supplier, signed by the customer",
  },
]

export const RMV_DOCUMENT_COUNT = RMV_DOCUMENTS.length

export const RMV_DOCS_LIST_TEXT = "NIC / Passport copy, 2 passport-size photos, MTA-2 form (signed) and the full signed documents"

type DocFlags = Pick<DmtState, DocumentKey>

export function allDocumentsReceived(state: DocFlags): boolean {
  return RMV_DOCUMENTS.every(({ key }) => state[key])
}

export function documentsCollectedCount(state: DocFlags): number {
  return RMV_DOCUMENTS.filter(({ key }) => state[key]).length
}

/** Labels of the documents still missing. */
export function missingDocuments(state: DocFlags): string[] {
  return RMV_DOCUMENTS.filter(({ key }) => !state[key]).map(({ label }) => label)
}

const plateReceived = (state: Pick<DmtState, "numberPlateStatus">) => state.numberPlateStatus === "ISSUED"

/** Throws a plain-language error when the combination is impossible. */
export function assertValidDmtState(state: DmtState): void {
  if (state.rmvSubmitted && !allDocumentsReceived(state)) {
    throw new Error(`Cannot submit to RMV until all 4 documents are collected: ${RMV_DOCS_LIST_TEXT}.`)
  }
  if (state.numberPlateStatus !== "PENDING" && !state.rmvSubmitted) {
    throw new Error("The number plate can only be recorded as received after the documents are submitted to RMV.")
  }
  if (plateReceived(state) && !state.registrationNumber) {
    throw new Error("Enter the registration number before recording the number plate as received.")
  }
  if (state.isBookOk && !state.rmvSubmitted) {
    throw new Error("The registration certificate can only be recorded as received after the documents are submitted to RMV.")
  }
  if (state.isBookOk && !state.registrationNumber) {
    throw new Error("Enter the registration number before recording the registration certificate as received.")
  }
  if (state.isBookOk && !plateReceived(state)) {
    throw new Error("Record the number plate as received before the registration certificate.")
  }
  if (state.plateHandedOver && !plateReceived(state)) {
    throw new Error("The number plate cannot be handed over before it is received.")
  }
  if (state.crHandedOver && !state.isBookOk) {
    throw new Error("The registration certificate cannot be handed over before it is received.")
  }
}

/** Pending -> Processing -> Completed, from the steps only. */
export function deriveDmtStatus(state: DmtState): DmtStatusKey {
  if (
    allDocumentsReceived(state) &&
    state.rmvSubmitted &&
    plateReceived(state) &&
    state.isBookOk &&
    state.registrationNumber &&
    state.crHandedOver &&
    state.plateHandedOver
  ) {
    return "Completed"
  }
  if (allDocumentsReceived(state)) return "Processing"
  return "Pending"
}

export const DMT_STATUS_LABELS: Record<DmtStatusKey, string> = {
  Pending: "Pending: collecting documents",
  Processing: "Processing: with RMV",
  Completed: "Completed: handed over",
}

/** The stored status, tolerating the retired DocumentsCollected value (it now reads as Pending: it had the old 4 documents). */
export function normaliseStoredStatus(status: string): DmtStatusKey | "Cancelled" {
  if (status === "Completed" || status === "Processing" || status === "Cancelled") return status
  return "Pending"
}

export interface RmvStep {
  n: number
  key: "documents" | "submitted" | "registration" | "plate" | "cr" | "handover"
  title: string
  done: boolean
  /** Whether the step can be acted on now. A done step is never "enabled": it offers Undo instead. */
  enabled: boolean
  /** One line saying why the step is locked (null when enabled or done). */
  reason: string | null
}

/** The six steps with their done / enabled state, so the UI and the tests agree on the order. */
export function computeRmvSteps(state: DmtState): RmvStep[] {
  const docs = allDocumentsReceived(state)
  const plate = plateReceived(state)
  const handed = state.crHandedOver && state.plateHandedOver
  const lock = (ok: boolean, message: string) => (ok ? null : message)
  const steps: Array<Omit<RmvStep, "enabled" | "reason"> & { ok: boolean; message: string }> = [
    { n: 1, key: "documents", title: "Documents", done: docs, ok: true, message: "" },
    { n: 2, key: "submitted", title: "Submitted to RMV", done: state.rmvSubmitted, ok: docs, message: "Collect all 4 documents first." },
    { n: 3, key: "registration", title: "Registration no.", done: Boolean(state.registrationNumber), ok: state.rmvSubmitted, message: "Submit the documents to RMV first." },
    // Recording the plate can also submit the documents in the same step (see the dialog), so it only needs the documents.
    { n: 4, key: "plate", title: "Number plate received", done: plate, ok: docs, message: "Collect all 4 documents first." },
    { n: 5, key: "cr", title: "Registration certificate (CR) received", done: state.isBookOk, ok: plate, message: "Record the number plate as received first." },
    { n: 6, key: "handover", title: "Handed over", done: handed, ok: plate && state.isBookOk, message: "Receive the number plate and the registration certificate first." },
  ]
  return steps.map(({ ok, message, ...step }) => ({ ...step, enabled: ok && !step.done, reason: step.done ? null : lock(ok, message) }))
}

export type StoredDmt = {
  hasNIC: boolean
  hasPassportPhotos: boolean
  hasMTA2: boolean
  hasFullDocsSigned: boolean
  rmvSubmittedAt: Date | null
  numberPlateStatus: string
  isBookOk: boolean
  isInsuranceOk: boolean
  registrationNumber: string | null
  registeredNumber: string | null
  crHandedOverAt: Date | null
  plateHandedOverAt: Date | null
}

/** What the stored record says, as the pure workflow state. */
export function dmtStateOf(existing: StoredDmt | null): DmtState {
  return {
    hasNIC: existing?.hasNIC ?? false,
    hasPassportPhotos: existing?.hasPassportPhotos ?? false,
    hasMTA2: existing?.hasMTA2 ?? false,
    hasFullDocsSigned: existing?.hasFullDocsSigned ?? false,
    rmvSubmitted: Boolean(existing?.rmvSubmittedAt),
    // The retired in-between plate value counts as not received.
    numberPlateStatus: existing?.numberPlateStatus === "ISSUED" ? "ISSUED" : "PENDING",
    isBookOk: existing?.isBookOk ?? false,
    isInsuranceOk: existing?.isInsuranceOk ?? false,
    registrationNumber: existing?.registrationNumber ?? existing?.registeredNumber ?? null,
    crHandedOver: Boolean(existing?.crHandedOverAt),
    plateHandedOver: Boolean(existing?.plateHandedOverAt),
  }
}

