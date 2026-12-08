// Panels: tails that mount in a rack. A tail with a rack size is one. It's built and picked
// like any tail, and the cable says which rack it's in. To the rack it's one more thing
// mounted there, so it stands in as a unit of gear (see rackable in racking.ts), made from
// the cable each time rather than kept. Other cables plug into its connectors by number, the
// way they do a unit's ports.

import { gearMatcher, type GearHit } from './match'
import { connectorPlace, connectorsAt, tailAt, type End } from './tails'
import { sameText } from './text'
import type { Cable, CableType, Gear, PanelSpot, Rack, Show } from './types'

const ENDS: End[] = ['A', 'B']

// The panel on a cable's end, when its tail is one.
export function panelAt(show: Pick<Show, 'cableTypes'>, cable: Cable, end: End): CableType | undefined {
  const tail = tailAt(show, cable, end)
  return tail?.tail?.ru ? tail : undefined
}

export const panelSpot = (cable: Cable, end: End) => (end === 'A' ? cable.panelA : cable.panelB)

// The rack a cable end's panel is in.
export function panelRack(show: Show, cable: Cable, end: End): Rack | undefined {
  const spot = panelSpot(cable, end)
  return spot && panelAt(show, cable, end) ? show.racks.find((r) => r.id === spot.rackId) : undefined
}

// Where a cable's end is: "@ Amp Rack" when its panel's in one, else its From or To.
export function endPlace(show: Show, cable: Cable, end: End): string {
  const rack = panelRack(show, cable, end)
  return rack ? `@ ${rack.name.trim() || 'Unnamed rack'}` : end === 'A' ? cable.from : cable.to
}

export const panelId = (cableId: string, end: End) => `panel:${cableId}:${end}`

// Every panel, as gear: named for its cable, with the panel for a model.
export function panelUnits(show: Pick<Show, 'cables' | 'cableTypes'>): Gear[] {
  return show.cables.flatMap((cable) =>
    ENDS.flatMap((end) => {
      const panel = panelAt(show, cable, end)
      if (!panel) return []
      return {
        id: panelId(cable.id, end),
        name: cable.name.trim(),
        categoryId: null,
        manufacturer: '',
        model: panel.name,
        qty: 1,
        ...(panelSpot(cable, end) ?? { rackId: null, rackU: null, rackSide: 'front' as const }),
        rackSlot: null,
        notes: '',
        steck: null,
        panel: { cableId: cable.id, end, ru: panel.tail!.ru!, ports: connectorsAt(show, cable, end).map((_, i) => `${i + 1}`) },
        host: null,
        listId: null,
        switchPorts: {},
      }
    }),
  )
}

// The ones in racks.
export const rackedPanels = (show: Show) => panelUnits(show).filter((g) => g.rackId)

// What's on one of a panel's connectors, by number: "#4 Main HL".
export function panelPlace(show: Show, panel: Gear, port: string): string {
  const cable = show.cables.find((c) => c.id === panel.panel?.cableId)
  if (!cable || !panel.panel) return `#${port}`
  const connectors = connectorsAt(show, cable, panel.panel.end)
  const i = Number(port) - 1
  return connectors[i] ? connectorPlace(connectors, i, cable.tails) : `#${port}`
}

// The panel connector a cable's end or patch cell names: the panel's cable, then a number
// ("FOH Mult · 4"). It takes both, so an end at "Pit Left" isn't on a panel because there's
// a cable called Pit. A cable with a panel on each end has two by one name; an interconnect's
// is the one in its rack. A cable doesn't plug into its own.
export function panelMatcher(show: Pick<Show, 'cables' | 'cableTypes'>): (text: string, cable?: Cable) => GearHit | undefined {
  const units = panelUnits(show)
  const match = gearMatcher(units)
  return (text, cable) => {
    const hit = match(text)
    if (!hit) return undefined
    const named = units.filter(
      (g) => sameText(g.name, hit.gear.name) && g.panel?.cableId !== cable?.id && g.panel?.ports.includes(hit.rest),
    )
    const rackId = cable?.deployment === 'interconnect' ? cable.rackId : null
    const gear = named.find((g) => rackId && g.rackId === rackId) ?? named[0]
    return gear && { ...hit, gear }
  }
}

// How many panels aren't in a rack yet.
export function looseCount(show: Show): number {
  return show.cables.reduce((n, c) => n + ENDS.filter((end) => panelAt(show, c, end) && !panelRack(show, c, end)).length, 0)
}

// Says where the panel on a cable's end is mounted, or that it isn't.
export function setPanel(show: Show, cableId: string, end: End, spot: PanelSpot | null): Show {
  const key = end === 'A' ? 'panelA' : 'panelB'
  return { ...show, cables: show.cables.map((c) => (c.id === cableId ? { ...c, [key]: spot } : c)) }
}
