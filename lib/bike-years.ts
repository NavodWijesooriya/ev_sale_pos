/** Model-year choices for a bike: the current year down to five years back (newest first). */
export const BIKE_YEAR_SPAN = 5

export function bikeYearOptions(now: Date = new Date()): number[] {
  const current = now.getFullYear()
  return Array.from({ length: BIKE_YEAR_SPAN + 1 }, (_, i) => current - i)
}
