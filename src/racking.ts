import { gearModelOf, gearRu } from './models'
import { panelAt, panelId, panelSpot, rackedPanels, setPanel } from './panels'
import type { End } from './tails'
import type { Gear, LineRoute, Rack, RackSide, RackSlot, Show } from './types'

// One rack unit, per EIA-310.
export const INCHES_PER_U = 1.75

// Everything that goes in racks: the show's gear, and the panels on its cables.
export const rackable = (show: Show): Gear[] => [...show.gear, ...rackedPanels(show)]

export function isHalfWidth(show: Show, g: Gear): boolean {
  return gearModelOf(show, g)?.halfWidth ?? false
}

// Rack units a unit takes up (a bulk line stacks its pieces), or null if its model has
// no rack size.
export function stackHeight(show: Show, g: Gear): number | null {
  const ru = gearRu(show, g)
  return ru ? ru * g.qty : null
}

// A unit as it sits in its rack. Rows run from bottom (inclusive) for height rack units;
// slot is null for full-width gear.
export interface Placed {
  gear: Gear
  bottom: number
  height: number
  side: RackSide
  slot: RackSlot | null
}

export const topOf = (p: Pick<Placed, 'bottom' | 'height'>) => p.bottom + p.height - 1

export function placedIn(show: Show, rackId: string): Placed[] {
  return rackable(show).flatMap((g) => {
    if (g.rackId !== rackId || g.rackU == null) return []
    const height = stackHeight(show, g)
    if (!height) return []
    const slot = isHalfWidth(show, g) ? (g.rackSlot ?? 'left') : null
    return [{ gear: g, bottom: g.rackU, height, side: g.rackSide, slot }]
  })
}

// What's in a rack, top to bottom by where it sits (front rails before rear); what has no
// spot yet comes last.
export function inRackOrder(show: Show, rackId: string): Gear[] {
  const placed = new Map(placedIn(show, rackId).map((p) => [p.gear.id, p]))
  return rackable(show)
    .filter((g) => g.rackId === rackId)
    .sort((a, b) => {
      const pa = placed.get(a.id)
      const pb = placed.get(b.id)
      if (!pa || !pb) return (pa ? 0 : 1) - (pb ? 0 : 1)
      return topOf(pb) - topOf(pa) || (pa.side === 'front' ? 0 : 1) - (pb.side === 'front' ? 0 : 1)
    })
}

type Footprint = Pick<Placed, 'bottom' | 'height' | 'side' | 'slot'>

const overlaps = (a: Footprint, b: Footprint) =>
  a.side === b.side &&
  a.bottom < b.bottom + b.height &&
  b.bottom < a.bottom + a.height &&
  (a.slot == null || b.slot == null || a.slot === b.slot)

// Where a unit fits on one side: the highest free spot from the top of the rack down,
// left half before right for half-width gear. With no room, or no rack size, it goes on
// top of what's there, so it still shows (as over the top, if the rack has a size).
export function findSpot(show: Show, rack: Rack, g: Gear, side: RackSide): { u: number; slot: RackSlot | null } | null {
  const height = stackHeight(show, g)
  if (!height) return null
  const slots: (RackSlot | null)[] = isHalfWidth(show, g) ? ['left', 'right'] : [null]
  const others = placedIn(show, rack.id).filter((p) => p.gear.id !== g.id)
  const fits = (u: number, slot: RackSlot | null) => !others.some((o) => overlaps({ bottom: u, height, side, slot }, o))
  if (rack.size) {
    for (let u = rack.size - height + 1; u >= 1; u--) {
      for (const slot of slots) if (fits(u, slot)) return { u, slot }
    }
  }
  const highest = Math.max(rack.size ?? 0, ...others.filter((o) => o.side === side).map(topOf))
  return { u: highest + 1, slot: slots[0] }
}

// Changes where something's mounted.
function mount(show: Show, id: string, changes: Partial<Pick<Gear, 'rackId' | 'rackU' | 'rackSide' | 'rackSlot'>>): Show {
  const panel = rackedPanels(show).find((g) => g.id === id)
  if (!panel?.panel) return { ...show, gear: show.gear.map((g) => (g.id === id ? { ...g, ...changes } : g)) }
  const { rackId, rackU, rackSide } = { ...panel, ...changes }
  return setPanel(show, panel.panel.cableId, panel.panel.end, rackId ? { rackId, rackU, rackSide } : null)
}

// Gives a unit in a rack a spot if it has a rack size and none yet.
export function placeGear(show: Show, gearId: string): Show {
  const g = rackable(show).find((u) => u.id === gearId)
  const rack = g?.rackId ? show.racks.find((r) => r.id === g.rackId) : undefined
  if (!g || !rack || g.rackU != null) return show
  const spot = findSpot(show, rack, g, g.rackSide)
  if (!spot) return show
  return mount(show, gearId, { rackU: spot.u, rackSlot: spot.slot })
}

