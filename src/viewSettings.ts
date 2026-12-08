import { useEffect, useState } from 'react'

// How each person likes a screen set up (its sorting, what it's showing): kept in browser
// storage rather than the show.

export function loadViewSetting<T>(key: string, fallback: T): T {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (raw && typeof raw === 'object') return { ...fallback, ...raw }
  } catch {
    // Storage blocked or unreadable: use the fallback.
  }
  return fallback
}

export function storeViewSetting(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage blocked: the setting just won't be remembered.
  }
}

// Like useState, but remembered.
export function useViewSetting<T extends object>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => loadViewSetting(key, fallback))
  useEffect(() => storeViewSetting(key, value), [key, value])
  return [value, setValue] as const
}
