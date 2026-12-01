import fs from "node:fs"
import type { Download, Locator, Page } from "@playwright/test"
import { test, expect, loadFixtures, pageAs } from "../fixtures"
import { db } from "../db"
import { parseMoney } from "../helpers"
import { findBike, payBike } from "../supplier"

const fx = loadFixtures()
const B = fx.supplierBikes

/** Minimal RFC 4180 reader for what lib/csv.ts writes (BOM, CRLF, quoted text, plain numbers). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  const src = text.replace(/^﻿/, "")
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ",") {
      row.push(cell)
      cell = ""
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && src[i + 1] === "\n") i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ""
    } else cell += ch
  }
  if (cell !== "" || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

async function readCsv(download: Download) {
  const file = await download.path()
  expect(file).toBeTruthy()
  return { name: download.suggestedFilename(), rows: parseCsv(fs.readFileSync(file!, "utf8")) }
}

async function exportCsv(page: Page, scope = page.locator("main")) {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    scope.getByRole("button", { name: "Export CSV" }).first().click(),
  ])
  return readCsv(download)
}

/** Click a specific export button (the ledger and the cheque list name theirs differently). */
async function exportVia(page: Page, button: Locator) {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), button.click()])
  return readCsv(download)
}

const num = (s: string) => Number(s)

