// Panels: tails that mount in a rack. A tail with a rack size is one. It's built and picked
// like any tail, and the cable says which rack it's in. To the rack it's one more thing
// mounted there, so it stands in as a unit of gear (see rackable in racking.ts), made from
// the cable each time rather than kept.

import { tailAt, type End } from './tails'
import type { Cable, CableType, Gear, PanelSpot, Rack, Show } from './types'

const ENDS: End[] = ['A', 'B']

// The panel on a cable's end, when its tail is one.
export function panelAt(show: Show, cable: Cable, end: End): CableType | undefined {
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

// The panels in racks, as gear: named for their cables, with the panel for a model.
export function rackedPanels(show: Show): Gear[] {
  return show.cables.flatMap((cable) =>
    ENDS.flatMap((end) => {
      const spot = panelSpot(cable, end)
      const panel = spot && panelAt(show, cable, end)
      if (!panel) return []
      return {
        id: panelId(cable.id, end),
        name: cable.name.trim(),
        categoryId: null,
        manufacturer: '',
        model: panel.name,
        qty: 1,
        ...spot,
        rackSlot: null,
        notes: '',
        steck: null,
        panel: { cableId: cable.id, end, ru: panel.tail!.ru! },
        host: null,
        listId: null,
        switchPorts: {},
      }
    }),
  )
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
