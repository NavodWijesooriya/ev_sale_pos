/**
 * Small concurrency limiter for database work.
 *
 * Production runs with a tiny Prisma pool (connection_limit=3), and every query in a `Promise.all` holds a connection
 * until it finishes. A request that fires 8-10 queries at once starves the pool (Prisma P2024: "Timed out fetching a
 * new connection from the connection pool"). Use `allLimited` instead of a raw `Promise.all` whenever a request runs
 * more than ~3 queries; results come back in the same order and with the same types, only fewer run at the same time.
 *
 * Pass TASKS (`() => prisma...`), not already-started promises: a Prisma query only starts when it is awaited.
 * Never wrap a task that itself waits for other limited tasks of the same limiter (that can deadlock).
 */

export const DEFAULT_DB_CONCURRENCY = 2

export type Limiter = <T>(task: () => PromiseLike<T>) => Promise<T>

export function createLimiter(concurrency: number = DEFAULT_DB_CONCURRENCY): Limiter {
  const max = Math.max(1, Math.floor(concurrency))
  let active = 0
  const queue: Array<() => void> = []
  const release = () => {
    active--
    queue.shift()?.()
  }
  return <T>(task: () => PromiseLike<T>) =>
    new Promise<T>((resolve, reject) => {
      const run = () => {
        active++
        Promise.resolve()
          .then(task)
          .then(resolve, reject)
          .finally(release)
      }
      if (active < max) run()
      else queue.push(run)
    })
}

type TaskResults<T extends readonly (() => PromiseLike<unknown>)[]> = { [K in keyof T]: Awaited<ReturnType<T[K]>> }

/** `Promise.all` for database tasks with at most `concurrency` running at once (default 2). Same result shape as Promise.all. */
export function allLimited<const T extends readonly (() => PromiseLike<unknown>)[]>(
  tasks: T,
  options: { concurrency?: number; limit?: Limiter } = {},
): Promise<TaskResults<T>> {
  const limit = options.limit ?? createLimiter(options.concurrency)
  return Promise.all(tasks.map((task) => limit(task))) as Promise<TaskResults<T>>
}
