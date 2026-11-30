import type { Page } from "@playwright/test"
import { test, expect, loadFixtures, pageAs } from "../fixtures"
import { db } from "../db"
import { createSale } from "../helpers"

const fx = loadFixtures()
const CHASSIS = "E2E-STOCK-COMM-02"
const PLATE = "WP E2E-1234"
const DOCS = [
  ["hasNIC", "NIC / Passport copy"],
  ["hasPassportPhotos", "2 passport-size photos"],
  ["hasMTA2", "MTA-2 form"],
  ["hasFullDocsSigned", "Full documents"],
] as const

/** The DMT tracker table on the Reports overview: rows are bikes whose RMV is not Completed. */
async function trackerRow(page: Page) {
  await page.goto("/dashboard/reports")
  await expect(page.getByText("Department of Motor Traffic (DMT) Registration Tracker")).toBeVisible({ timeout: 60_000 })
  return page.getByRole("row").filter({ hasText: CHASSIS })
}

const dmt = (saleId: string) => db.dMTRegistration.findUniqueOrThrow({ where: { saleId } })
const status = (page: Page) => page.getByTestId("rmv-status")
const step = (page: Page, n: number) => page.getByTestId(`step-${n}`)

test.describe.serial("RMV: one 6-step checklist, status derived from it", () => {
  // Every step is a server save plus a refresh; on a cold dev server four of them do not fit in the default 150s.
  test.describe.configure({ timeout: 360_000 })
  let saleId = ""

  async function openSale(page: Page) {
    // Running a single test of this file: find the bike's sale instead of relying on the first test.
    if (!saleId) saleId = (await db.sale.findFirstOrThrow({ where: { vehicle: { chassisNumber: CHASSIS } } })).id
    await page.goto(`/dashboard/sales/${saleId}`)
    await expect(page.getByTestId("rmv-checklist")).toBeVisible({ timeout: 60_000 })
  }

  /** Waits for a saved change (the checklist refreshes itself, the database is the source of truth). */
  async function saved(check: () => Promise<boolean>) {
    await expect.poll(check, { timeout: 60_000 }).toBe(true)
  }

  test("a new sale starts Pending with the 4 documents missing and every later step locked", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    // Reuse the sale the commission spec made for this bike, or make one when this spec runs alone.
    const existing = await db.sale.findFirst({ where: { vehicle: { chassisNumber: CHASSIS } } })
    saleId = existing
      ? existing.id
      : (await createSale(page, { customerName: fx.customers.commInsurance.name, chassis: CHASSIS, paymentType: "CASH" })).saleId

    const record = await dmt(saleId)
    expect(record.status).toBe("Pending")
    expect(record.numberPlateStatus).toBe("PENDING")
    expect([record.hasNIC, record.hasPassportPhotos, record.hasMTA2, record.hasFullDocsSigned]).toEqual([false, false, false, false])
    expect(record.rmvSubmittedAt).toBeNull()

    await openSale(page)
    await expect(status(page)).toContainText("Pending")
    await expect(page.getByTestId("rmv-docs-counter")).toContainText("0/4 collected")
    // The four required documents are exactly the client's list.
    for (const [, label] of DOCS) await expect(page.getByTestId("step-1")).toContainText(label)
    await expect(step(page, 1)).toContainText("Documents")
    // Steps 2 to 6 say why they are locked, and their buttons are disabled.
    await expect(step(page, 2)).toContainText("Collect all 4 documents first.")
    await expect(step(page, 3)).toContainText("Submit the documents to RMV first.")
    await expect(step(page, 5)).toContainText("Record the number plate as received first.")
    await expect(page.getByTestId("submit-rmv")).toBeDisabled()
    await expect(page.getByTestId("received-PLATE")).toBeDisabled()
    await expect(page.getByTestId("received-CR")).toBeDisabled()
    await expect(page.getByTestId("reg-no-input")).toHaveCount(0)
    await expect(page.getByTestId("handover-PLATE")).toHaveCount(0)

    // The old free status dropdown and "Section C" are gone.
    await expect(page.getByText("Save progress")).toHaveCount(0)
    await expect(page.getByText("Section C")).toHaveCount(0)

    // It shows on the Pending DMT report with what is missing.
    const row = await trackerRow(page)
    await expect(row).toContainText("Pending")
    await expect(row).toContainText("Missing:")
    await expect(row).toContainText("MTA-2")
    await close()
  })

  test("ticking the 4 documents one by one moves Pending to Processing", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await openSale(page)
    for (const [index, [key]] of DOCS.entries()) {
      await page.getByTestId(`doc-${key}`).click()
      await saved(async () => (await dmt(saleId))[key])
      await expect(page.getByTestId("rmv-docs-counter")).toContainText(`${index + 1}/4 collected`)
      if (index < 3) await expect(status(page)).toContainText("Pending")
    }
    await expect(status(page)).toContainText("Processing")
    expect((await dmt(saleId)).rmvSubmittedAt).toBeNull()
    // Now step 2 can be used; the registration number (3) waits for it.
    await expect(page.getByTestId("submit-rmv")).toBeEnabled()
    await expect(step(page, 3)).toContainText("Submit the documents to RMV first.")
    await close()
  })

  test("the plate needs the registration number; with 'also submit' it submits the documents in the same step", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await openSale(page)
    await expect(page.getByTestId("received-PLATE")).toBeEnabled()
    // The certificate is still locked until the plate is received.
    await expect(page.getByTestId("received-CR")).toBeDisabled()

    await page.getByTestId("received-PLATE").click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByTestId("also-submit")).toBeChecked() // on by default: the documents are not submitted yet
    await dialog.getByTestId("confirm-received").click()
    await expect(dialog.getByTestId("documents-error")).toContainText(/registration number/i)
    expect((await dmt(saleId)).numberPlateStatus).toBe("PENDING")

    await dialog.locator("#rmv-reg-no").fill(PLATE.toLowerCase())
    await dialog.getByTestId("confirm-received").click()
    await expect(dialog).toBeHidden({ timeout: 60_000 })

    const d = await dmt(saleId)
    expect(d.numberPlateStatus).toBe("ISSUED")
    expect(d.registrationNumber).toBe(PLATE)
    expect(d.rmvSubmittedAt).not.toBeNull() // submitted by the same step
    expect(d.plateReceivedAt).not.toBeNull()
    const vehicle = await db.vehicle.findUniqueOrThrow({ where: { chassisNumber: CHASSIS } })
    expect(vehicle.registrationNumber).toBe(PLATE)

    // Steps 2, 3 and 4 are done (after a reload, so this shows what was saved); the status is still Processing.
    await openSale(page)
    await expect(step(page, 2)).toHaveAttribute("data-done", "true")
    await expect(step(page, 3)).toHaveAttribute("data-done", "true")
    await expect(step(page, 4)).toHaveAttribute("data-done", "true")
    await expect(status(page)).toContainText("Processing")
    // With the documents submitted, the collected documents can no longer be changed.
    await expect(page.getByTestId("doc-hasNIC")).toBeDisabled()
    await close()
  })

  test("Completed only after BOTH the plate and the certificate are handed over", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await openSale(page)
    // Hand-over is locked until both documents are received.
    await expect(step(page, 6)).toContainText("Receive the number plate and the registration certificate first.")
    await expect(page.getByTestId("handover-CR")).toHaveCount(0)

    await page.getByTestId("received-CR").click()
    await page.getByRole("dialog").getByTestId("confirm-received").click()
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 60_000 })
    expect((await dmt(saleId)).isBookOk).toBe(true)
    await expect(status(page)).toContainText("Processing") // received is not handed over

    // Plate first: the status does not change.
    await page.getByTestId("handover-PLATE").click()
    await page.getByRole("dialog").getByTestId("confirm-handover").click()
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 60_000 })
    await saved(async () => (await dmt(saleId)).plateHandedOverAt !== null)
    expect((await dmt(saleId)).crHandedOverAt).toBeNull()
    await expect(status(page)).toContainText("Processing")
    expect((await dmt(saleId)).status).not.toBe("Completed")
    await expect(await trackerRow(page)).toBeVisible()

    // Certificate second: now it is Completed.
    await openSale(page)
    await page.getByTestId("handover-CR").click()
    await page.getByRole("dialog").getByTestId("confirm-handover").click()
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 60_000 })
    await saved(async () => (await dmt(saleId)).status === "Completed")
    await expect(status(page)).toContainText("Completed")
    await expect(page.getByText("Completed: everything is received and handed over.")).toBeVisible()
    await expect(page.getByTestId("rmv-slip-link")).toBeVisible()
    await close()
  })

  test("a completed RMV leaves the Pending DMT report and the registry shows the plate", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto("/dashboard/reports")
    await expect(page.getByText("Department of Motor Traffic (DMT) Registration Tracker")).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole("row").filter({ hasText: CHASSIS })).toHaveCount(0)

    await page.goto("/dashboard/documents/rmv")
    await page.getByPlaceholder(/Search by customer/).fill(CHASSIS)
    // The registration number sits in the checklist's (locked) field of that bike's card.
    await expect(page.getByTestId("reg-no-input").first()).toHaveValue(PLATE, { timeout: 60_000 })
    await close()
  })

  test("undoing a hand-over reopens it: the status goes back to Processing", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await openSale(page)
    // Received documents that were handed over cannot be un-received first.
    await expect(page.getByTestId("undo-PLATE")).toHaveCount(0)
    await expect(page.getByTestId("undo-CR")).toHaveCount(0)

    page.once("dialog", (confirm) => void confirm.accept())
    await page.getByTestId("undo-handover-CR").click()
    await saved(async () => (await dmt(saleId)).crHandedOverAt === null)
    await expect(status(page)).toContainText("Processing")
    expect((await dmt(saleId)).status).not.toBe("Completed")
    await close()
  })
})
