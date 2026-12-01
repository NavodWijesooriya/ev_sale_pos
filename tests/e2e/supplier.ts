import { expect, type Locator, type Page } from "@playwright/test"
import { db } from "./db"
import { loadFixtures } from "./fixtures"

export const today = () => new Date().toISOString().slice(0, 10)

/** "Rs. 1,234.50" as the supplier screens print it. */
export const money = (n: number) => `Rs. ${n.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export const PAYMENTS_URL = "/dashboard/suppliers/bike-payments"
export const CHEQUES_URL = "/dashboard/suppliers/cheques"

/** One bike's row on Supplier Payments (the table row carries the chassis number). */
export const bikeRow = (page: Page, chassis: string): Locator => page.locator(`[data-testid="bike-row"][data-chassis="${chassis}"]`)

/**
 * Open Supplier Payments showing every status, filtered to the chassis (a prefix matches several bikes).
 * Waits until the table has reloaded for that search.
 */
export async function searchBikes(page: Page, chassis: string, expectedRows = 1) {
  await page.goto(PAYMENTS_URL)
  await page.locator("#f-status").selectOption("ALL")
  await page.locator("#f-search").fill(chassis)
  // The table reloads after the (debounced) search; wait until it holds exactly the expected bikes.
  await expect(page.locator('[data-testid="bike-row"]')).toHaveCount(expectedRows, { timeout: 60_000 })
}

/** Open Supplier Payments filtered to one bike and return its row. */
export async function findBike(page: Page, chassis: string) {
  await searchBikes(page, chassis)
  const row = bikeRow(page, chassis)
  await expect(row).toBeVisible({ timeout: 60_000 })
  return row
}

export interface PayOptions {
  method?: "Cash" | "BankTransfer" | "CHEQUE"
  /** chassis -> amount. Omit to pay each listed bike's own balance (the dialog pre-fills it). */
  amounts?: Record<string, number>
  reference?: string
  bank?: string
  note?: string
  /** Tick "record it as an advance" (bikes not sold yet). */
  confirmAdvance?: boolean
  /** Tick "I confirm the overpayment". */
  confirmOverpay?: boolean
}

/** Fill the Pay dialog that is already open (does not submit). */
export async function fillPayDialog(page: Page, o: PayOptions = {}) {
  const dialog = page.getByRole("dialog", { name: /Pay supplier|Pay \d+ bikes/ })
  await expect(dialog).toBeVisible()
  if (o.method) await dialog.locator("#sbp-method").selectOption(o.method)
  for (const [chassis, amount] of Object.entries(o.amounts ?? {})) {
    await dialog.getByLabel(`Amount for ${chassis}`).fill(String(amount))
  }
  if (o.reference !== undefined) await dialog.locator("#sbp-ref").fill(o.reference)
  if (o.bank !== undefined) await dialog.locator("#sbp-bank").fill(o.bank)
  if (o.note) await dialog.locator("#sbp-note").fill(o.note)
  if (o.confirmAdvance) await dialog.locator("#sbp-advance").check()
  if (o.confirmOverpay) await dialog.locator("#sbp-over").check()
  return dialog
}

/** Pay one bike from its row's Pay button and wait for the dialog to close. */
export async function payBike(page: Page, chassis: string, o: PayOptions = {}) {
  const row = await findBike(page, chassis)
  await row.getByRole("button", { name: "Pay", exact: true }).click()
  const dialog = await fillPayDialog(page, o)
  await dialog.getByRole("button", { name: "Record payment" }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
}

/** Tick the given bikes (the search must list them all) and open "Pay selected". */
export async function openBulkPay(page: Page, searchText: string, chassisList: string[]) {
  await searchBikes(page, searchText, chassisList.length)
  for (const chassis of chassisList) await page.getByLabel(`Select ${chassis}`).check()
  await page.getByRole("button", { name: /Pay selected/ }).click()
}

/** The saved payment lines of a bike (database), oldest first. */
export async function paymentsOf(chassis: string) {
  const fx = loadFixtures()
  return db.supplierBikePayment.findMany({
    where: { organizationId: fx.orgId, payable: { vehicle: { chassisNumber: chassis } } },
    orderBy: { createdAt: "asc" },
  })
}

/** What has been paid (active payments) and is still owed on a bike, from the database. */
export async function balanceOf(chassis: string) {
  const fx = loadFixtures()
  const payable = await db.supplierBikePayable.findFirstOrThrow({
    where: { organizationId: fx.orgId, vehicle: { chassisNumber: chassis } },
    include: { payments: { where: { status: "ACTIVE" } } },
  })
  const total = payable.unitPrice + payable.rmvCharge
  const paid = payable.payments.reduce((sum, p) => sum + p.amount, 0)
  return { total, paid, balance: total - paid }
}

/** Open Cheque Management and return one cheque's row. */
export async function chequeRow(page: Page, chequeNumber: string) {
  await page.goto(CHEQUES_URL)
  const row = page.locator(`[data-testid="cheque-row"][data-cheque="${chequeNumber}"]`)
  await expect(row).toBeVisible({ timeout: 60_000 })
  return row
}
