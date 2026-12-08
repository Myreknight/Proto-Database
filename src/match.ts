import type { Gear } from './types'

// What a cable end or patch cell names: the unit, the text up to its port, and the port
// as typed ("Switch 1 · 24" → Switch 1, "Switch 1 · ", "24").
export interface GearHit {
  gear: Gear
  prefix: string
  rest: string
}

// The unit a cable end or patch point plugs into: the one whose name the text starts
// with ("Amp 1-A" is Amp 1). The longest name wins, and the name has to end at a break,
// so "Amp 10" isn't Amp 1. What follows the name, past any separator, is the port.
export function gearMatcher(gear: Gear[]): (text: string) => GearHit | undefined {
  // Looked up by name, so finding one doesn't mean reading through all the gear (the first
  // unit with a name wins).
  const byName = new Map<string, Gear>()
  for (const g of gear) {
    const name = g.name.trim().toLowerCase()
    if (name && !byName.has(name)) byName.set(name, g)
  }
  const longestFirst = [...new Set([...byName.keys()].map((n) => n.length))].sort((a, b) => b - a)
  return (text) => {
    const t = text.trim()
    const lower = t.toLowerCase()
    if (!lower) return undefined
    const isHit = (n: number) => !/[a-z0-9]/i.test(lower.charAt(n)) && byName.has(lower.slice(0, n))
    const length = longestFirst.find((n) => n <= lower.length && isHit(n))
    if (length === undefined) return undefined
    const after = t.slice(length)
    const sep = after.match(/^[\s\-–—·•:/#.,]*(?:port\b\s*)?/i)?.[0] ?? ''
    return { gear: byName.get(lower.slice(0, length))!, prefix: t.slice(0, length + sep.length), rest: after.slice(sep.length).trim() }
  }
}
