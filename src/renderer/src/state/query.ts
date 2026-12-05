import { useCallback, useEffect, useReducer, useRef } from 'react'
import { notifyIfSignedOut } from '../api'

/**
 * Minimal stale-while-revalidate cache. Every view reads through useQuery so
 * switching tabs is instant, and after a change we `invalidate()` and only the
 * visible views refetch (hidden tabs refetch when they become visible).
 */

interface Entry {
  data?: unknown
  error?: Error
  promise?: Promise<unknown>
  stale: boolean
}

const entries = new Map<string, Entry>()
const fetchers = new Map<string, () => Promise<unknown>>()
const listeners = new Map<string, Set<() => void>>()

function notify(key: string): void {
  listeners.get(key)?.forEach((fn) => fn())
}

export function fetchQuery<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  fetchers.set(key, fetcher)
  const entry = entries.get(key) ?? { stale: true }
  if (entry.promise) return entry.promise as Promise<T>
  const promise = fetcher()
    .then((data) => {
      entries.set(key, { data, stale: false })
      return data
    })
    .catch((error: Error) => {
      notifyIfSignedOut(error)
      entries.set(key, { data: entry.data, error, stale: false })
      throw error
    })
    .finally(() => notify(key))
  entries.set(key, { ...entry, promise })
  notify(key)
  promise.catch(() => {})
  return promise
}

/** Mark matching keys stale. Visible views refetch right away. */
export function invalidate(match: (key: string) => boolean = () => true): void {
  for (const [key, entry] of entries) {
    if (!match(key)) continue
    entry.stale = true
    notify(key)
  }
}

export function clearQueries(): void {
  entries.clear()
  fetchers.clear()
}

export interface QueryState<T> {
  data: T | undefined
  error: Error | undefined
  loading: boolean
  refresh: () => void
}

export function useQuery<T>(key: string | null, fetcher: () => Promise<T>, active = true): QueryState<T> {
  const [, rerender] = useReducer((x: number) => x + 1, 0)
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    if (!key) return
    const maybeFetch = () => {
      const e = entries.get(key)
      if (activeRef.current && (!e || (e.stale && !e.promise))) {
        void fetchQuery(key, () => fetcherRef.current()).catch(() => {})
      }
    }
    const listener = () => {
      maybeFetch()
      rerender()
    }
    let set = listeners.get(key)
    if (!set) listeners.set(key, (set = new Set()))
    set.add(listener)
    maybeFetch()
    return () => {
      set?.delete(listener)
    }
  }, [key])

  // A hidden tab became visible: refresh if something changed meanwhile.
  useEffect(() => {
    if (!key || !active) return
    const e = entries.get(key)
    if (!e || (e.stale && !e.promise)) void fetchQuery(key, () => fetcherRef.current()).catch(() => {})
  }, [key, active])

  const refresh = useCallback(() => {
    if (key) void fetchQuery(key, () => fetcherRef.current()).catch(() => {})
  }, [key])

  const entry = key ? entries.get(key) : undefined
  return {
    data: entry?.data as T | undefined,
    error: entry?.error,
    loading: !!entry?.promise,
    refresh
  }
}
