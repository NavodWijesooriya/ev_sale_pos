import { prisma } from "@/lib/prisma"

/** Columns that record "who did this" (foreign keys or plain ids). A user with a row in any of them has history. */
const ACTOR_COLUMNS = [
  "userId",
  "staffId",
  "createdById",
  "updatedById",
  "commissionRecipientId",
  "assignedTechnicianId",
  "dispatchedById",
  "receivedById",
  "cancelledById",
  "recordedById",
  "voidedById",
  "closedById",
]

export interface StaffHistory {
  total: number
  parts: Array<{ table: string; count: number }>
}

/**
 * How much history a user has: rows across every "who did this" column, by table
 * (sales, payments, GRNs and other audit entries, payroll and commission rows, ...).
 * `ignore` skips settings that belong to the user and are removed with them, such as their own pay settings.
 */
export async function staffHistoryOf(
  userId: string,
  ignore: Array<{ table: string; column: string }> = [],
): Promise<StaffHistory> {
  const columns = await prisma.$queryRaw<Array<{ table_name: string; column_name: string }>>`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name::text <> 'User'
      AND column_name::text = ANY(${ACTOR_COLUMNS})
  `
  const parts: Array<{ table: string; count: number }> = []
  for (const { table_name, column_name } of columns) {
    if (ignore.some((i) => i.table === table_name && i.column === column_name)) continue
    // Identifiers come from information_schema (not user input); the id is a bound parameter.
    const rows = await prisma.$queryRawUnsafe<Array<{ count: bigint }>>(
      `SELECT count(*)::bigint AS count FROM "${table_name}" WHERE "${column_name}"::text = $1`,
      userId,
    )
    const count = Number(rows[0]?.count ?? 0)
    if (count > 0) parts.push({ table: table_name, count })
  }
  return { total: parts.reduce((s, p) => s + p.count, 0), parts }
}
