/** Age buckets for bikes in stock (days since the GRN received date). */
export const AGING_BUCKETS = [
  { key: "0-30", label: "0–30 days", tone: "text-emerald-600" },
  { key: "31-60", label: "31–60 days", tone: "text-amber-600" },
  { key: "61-90", label: "61–90 days", tone: "text-orange-600" },
  { key: "90+", label: "90+ days", tone: "text-red-600" },
] as const

export type AgingBucketKey = (typeof AGING_BUCKETS)[number]["key"]

export function agingBucketOf(days: number): AgingBucketKey {
  if (days > 90) return "90+"
  if (days > 60) return "61-90"
  if (days > 30) return "31-60"
  return "0-30"
}