test.describe.serial("CSV exports match the screen", () => {
  test("setup: a bank payment and two cheques exist for the supplier's bikes", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await payBike(page, B.csvOne.chassis, { method: "BankTransfer", amounts: { [B.csvOne.chassis]: 30000 }, reference: "TRF-CSV-1" })
    // Two cheques of 20,000, one per bike: no other spec touches these two bikes, so this spec stands alone.
    await payBike(page, B.csvOne.chassis, { method: "CHEQUE", amounts: { [B.csvOne.chassis]: 20000 }, reference: "CSV-CHQ-1", bank: "E2E Bank" })
    await payBike(page, B.csvTwo.chassis, { method: "CHEQUE", amounts: { [B.csvTwo.chassis]: 20000 }, reference: "CSV-CHQ-2", bank: "E2E Bank" })
    expect(await db.supplierBikeCheque.count({ where: { organizationId: fx.orgId, chequeNumber: { startsWith: "CSV-CHQ" } } })).toBe(2)
    await close()
  })

  test("Supplier payments: one CSV row per bike on screen, and the paid total equals the database", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto("/dashboard/suppliers/bike-payments")
    await page.locator("#f-status").selectOption("ALL")
    await page.locator("#f-supplier").selectOption(fx.supplier.id)
    // Every bike of the supplier is listed (one page holds 50).
    const total = await db.supplierBikePayable.count({ where: { organizationId: fx.orgId, supplierId: fx.supplier.id } })
    expect(total).toBeLessThanOrEqual(50)
    await expect(page.getByTestId("bike-row")).toHaveCount(total, { timeout: 60_000 })

    const { name, rows } = await exportCsv(page)
    expect(name).toMatch(/^supplier-payments-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(rows[0].slice(0, 3)).toEqual(["Supplier", "Model", "Chassis no."])
    const body = rows.slice(1)
    expect(body).toHaveLength(total)
    expect(body.every((r) => r[0] === fx.supplier.name)).toBe(true)
    // Paid column (index 9) = every active payment to the supplier, and the two bikes of the setup are in there.
    const paid = await db.supplierBikePayment.aggregate({ where: { organizationId: fx.orgId, supplierId: fx.supplier.id, status: "ACTIVE" }, _sum: { amount: true } })
    expect(body.reduce((sum, r) => sum + num(r[9]), 0)).toBe(paid._sum.amount ?? 0)
    const one = body.find((r) => r[2] === B.csvOne.chassis)!
    expect([num(one[6]), num(one[7]), num(one[8]), num(one[9]), num(one[10])]).toEqual([B.csvOne.unitPrice, B.csvOne.rmvCharge, B.csvOne.total, 50000, B.csvOne.total - 50000])
    expect(one[17]).toBe("Partly paid")
    await close()
  })

  test("Supplier ledger: every line and the closing balance equal the screen", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto(`/dashboard/suppliers/reports?supplier=${fx.supplier.id}`)
    await expect(page.getByTestId("ledger-table")).toBeVisible({ timeout: 60_000 })
    const lines = await page.getByTestId("ledger-row").count()
    const closing = parseMoney(await page.getByTestId("ledger-closing").innerText())

    const { name, rows } = await exportVia(page, page.getByTestId("export-ledger"))
    expect(name).toBe("supplier_ledger_E2E_Supplier.csv")
    expect(rows[1].slice(0, 4)).toEqual(["Date", "Type", "Description", "Reference"])
    // header lines + opening + one row per ledger entry + closing + blank + not-due line
    expect(rows[2][2]).toBe("Opening balance")
    const entries = rows.slice(3, 3 + lines)
    expect(entries).toHaveLength(lines)
    const closingRow = rows[3 + lines]
    expect(closingRow[2]).toBe("Closing balance")
    expect(num(closingRow[6])).toBe(closing)
    // Debits (bikes due, reversals) minus credits (payments) add up to the closing balance.
    const owed = entries.reduce((sum, r) => sum + num(r[4] || "0") - num(r[5] || "0"), 0)
    expect(owed).toBeCloseTo(closing, 2)
    // The setup's two cheques are on the ledger as payments by cheque.
    expect(entries.filter((r) => r[1] === "Payment" && /^Cheque CSV-CHQ-[12]$/.test(r[3]))).toHaveLength(2)
    await close()
  })

  test("Cheques: the export has the cheques on screen, with their bikes, and the amounts add up", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto("/dashboard/suppliers/cheques")
    await expect(page.getByTestId("cheque-row").first()).toBeVisible({ timeout: 60_000 })
    const onScreen = await page.getByTestId("cheque-row").count()
    const all = await db.supplierBikeCheque.findMany({ where: { organizationId: fx.orgId } })
    expect(onScreen).toBe(all.length)

    const { name, rows } = await exportVia(page, page.getByTestId("export-cheques"))
    expect(name).toBe("supplier_cheques.csv")
    expect(rows[0].slice(0, 6)).toEqual(["Cheque no", "Bank", "Cheque date", "Supplier", "Amount (Rs.)", "Status"])
    expect(rows.length - 1).toBe(all.length)
    expect(rows.slice(1).map((r) => r[0])).toEqual(expect.arrayContaining(["CSV-CHQ-1", "CSV-CHQ-2"]))
    expect(rows.slice(1).reduce((sum, r) => sum + num(r[4]), 0)).toBe(all.reduce((sum, c) => sum + c.amount, 0))
    const mine = rows.slice(1).find((r) => r[0] === "CSV-CHQ-1")!
    expect(mine[7]).toContain(B.csvOne.chassis) // the Bikes column names the bike it covers
    await findBike(page, B.csvTwo.chassis)
    await close()
  })

  test("Bike stock: the export has the rows on screen, including the battery serial", async ({ browser }) => {
    const { page, close } = await pageAs(browser, "owner")
    await page.goto("/dashboard/grn/stock")
    const summary = page.getByTestId("stock-shown-summary")
    await expect(summary).toContainText("Showing", { timeout: 60_000 })
    const total = Number((await summary.innerText()).match(/of (\d+) bikes/)![1])
    const all = await exportCsv(page)
    expect(all.name).toMatch(/^bike_stock_\d{4}-\d{2}-\d{2}\.csv$/)
    expect(all.rows[0]).toEqual([
      "Unit GRN", "Chassis number", "GRN batch", "Model", "Color", "Motor number", "Charging serial", "Battery serial", "Year", "Showroom",
    ])
    expect(all.rows.length - 1).toBe(total)

    // With a search filter the export covers only the filtered bikes.
    await page.getByRole("searchbox").fill("E2E-STOCK-XFER")
    await expect(summary).toContainText("Showing 4 of")
    const filtered = await exportCsv(page)
    expect(filtered.rows.length - 1).toBe(4)
    expect(filtered.rows.slice(1).every((r) => r[1].startsWith("E2E-STOCK-XFER") && r[7] === `BAT-${r[1]}`)).toBe(true)
    await close()
  })
})
