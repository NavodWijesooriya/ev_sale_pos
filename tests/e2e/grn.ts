import { expect, type Page } from "@playwright/test"
import { db } from "./db"
import { loadFixtures } from "./fixtures"

export interface GrnBike {
  chassis: string
  battery: string
  motor?: string
  charging?: string
  /** Typed over the pre-filled model price. Omit to keep the pre-filled cost. */
  unitCost?: number
}

/** Fill one bike card of the Create GRN form. */
export async function fillGrnBike(page: Page, index: number, bike: GrnBike) {
  await page.locator(`#bike-${index}-chassis`).fill(bike.chassis)
  await page.locator(`#bike-${index}-motor`).fill(bike.motor ?? `MOTOR-${bike.chassis}`)
  await page.locator(`#bike-${index}-charging`).fill(bike.charging ?? `CHG-${bike.chassis}`)
  await page.locator(`#bike-${index}-battery`).fill(bike.battery)
  await page.locator(`#bike-${index}-color`).selectOption({ index: 1 })
  if (bike.unitCost !== undefined) await page.locator(`#bike-${index}-cost`).fill(String(bike.unitCost))
}

/** Open Create GRN and pick the showroom and (unless `supplierName` is null) the supplier. */
export async function openGrnForm(page: Page, o: { branchName?: string; supplierName?: string | null; transportRef?: string } = {}) {
  const fx = loadFixtures()
  await page.goto("/dashboard/grn/create")
  await page.getByLabel("Showroom *").selectOption({ label: o.branchName ?? fx.branchA.name })
  if (o.supplierName !== null) await page.getByLabel("Supplier *").selectOption({ label: o.supplierName ?? fx.supplier.name })
  if (o.transportRef) await page.getByLabel("Transport reference number").fill(o.transportRef)
}

/**
 * Create a GRN through the real form (supplier + per-bike unit cost, as the form now requires) and wait until it is saved.
 * Returns the saved GRN with its bikes.
 */
export async function createGrnViaForm(
  page: Page,
  o: { transportRef: string; bikes: GrnBike[]; branchName?: string; supplierName?: string },
) {
  const fx = loadFixtures()
  await openGrnForm(page, { branchName: o.branchName, supplierName: o.supplierName, transportRef: o.transportRef })
  for (const [index, bike] of o.bikes.entries()) {
    if (index > 0) await page.getByRole("button", { name: "Add bike" }).click()
    await fillGrnBike(page, index, bike)
  }
  await page.getByRole("button", { name: "Create GRN" }).click()
  // The success toast is short-lived, so assert the saved GRN instead.
  await expect
    .poll(() => db.gRN.count({ where: { organizationId: fx.orgId, transportRefNumber: o.transportRef } }), { timeout: 90_000 })
    .toBe(1)
  return db.gRN.findFirstOrThrow({
    where: { organizationId: fx.orgId, transportRefNumber: o.transportRef },
    include: { vehicles: true, items: true },
  })
}