// Places every unit in a rack (or all racks) that has a size but no spot, in list order,
// so a rack listed top to bottom fills from the top down.
export function placeUnplaced(show: Show, rackId?: string): Show {
  let next = show
  for (const g of rackable(show)) {
    if (g.rackId && (!rackId || g.rackId === rackId) && g.rackU == null) next = placeGear(next, g.id)
  }
  return next
}

// Puts a unit in a rack (or takes it out, with null) and finds it a spot.
export function setGearRack(show: Show, gearId: string, rackId: string | null): Show {
  const next = mount(show, gearId, { rackId, rackU: null, rackSlot: null })
  return rackId ? placeGear(next, gearId) : next
}

// The same, for the panel on a cable's end.
export function setPanelRack(show: Show, cableId: string, end: End, rackId: string | null): Show {
  const next = setPanel(show, cableId, end, rackId ? { rackId, rackU: null, rackSide: 'front' } : null)
  return rackId ? placeGear(next, panelId(cableId, end)) : next
}

// Puts a tail on a cable's end, or takes it off (null). A panel goes in the rack of the one
// it replaces, else an interconnect's own.
export function setTail(show: Show, cableId: string, end: End, tailId: string | null): Show {
  const cable = show.cables.find((c) => c.id === cableId)
  if (!cable) return show
  const next = {
    ...show,
    cables: show.cables.map((c) => (c.id !== cableId ? c : end === 'A' ? { ...c, tailATypeId: tailId } : { ...c, tailBTypeId: tailId })),
  }
  const ru = show.cableTypes.find((t) => t.id === tailId)?.tail?.ru
  const was = panelAt(show, cable, end)?.tail?.ru
  // One the same size stays right where it was.
  if (ru && ru === was) return next
  const rackId = was ? panelSpot(cable, end)?.rackId : cable.deployment === 'interconnect' ? cable.rackId : null
  return setPanelRack(next, cableId, end, (ru && rackId) || null)
}

export function setRackPosition(
  show: Show,
  gearId: string,
  changes: Partial<Pick<Gear, 'rackU' | 'rackSide' | 'rackSlot'>>,
): Show {
  return mount(show, gearId, changes)
}

// Moves a unit up or down one rack unit (not below U1).
export function nudgeGear(show: Show, gearId: string, step: 1 | -1): Show {
  const g = rackable(show).find((u) => u.id === gearId)
  if (!g || g.rackU == null) return show
  return setRackPosition(show, gearId, { rackU: Math.max(1, g.rackU + step) })
}

// What's wrong with where each unit sits: overlapping another, or above the top of the rack.
export function rackProblems(show: Show, rack: Rack): Map<string, string> {
  const problems = new Map<string, string>()
  const placed = placedIn(show, rack.id)
  for (const p of placed) {
    const clash = placed.find((o) => o !== p && overlaps(p, o))
    if (clash) {
      problems.set(p.gear.id, `Overlaps ${clash.gear.name.trim() || clash.gear.model.trim() || 'another unit'}`)
    } else if (rack.size && topOf(p) > rack.size) {
      problems.set(p.gear.id, `Above the top of the ${rack.size}U rack`)
    }
  }
  return problems
}

// Rack units with something on the front rails, counting each row once.
export function frontRowsUsed(show: Show, rackId: string): number {
  const rows = new Set<number>()
  for (const p of placedIn(show, rackId)) {
    if (p.side !== 'front') continue
    for (let u = p.bottom; u < p.bottom + p.height; u++) rows.add(u)
  }
  return rows.size
}

// --- Patch lines ---

// Sets how cables' lines run in a rack's elevation or flow, or (with null) lets them hang
// straight again. Ones for cables that are gone go too.
export function routeLines(show: Show, rackId: string, view: 'elevation' | 'flow', routes: Record<string, LineRoute | null>): Show {
  const ids = new Set(show.cables.map((c) => c.id))
  const merged = (was: Record<string, LineRoute>) =>
    Object.fromEntries(Object.entries({ ...was, ...routes }).filter((entry): entry is [string, LineRoute] => !!entry[1] && ids.has(entry[0])))
  return {
    ...show,
    racks: show.racks.map((r) =>
      r.id !== rackId ? r : view === 'flow' ? { ...r, flow: { ...r.flow, lines: merged(r.flow.lines) } } : { ...r, lines: merged(r.lines) },
    ),
  }
}

// A cable patched somewhere new doesn't keep the way it ran before.
export const dropRoutes = (show: Show, cableId: string): Show =>
  show.racks.some((r) => r.lines[cableId] || r.flow.lines[cableId])
    ? show.racks.reduce((s, r) => routeLines(routeLines(s, r.id, 'elevation', { [cableId]: null }), r.id, 'flow', { [cableId]: null }), show)
    : show
