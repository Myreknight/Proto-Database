import { cardPorts, cardsIn, isCardModel, uniquePorts } from './cards'
import { GEAR_MODEL_HEADERS, parseCsv, parseHalfWidth, parseNumbering, parseRu, RU_HEADERS, toCsv, type GearModelRow } from './csv'
import { newId } from './ids'
import { gearMatcher, type GearHit } from './match'
import { gearModelOf, gearRu, modelKey, newModel } from './models'
import { layoutFromCsv, layoutToCsv, parseSwitchRows } from './network'
import { panelMatcher, panelUnits } from './panels'
import { expandPorts, findPort, portKey, portKeys, portsAfter, textSeries } from './ports'
import { frontRowsUsed, placeGear, placeUnplaced, rackable } from './racking'
import { ensureRack, pathIds, rackById, renameCable, starterModelRows, steckMount, typeById, visibleTails } from './show'
import { compareText } from './sorting'
import { connectorInfo, genericIn, isSteck, quarterRoom, steckPorts, steckSummary, tailRoom } from './stecks'
import { connectorPlace, connectorsAt, tailChannels } from './tails'
import { andList, makeAndModel, sameText } from './text'
import type { Cable, Gear, GearCategory, GearList, GearModel, Show } from './types'

export { gearModelOf, gearRu, modelKey }

export function newGear(overrides: Partial<Gear> = {}): Gear {
  return {
    id: newId(),
    name: '',
    categoryId: null,
    manufacturer: '',
    model: '',
    qty: 1,
    rackId: null,
    rackU: null,
    rackSide: 'front',
    rackSlot: null,
    notes: '',
    steck: null,
    host: null,
    listId: null,
    switchPorts: {},
    ...overrides,
  }
}

// The list new gear goes on: the show's first.
export const defaultListId = (show: Show): string | null => show.info.gearLists[0]?.id ?? null

export function gearListById(show: Show, id: string | null) {
  return id ? show.info.gearLists.find((l) => l.id === id) : undefined
}

// "Amp 1", or "d&b D80" for a bulk line with no name.
export function gearLabel(g: Gear): string {
  return g.name.trim() || makeAndModel(g) || 'Unnamed gear'
}

export function categoryById(show: Show, id: string | null): GearCategory | undefined {
  return id ? show.gearCategories.find((c) => c.id === id) : undefined
}

// Unit names, for suggestions (typing "Amp" offers Amp 1, Amp 2…). Stecks are picked in their own slot field.
export function gearNames(show: Pick<Show, 'gear'>): string[] {
  const names = new Set(show.gear.filter((g) => !g.steck).map((g) => g.name.trim()).filter(Boolean))
  return [...names].sort(compareText)
}

// What's in a rack, panels included.
export function rackGear(show: Show, rackId: string): Gear[] {
  return rackable(show).filter((g) => g.rackId === rackId)
}

// Rack units the gear in a rack takes up, counting a bulk line's quantity.
export function rackRu(show: Show, rackId: string): number {
  return frontRowsUsed(show, rackId)
}

// A unit's ports: its model's, then those of the cards in its slots (see cards.ts).
export function gearPorts(show: Show, g: Gear): string[] {
  if (g.steck) return steckPorts()
  if (g.panel) return g.panel.ports
  const own = expandPorts(gearModelOf(show, g)?.ports ?? '')
  return show.gear.some((c) => c.host?.gearId === g.id) ? uniquePorts([...own, ...cardPorts(show, g)]) : own
}

// The gear cable ends and patch cells can link to: everything but the cards in slots,
// whose ports belong to the unit they're in.
export const linkable = (show: Show) => show.gear.filter((g) => !g.host)

// Finds what a cable end or patch cell plugs into: a unit of gear, or a panel's connector.
// The longer name wins, and gear over a panel with the same one.
function patchMatcher(show: Show): (text: string, cable?: Cable) => GearHit | undefined {
  const unit = gearMatcher(linkable(show))
  const panel = panelMatcher(show)
  return (text, cable) => {
    const [a, b] = [unit(text), panel(text, cable)]
    return b && (!a || b.prefix.length > a.prefix.length) ? b : a
  }
}

// Units that share this one's model (and so its ports), including itself.
export function sameModel(show: Show, g: Gear): Gear[] {
  const key = modelKey(g.manufacturer, g.model)
  return key ? show.gear.filter((u) => modelKey(u.manufacturer, u.model) === key) : [g]
}

// Changes a unit's model in the library, adding the model the first time (filed under
// the unit's category).
export function setModelField(
  show: Show,
  g: Pick<Gear, 'manufacturer' | 'model' | 'categoryId'>,
  changes: Partial<Omit<GearModel, 'id'>>,
): Show {
  const key = modelKey(g.manufacturer, g.model)
  if (!key) return show
  const exists = show.gearModels.some((m) => modelKey(m.manufacturer, m.model) === key)
  return {
    ...show,
    gearModels: exists
      ? show.gearModels.map((m) => (modelKey(m.manufacturer, m.model) === key ? { ...m, ...changes } : m))
      : [
          ...show.gearModels,
          newModel({ manufacturer: g.manufacturer.trim(), model: g.model.trim(), categoryId: g.categoryId, ...changes }),
        ],
  }
}

export function setModelPorts(show: Show, g: Pick<Gear, 'manufacturer' | 'model' | 'categoryId'>, ports: string): Show {
  return setModelField(show, g, { ports })
}

// After a unit's make or model is edited, its old model's ports come along if the new
// model isn't in the library yet, so fixing a typo doesn't lose them.
export function carryModelPorts(show: Show, gearId: string, before: Pick<Gear, 'manufacturer' | 'model'>): Show {
  const unit = show.gear.find((g) => g.id === gearId)
  const old = gearModelOf(show, before)
  if (!unit || !old || modelKey(before.manufacturer, before.model) === modelKey(unit.manufacturer, unit.model)) return show
  if (gearModelOf(show, unit)) return show
  return setModelField(show, unit, {
    ports: old.ports,
    ru: old.ru,
    halfWidth: old.halfWidth,
    categoryId: old.categoryId,
    notes: old.notes,
  })
}

// What a unit's model already knows: the manufacturer, when only one library model has
// that name, and the category, when the unit has none.
export function fromLibrary(show: Show, unit: Gear): Gear {
  let next = unit
  const model = next.model.trim().toLowerCase()
  if (model && !next.manufacturer.trim()) {
    const named = show.gearModels.filter((m) => m.model.trim().toLowerCase() === model && m.manufacturer.trim())
    if (named.length === 1) next = { ...next, manufacturer: named[0].manufacturer.trim() }
  }
  const record = gearModelOf(show, next)
  if (!record) return next
  // Matched ignoring case, so "ad4q" takes the library's spelling.
  if (record.manufacturer.trim() !== next.manufacturer || record.model.trim() !== next.model) {
    next = { ...next, manufacturer: record.manufacturer.trim(), model: record.model.trim() }
  }
  if (!next.categoryId && record.categoryId) next = { ...next, categoryId: record.categoryId }
  return next
}

export function applyLibrary(show: Show, gearId: string): Show {
  const unit = show.gear.find((g) => g.id === gearId)
  if (!unit) return show
  const next = fromLibrary(show, unit)
  return next === unit ? show : { ...show, gear: show.gear.map((g) => (g.id === gearId ? next : g)) }
}

// Renames a library model, and the units of that model with it, so they keep its ports.
export function renameGearModel(show: Show, modelId: string, manufacturer: string, model: string): Show {
  const record = show.gearModels.find((m) => m.id === modelId)
  if (!record) return show
  const oldKey = modelKey(record.manufacturer, record.model)
  return {
    ...show,
    gearModels: show.gearModels.map((m) => (m.id === modelId ? { ...m, manufacturer, model } : m)),
    gear: oldKey
      ? show.gear.map((g) =>
          modelKey(g.manufacturer, g.model) === oldKey ? { ...g, manufacturer: manufacturer.trim(), model: model.trim() } : g,
        )
      : show.gear,
  }
}

export interface ModelImport {
  show: Show
  updated: number
  added: number
  newCategories: string[]
}

// A category's or list's id by its name, adding it (and its name to `added`) if it's new.
function idByName(list: { id: string; name: string }[], name: string, added: string[]): string | null {
  if (!name) return null
  const there = list.find((x) => sameText(x.name, name))
  if (there) return there.id
  const id = newId()
  list.push({ id, name })
  added.push(name)
  return id
}

// Merges model rows into the library by manufacturer and model. "replace" (an import)
// overwrites models already there; "fill" (the starter list) only fills their blank rack
// size, ports and category. Models not in the library yet are added either way.
export function mergeGearModels(show: Show, rows: GearModelRow[], mode: 'replace' | 'fill'): ModelImport {
  const gearCategories = [...show.gearCategories]
  const gearModels = [...show.gearModels]
  const newCategories: string[] = []
  let updated = 0
  let added = 0
  const categoryFor = (name: string) => idByName(gearCategories, name, newCategories)
  for (const row of rows) {
    const key = modelKey(row.manufacturer, row.model)
    const i = gearModels.findIndex((m) => modelKey(m.manufacturer, m.model) === key)
    if (i >= 0 && mode === 'fill') {
      const m = gearModels[i]
      const ru = parseRu(row.ru)
      const changes: Partial<GearModel> = {}
      if (m.ru == null && ru != null) changes.ru = ru
      if (!m.ports.trim() && row.ports) {
        changes.ports = row.ports
        if (!m.notes.trim()) changes.notes = row.notes
      }
      if (!m.categoryId && row.category) changes.categoryId = categoryFor(row.category)
      if (!m.slots.trim() && row.slots) changes.slots = row.slots
      if (!m.card.trim() && row.card) {
        changes.card = row.card
        changes.cardNumbering = parseNumbering(row.numbering)
      }
      if (!m.switchLayout && parseSwitchRows(row.switch)) changes.switchLayout = layoutFromCsv({ ...row, ports: changes.ports ?? m.ports })
      if (Object.keys(changes).length) {
        gearModels[i] = { ...m, ...changes }
        updated++
      }
      continue
    }
    const fields = {
      manufacturer: row.manufacturer,
      model: row.model,
      categoryId: categoryFor(row.category),
      ru: parseRu(row.ru),
      halfWidth: parseHalfWidth(row.width),
      slots: row.slots,
      card: row.card,
      cardNumbering: parseNumbering(row.numbering),
      switchLayout: layoutFromCsv(row),
      ports: row.ports,
      notes: row.notes,
    }
    if (i >= 0) {
      gearModels[i] = { ...gearModels[i], ...fields }
      updated++
    } else {
      gearModels.push({ id: newId(), ...fields })
      added++
    }
  }
  return { show: { ...show, gearCategories, gearModels }, updated, added, newCategories }
}

// What the starter list would add to this show's library, or fill into blanks.
export function starterChanges(show: Show): { missing: number; fills: number } {
  let missing = 0
  let fills = 0
  for (const r of starterModelRows()) {
    const m = gearModelOf(show, r)
    if (!m) missing++
    else if (
      (m.ru == null && parseRu(r.ru) != null) ||
      (!m.ports.trim() && r.ports) ||
      (!m.categoryId && r.category) ||
      (!m.slots.trim() && r.slots) ||
      (!m.card.trim() && r.card) ||
      (!m.switchLayout && parseSwitchRows(r.switch))
    )
      fills++
  }
  return { missing, fills }
}

export function applyStarterModels(show: Show): ModelImport {
  return mergeGearModels(show, starterModelRows(), 'fill')
}

export function gearModelsToCsv(show: Show): string {
  return toCsv([
    GEAR_MODEL_HEADERS,
    ...show.gearModels.map((m) => [
      m.manufacturer,
      m.model,
      categoryById(show, m.categoryId)?.name ?? '',
      m.ru == null ? '' : String(m.ru),
      m.halfWidth ? 'Half' : '',
      m.slots,
      m.card,
      m.card.trim() ? (m.cardNumbering === 'continue' ? 'Count on' : 'Per slot') : '',
      ...layoutToCsv(m.switchLayout),
      m.ports,
      m.notes,
    ]),
  ])
}

// One cable end or patch cell that names a piece of gear.
export interface PatchPoint {
  cable: Cable
  // Which box: "from", "to", "patchA-0"….
  field: string
  // Which connector. A From and a Patch A cell on a one-connector end are the same plug,
  // so naming the same port in both isn't a clash.
  slot: string
  place: string
  text: string
  gear: Gear
  // The port it names, as the model lists it, or as typed if the model has no port list.
  port: string | null
  issue: string | null
}

export interface PatchReport {
  byGear: Map<string, PatchPoint[]>
  byField: Map<string, PatchPoint>
  // Warnings, counted by plug: on gear ports, and on what's built into racks (steck slots
  // and panels).
  issues: number
  rackIssues: number
  // "Switch 1 · 3" for every listed port, or panel connector, nothing is patched to yet
  // (steck rails aside).
  freePorts: string[]
  // "SR 1 · 3" for steck rail quarters with room: on the inside (for interconnects), on the
  // outside (for cables from the rest of the world), or empty (for a tail).
  freeSteckSlots: Record<SteckFace | 'whole', string[]>
}

// A steck slot has two sides: inside the rack, where interconnects and a tail's pairs plug
// in, and outside, where cables run out to the rest of the world.
export type SteckFace = 'inside' | 'outside'

// Which side of a steck slot something is on, going by what it is: an interconnect or a
// tail's pair is inside, any other cable is outside, and a tail mounted in the slot fills
// both (its fan inside, its trunk outside).
export function steckFaces(show: Show, p: PatchPoint): SteckFace[] {
  if (p.field === 'steckA' || p.field === 'steckB') {
    if (steckMount(show, p.cable, p.field === 'steckA' ? 'A' : 'B').tail) return ['inside', 'outside']
  } else if (p.field.startsWith('patch')) {
    return ['inside']
  }
  return [p.cable.deployment === 'interconnect' ? 'inside' : 'outside']
}

export const fieldKey = (cableId: string, field: string) => `${cableId}|${field}`

// Every cable end and patch cell that names gear, with its port checked against the
// model's port list and against everything else patched to that port.
//
// Every tab and printout works from this, so the last one is kept until something it reads
// changes.
let lastReport: { show: Show; report: PatchReport } | null = null

export function patchReport(show: Show): PatchReport {
  const last = lastReport
  const same = last && (['cables', 'cableTypes', 'gear', 'gearModels'] as const).every((list) => last.show[list] === show[list])
  if (same && last.show.info.sameNames === show.info.sameNames) return last.report
  const report = buildPatchReport(show)
  lastReport = { show, report }
  return report
}

function buildPatchReport(show: Show): PatchReport {
  const match = patchMatcher(show)
  const matchGear = gearMatcher(linkable(show))
  const portLists = new Map<string, string[]>()
  const portsOf = (g: Gear) => {
    let ports = portLists.get(g.id)
    if (!ports) {
      ports = gearPorts(show, g)
      portLists.set(g.id, ports)
    }
    return ports
  }
  const points: PatchPoint[] = []
  const add = (cable: Cable, field: string, slot: string, place: string, text: string) => {
    const hit = field.startsWith('steck') ? matchGear(text) : match(text, cable)
    if (!hit) return
    const ports = portsOf(hit.gear)
    let port: string | null = null
    let issue: string | null = null
    if (hit.rest && ports.length) {
      const found = findPort(ports, hit.rest)
      if (found.port !== null) port = found.port
      else if (found.candidates.length) issue = `“${hit.rest}” could be ${found.candidates.join(' or ')}`
      else issue = `${gearLabel(hit.gear)} has no port “${hit.rest}”`
    } else if (hit.rest) {
      port = hit.rest
    }
    points.push({ cable, field, slot: `${cable.id}|${slot}`, place, text, gear: hit.gear, port, issue })
  }

  for (const cable of show.cables) {
    const tails = visibleTails(show, cable)
    for (const end of ['A', 'B'] as const) {
      const connectors = connectorsAt(show, cable, end)
      const count = connectors.length
      add(cable, end === 'A' ? 'from' : 'to', count === 1 ? `${end}0` : `${end}`, `End ${end}`, end === 'A' ? cable.from : cable.to)
      // The tail's multipin (or the cable's own connector) in a steck slot is a plug of its own.
      if (end === 'A' ? cable.steckA : cable.steckB) {
        add(cable, `steck${end}`, `${end}steck`, `End ${end} steck`, end === 'A' ? cable.steckAAt : cable.steckBAt)
      }
      const field = end === 'A' ? 'patchA' : 'patchB'
      for (let i = 0; i < count; i++) {
        const row = count === 1 ? '' : `${connectorPlace(connectors, i, tails)} · `
        add(cable, `${field}-${i}`, `${end}${i}`, `${row}Patch ${end}`, tails[i][field])
      }
    }
  }

  // The cables on each panel connector, by the connector's own plug. A tail's patch cell can
  // say where the one on it goes, so the two naming the same port isn't a clash.
  const onPanel = new Map<string, Set<string>>()
  for (const p of points) {
    if (!p.gear.panel || !p.port) continue
    const plug = `${p.gear.panel.cableId}|${p.gear.panel.end}${Number(p.port) - 1}`
    onPanel.set(plug, (onPanel.get(plug) ?? new Set()).add(p.cable.id))
  }
  const oneRun = (p: PatchPoint, o: PatchPoint) => !!onPanel.get(p.slot)?.has(o.cable.id) || !!onPanel.get(o.slot)?.has(p.cable.id)

  // Two connections on one port warn on both, naming the other.
  const onPort = new Map<string, PatchPoint[]>()
  for (const p of points) {
    if (!p.port) continue
    const key = `${p.gear.id}|${portKey(p.port)}`
    const list = onPort.get(key)
    if (list) list.push(p)
    else onPort.set(key, [p])
  }
  for (const list of onPort.values()) {
    if (isSteck(list[0].gear)) {
      steckPortIssues(show, list)
      if (show.info.sameNames) steckNameIssues(show, list)
      continue
    }
    for (const p of list) {
      const others = list.filter((o, i) => o.slot !== p.slot && !oneRun(p, o) && list.findIndex((x) => x.slot === o.slot) === i)
      if (others.length && !p.issue) {
        const who = others.map((o) => `${o.cable.name || 'Unnamed'} (${o.place})`).join(', ')
        p.issue = `${gearLabel(p.gear)} · ${p.port} is also used by ${who}`
      }
    }
  }

  // A patch cell that says something else than where the cable on its connector goes.
  if (onPanel.size) {
    const gearEnds = new Map<string, PatchPoint[]>()
    for (const p of points) {
      if (!p.gear.panel && !isSteck(p.gear)) gearEnds.set(p.cable.id, [...(gearEnds.get(p.cable.id) ?? []), p])
    }
    const at = (p: PatchPoint) => `${gearLabel(p.gear)}${p.port ? ` · ${p.port}` : ''}`
    for (const p of points) {
      const there = p.gear.panel || p.issue ? [] : [...(onPanel.get(p.slot) ?? [])].flatMap((id) => gearEnds.get(id) ?? [])
      if (there.length && !there.some((o) => at(o) === at(p))) {
        p.issue = `${there[0].cable.name || 'The cable'} on this connector goes to ${at(there[0])}`
      }
    }
  }

  const byGear = new Map<string, PatchPoint[]>()
  const byField = new Map<string, PatchPoint>()
  for (const p of points) {
    const list = byGear.get(p.gear.id)
    if (list) list.push(p)
    else byGear.set(p.gear.id, [p])
    byField.set(fieldKey(p.cable.id, p.field), p)
  }

  const freePorts: string[] = []
  const freeSteckSlots: PatchReport['freeSteckSlots'] = { inside: [], outside: [], whole: [] }
  for (const g of [...show.gear, ...panelUnits(show)]) {
    const name = g.name.trim()
    if (!name) continue
    const steck = isSteck(g)
    const ports = portsOf(g)
    const keys = portKeys(ports)
    for (const [i, port] of ports.entries()) {
      const here = onPort.get(`${g.id}|${keys[i]}`) ?? []
      if (!steck) {
        if (!here.length) freePorts.push(`${name} · ${port}`)
        continue
      }
      // A tail fills a quarter; connectors share one, side by side, with any generic ones.
      const generic = genericIn(g.steck!, port)
      if (generic.whole || here.some((p) => isTailMount(show, p))) continue
      if (!here.length && !generic.list.length) freeSteckSlots.whole.push(`${name} · ${port}`)
      const room = quarterRoom(g.steck!.ru)
      for (const face of ['inside', 'outside'] as const) {
        if (sideUse(show, here, face) + generic.size < room) freeSteckSlots[face].push(`${name} · ${port}`)
      }
    }
  }

  // Counted by plug, so a From and Patch A cell on the same connector warn once.
  const built = (g: Gear) => isSteck(g) || !!g.panel
  const warned = (inRacks: boolean) => new Set(points.filter((p) => p.issue && built(p.gear) === inRacks).map((p) => p.slot)).size
  return { byGear, byField, issues: warned(false), rackIssues: warned(true), freePorts, freeSteckSlots }
}

const pointEnd = (p: PatchPoint): 'A' | 'B' =>
  p.field === 'from' || p.field === 'steckA' || p.field.startsWith('patchA') ? 'A' : 'B'

// The connector at a patch point: what mounts in a steck, a tail's jack for a patch cell,
// or the cable's own connector at that end.
function pointConnector(show: Show, p: PatchPoint): string {
  const end = pointEnd(p)
  if (p.field.startsWith('steck')) return steckMount(show, p.cable, end).connector
  const patch = /^patch[AB]-(\d+)$/.exec(p.field)
  if (patch) return connectorsAt(show, p.cable, end)[Number(patch[1])]?.connector ?? ''
  const type = typeById(show, p.cable.typeId)
  return (end === 'A' ? type?.endA : type?.endB) ?? ''
}

// Whether a point is a tail's G-block mounted in a steck quarter.
const isTailMount = (show: Show, p: PatchPoint) =>
  p.field.startsWith('steck') && !!steckMount(show, p.cable, pointEnd(p)).tail

// How much of a quarter's side its connectors take, in D-size spaces.
const sideUse = (show: Show, points: PatchPoint[], face: SteckFace) =>
  points
    .filter((p) => steckFaces(show, p).includes(face))
    .reduce((n, p) => n + connectorInfo(pointConnector(show, p)).size, 0)

// A steck quarter holds one tail's G-block, which fills it, or panel connectors side by
// side, two D-size per rack unit of rail on each side (an interconnect inside and the cable
// it meets outside are the same connector), counting generic connectors on both sides.
// Warns on a quarter that's over, on something sharing a quarter with a G-block, and on a
// G-block too big for the rail.
function steckPortIssues(show: Show, list: PatchPoint[]) {
  const rail = list[0].gear
  const ru = rail.steck!.ru
  const label = `${gearLabel(rail)} · ${list[0].port}`
  const ends = list.filter((p, i) => list.findIndex((x) => x.slot === p.slot) === i)
  const who = (p: PatchPoint) => p.cable.name || 'a cable'
  const tail = ends.find((p) => isTailMount(show, p))
  const type = tail && steckMount(show, tail.cable, pointEnd(tail)).tail
  const generic = genericIn(rail.steck!, list[0].port ?? '')
  let issue: string | null = null
  if (tail && (ends.length > 1 || generic.list.length)) issue = `${label}: ${who(tail)}'s tail takes the whole quarter`
  else if (generic.whole) issue = `${label}: its G-block takes the whole quarter`
  else if (type && tailChannels(type) > tailRoom(ru)) {
    issue = `${label}: a ${ru}RU rail takes G-blocks up to ${tailRoom(ru)}pr, and ${type.name} is bigger`
  } else if (!tail) {
    for (const face of ['inside', 'outside'] as const) {
      const used = sideUse(show, ends, face) + generic.size
      if (used > quarterRoom(ru)) {
        issue = `${label} has room for ${quarterRoom(ru)} connectors on its ${face} on a ${ru}RU rail, and ${used} are there`
        break
      }
    }
  }
  if (!issue) return
  for (const p of list) p.issue ??= issue
}

// What a point on a steck goes by: its cable, or the channel when it's one of several.
function steckName(show: Show, p: PatchPoint): string {
  const patch = /^patch[AB]-(\d+)$/.exec(p.field)
  const connectors = patch ? connectorsAt(show, p.cable, pointEnd(p)) : []
  if (connectors.length < 2) return p.cable.name.trim()
  const c = connectors[Number(patch![1])]
  return c?.channels === 1 ? (p.cable.tails[c.first]?.name.trim() ?? '') : ''
}

// Warns when the names on a quarter's inside and outside differ, for a show where they're
// the same. One with nothing to meet yet, or no name yet, isn't finished rather than wrong.
function steckNameIssues(show: Show, list: PatchPoint[]) {
  const side = (face: SteckFace) =>
    list
      .filter((p) => steckFaces(show, p).includes(face))
      .map((p) => ({ p, name: steckName(show, p) }))
      .filter((x, i, all) => x.name && all.findIndex((o) => o.p.cable.id === x.p.cable.id && o.name === x.name) === i)
  // Those left over once each is paired with one by its name on the other side.
  const outside = side('outside')
  const inside = side('inside').filter((x) => {
    const at = outside.findIndex((o) => sameText(o.name, x.name))
    if (at >= 0) outside.splice(at, 1)
    return at < 0
  })
  if (!inside.length || !outside.length) return
  const names = (of: { name: string }[]) => andList(of.map((x) => x.name))
  const issue = `${gearLabel(list[0].gear)} · ${list[0].port}: ${names(inside)} inside, but ${names(outside)} outside`
  for (const { p } of [...inside, ...outside]) p.issue ??= issue
}

// Filling a patch column down from one cell: the next ports on the same unit when it has
// a port list ("SB-SL · In 1" → In 2, In 3…), otherwise the next number or letter.
export function patchSeries(show: Show, cable: Cable, text: string, count: number): string[] {
  const hit = patchMatcher(show)(text, cable)
  if (hit?.rest) {
    const ports = gearPorts(show, hit.gear)
    const found = ports.length ? findPort(ports, hit.rest) : null
    if (found?.port) {
      const next = portsAfter(ports, found).slice(0, count - 1)
      const lead = text.slice(0, text.length - text.trimStart().length)
      return [text, ...next.map((p) => `${lead}${hit.prefix}${p}`)]
    }
  }
  return textSeries(text, count)
}

// After a unit (or a steck) is renamed, rewrites the ends, steck slots and patch points
// that linked to its old name ("Amp 1-A" becomes "Amp 1A-A") so they stay linked.
export function renameGearLinks(show: Show, gearId: string, oldName: string): Show {
  const was = { ...show, gear: show.gear.map((g) => (g.id === gearId ? { ...g, name: oldName } : g)) }
  return moveLinks(show, was, oldName, show.gear.find((g) => g.id === gearId)?.name, (g) => g.id === gearId)
}

// The same for the panels on a cable, after the cable's renamed.
export function renamePanelLinks(show: Show, cableId: string, oldName: string): Show {
  const was = { ...show, cables: show.cables.map((c) => (c.id === cableId ? { ...c, name: oldName } : c)) }
  return moveLinks(show, was, oldName, show.cables.find((c) => c.id === cableId)?.name, (g) => g.panel?.cableId === cableId)
}

// Renames a cable (and the ones it shares a name with), and what's plugged into its panels.
export function renameCableEverywhere(show: Show, cableId: string, name: string): Show {
  const ids = show.info.sameNames ? pathIds(show, cableId) : new Set([cableId])
  const was = show.cables.filter((c) => ids.has(c.id))
  return was.reduce((s, c) => renamePanelLinks(s, c.id, c.name), renameCable(show, cableId, name))
}

// Rewrites what linked to something by its old name, going by the show as it was.
function moveLinks(show: Show, was: Show, oldName: string, newName: string | undefined, renamed: (g: Gear) => boolean): Show {
  const name = newName?.trim() ?? ''
  const old = oldName.trim()
  if (!name || !old || name === old) return show
  const match = patchMatcher(was)
  let changed = false
  const cables = show.cables.map((c) => {
    const swap = (text: string) => {
      const hit = match(text, c)
      if (!hit || !renamed(hit.gear)) return text
      const lead = text.length - text.trimStart().length
      return text.slice(0, lead) + name + text.slice(lead + old.length)
    }
    const from = swap(c.from)
    const to = swap(c.to)
    const steckAAt = swap(c.steckAAt)
    const steckBAt = swap(c.steckBAt)
    const tails = c.tails.map((t) => {
      const patchA = swap(t.patchA)
      const patchB = swap(t.patchB)
      return patchA === t.patchA && patchB === t.patchB ? t : { ...t, patchA, patchB }
    })
    const same = from === c.from && to === c.to && steckAAt === c.steckAAt && steckBAt === c.steckBAt
    if (same && tails.every((t, i) => t === c.tails[i])) return c
    changed = true
    return { ...c, from, to, steckAAt, steckBAt, tails }
  })
  return changed ? { ...show, cables } : show
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Copies of a unit, numbered on from the highest one already in the show: copying
// Amp 1 when Amp 2 exists makes Amp 3, Amp 4…. A name without a number gets " 2", " 3"….
// The name to suggest for the next unit of a model: one past the highest numbered unit of
// it already in the show ("Amp 5" after Amp 1–4), or nothing if none are numbered.
export function nextUnitName(show: Show, model: Pick<GearModel, 'manufacturer' | 'model'>): string {
  const key = modelKey(model.manufacturer, model.model)
  let prefix = ''
  let width = 0
  let highest = 0
  for (const g of show.gear) {
    if (modelKey(g.manufacturer, g.model) !== key) continue
    const m = g.name.trim().match(/^(.*?)(\d+)$/)
    if (m && Number(m[2]) >= highest) {
      prefix = m[1]
      width = m[2].startsWith('0') ? m[2].length : 0
      highest = Number(m[2])
    }
  }
  return highest ? `${prefix}${String(highest + 1).padStart(width, '0')}` : ''
}

// Adds gear of a library model: named units numbered on from the name given ("Amp 5",
// "Amp 6"…), or with no name, one bulk line of that many. Optionally into a rack, each
// with a spot. Returns the show and the first new unit.
export function addUnitsOfModel(
  show: Show,
  model: GearModel,
  { name, count, rackId }: { name: string; count: number; rackId: string | null },
): { show: Show; gearId: string } {
  const named = name.trim()
  const first = newGear({
    name: named,
    manufacturer: model.manufacturer.trim(),
    model: model.model.trim(),
    categoryId: model.categoryId,
    qty: named ? 1 : Math.max(1, count),
    rackId,
    listId: defaultListId(show),
  })
  let next: Show = { ...show, gear: [...show.gear, first] }
  if (rackId) next = placeGear(next, first.id)
  if (named && count > 1) next = copyGear(next, first.id, count - 1)
  return { show: next, gearId: first.id }
}

export function copyGear(show: Show, gearId: string, count: number): Show {
  const index = show.gear.findIndex((g) => g.id === gearId)
  const unit = show.gear[index]
  const name = unit?.name.trim() ?? ''
  if (!unit || !name || count < 1) return show
  const match = name.match(/^(.*?)(\d+)$/)
  const prefix = match ? match[1] : `${name} `
  const width = match && match[2].startsWith('0') ? match[2].length : 0
  const series = new RegExp(`^${escapeRegExp(prefix.toLowerCase())}(\\d+)$`)
  let highest = match ? 0 : 1
  let last = index
  // Copies go after the last of the series, and after the cards in it.
  const inSeries = new Set([unit.id])
  show.gear.forEach((g, i) => {
    const m = g.name.trim().toLowerCase().match(series)
    if (m) {
      highest = Math.max(highest, Number(m[1]))
      last = Math.max(last, i)
      inSeries.add(g.id)
    }
  })
  show.gear.forEach((g, i) => {
    if (g.host && inSeries.has(g.host.gearId)) last = Math.max(last, i)
  })
  const cards = cardsIn(show, unit.id)
  const copies = Array.from({ length: count }, (_, i) => {
    const copy = {
      ...unit,
      id: newId(),
      name: `${prefix}${String(highest + i + 1).padStart(width, '0')}`,
      // Copies in a rack each get their own spot.
      rackU: null,
    }
    // Loaded the same: each copy gets its own cards in the same slots (new cards, so no
    // name or notes carried over).
    return [copy, ...cards.map((c) => ({ ...c, id: newId(), name: '', notes: '', host: { gearId: copy.id, slot: c.host!.slot } }))]
  }).flat()
  const gear = [...show.gear]
  gear.splice(last + 1, 0, ...copies)
  return placeUnplaced({ ...show, gear }, unit.rackId ?? undefined)
}


// Gear in category order, with uncategorized gear last.
// The show's gear by category. Stecks aren't gear here; the gear list counts them by size.
export function gearSections(
  show: Show,
  gear: Gear[] = show.gear.filter((g) => !g.steck),
): { category: GearCategory | null; gear: Gear[] }[] {
  const sections = show.gearCategories.map((category) => ({
    category: category as GearCategory | null,
    gear: gear.filter((g) => g.categoryId === category.id),
  }))
  sections.push({ category: null, gear: gear.filter((g) => !categoryById(show, g.categoryId)) })
  return sections.filter((s) => s.gear.length > 0)
}

// "Amp 1, Amp 2, Amp 3, Amp 5" → "Amp 1–3, Amp 5".
export function nameRuns(names: string[]): string {
  const sorted = [...names].sort(compareText)
  const out: string[] = []
  let run: { prefix: string; first: string; end: number; endText: string } | null = null
  const flush = () => {
    if (run) out.push(run.first === `${run.prefix}${run.endText}` ? run.first : `${run.first}–${run.endText}`)
    run = null
  }
  for (const name of sorted) {
    const m = name.match(/^(.*?)(\d+)$/)
    if (run && m && m[1] === run.prefix && Number(m[2]) === run.end + 1) {
      run.end++
      run.endText = m[2]
      continue
    }
    flush()
    if (m) run = { prefix: m[1], first: name, end: Number(m[2]), endText: m[2] }
    else out.push(name)
  }
  flush()
  return out.join(', ')
}

export interface GearLine {
  key: string
  manufacturer: string
  model: string
  qty: number
  units: string
  notes: string
}

export interface GearListSection {
  category: GearCategory | null
  lines: GearLine[]
  qty: number
}

// The gear list: each category's gear totaled by manufacturer and model, in the order
// it was entered. Gear with no make or model is totaled by name.
// The racks themselves, counted by size: "2 × 12U rack". Which rack is which doesn't
// matter for the gear list.
function rackLines(show: Show): GearLine[] {
  const bySize = new Map<string, GearLine>()
  for (const rack of show.racks) {
    const key = `rack:${rack.size ?? ''}`
    const line = bySize.get(key) ?? {
      key,
      manufacturer: '',
      model: rack.size ? `${rack.size}U rack` : 'Rack, size not set',
      qty: 0,
      units: '',
      notes: '',
    }
    line.qty++
    bySize.set(key, line)
  }
  // Steck rails are built for the show, counted by size with their names ("SR 1–3").
  const names = new Map<string, string[]>()
  for (const g of show.gear) {
    if (!g.steck) continue
    const key = `steck:${g.steck.ru}`
    const line = bySize.get(key) ?? { key, manufacturer: '', model: steckSummary(g.steck), qty: 0, units: '', notes: '' }
    line.qty++
    bySize.set(key, line)
    if (g.name.trim()) names.set(key, [...(names.get(key) ?? []), g.name.trim()])
  }
  for (const [key, list] of names) bySize.get(key)!.units = nameRuns(list)
  return [...bySize.values()].sort((a, b) => compareText(a.model, b.model))
}

// Which gear a printed gear list covers: all of it, one list's, or all of it split by list.
export type GearListChoice = 'all' | 'by-list' | string

// The gear list for all gear (listId undefined), one list's gear, or gear on no list
// (null). The racks and steck rails go with the show's first list.
export function gearList(show: Show, listId?: string | null): GearListSection[] {
  const units = show.gear.filter((g) => !g.steck && (listId === undefined || g.listId === listId))
  const sections = gearSectionLines(show, units)
  const racks = listId === undefined || listId === defaultListId(show) ? rackLines(show) : []
  if (!racks.length) return sections
  // Racks go under the Racks category (wherever it sits in the order), or last.
  const racksCategory = show.gearCategories.find((c) => sameText(c.name, 'Racks'))
  const qty = racks.reduce((n, l) => n + l.qty, 0)
  const existing = racksCategory && sections.find((s) => s.category?.id === racksCategory.id)
  if (existing) {
    existing.lines = [...racks, ...existing.lines]
    existing.qty += qty
    return sections
  }
  const section = { category: racksCategory ?? { id: 'racks', name: 'Racks' }, lines: racks, qty }
  const at = racksCategory ? show.gearCategories.indexOf(racksCategory) : -1
  const index = at < 0 ? sections.length : sections.findIndex((s) => !s.category || show.gearCategories.indexOf(s.category) > at)
  sections.splice(index < 0 ? sections.length : index, 0, section)
  return sections
}

function gearSectionLines(show: Show, units: Gear[]): GearListSection[] {
  return gearSections(show, units).map(({ category, gear }) => {
    const lines = new Map<string, { line: GearLine; names: string[]; notes: Set<string>; hosts: Map<string, number> }>()
    for (const g of gear) {
      const manufacturer = g.manufacturer.trim()
      const model = g.model.trim()
      const key = manufacturer || model ? `${manufacturer}|${model}`.toLowerCase() : `name:${g.name.trim().toLowerCase()}`
      let entry = lines.get(key)
      if (!entry) {
        entry = {
          line: { key, manufacturer, model: model || (manufacturer ? '' : g.name.trim()), qty: 0, units: '', notes: '' },
          names: [],
          notes: new Set(),
          hosts: new Map(),
        }
        lines.set(key, entry)
      }
      entry.line.qty += g.qty
      // A card goes by the unit it's in ("SD-Rack A ×5"), or as a spare.
      if (isCardModel(gearModelOf(show, g))) {
        const host = g.host ? show.gear.find((h) => h.id === g.host!.gearId) : undefined
        const where = host ? gearLabel(host) : g.name.trim() ? `${g.name.trim()} (spare)` : 'spare'
        entry.hosts.set(where, (entry.hosts.get(where) ?? 0) + g.qty)
      } else if (g.name.trim() && (manufacturer || model)) entry.names.push(g.name.trim())
      if (g.notes.trim()) entry.notes.add(g.notes.trim())
    }
    const done = [...lines.values()].map(({ line, names, notes, hosts }) => ({
      ...line,
      units: [nameRuns(names), ...[...hosts].map(([where, n]) => (n > 1 ? `${where} ×${n}` : where))].filter(Boolean).join(', '),
      notes: [...notes].join('; '),
    }))
    return { category, lines: done, qty: done.reduce((n, l) => n + l.qty, 0) }
  })
}

// Each list's gear list in the show's order, then gear on no list; empty ones left out.
export function gearListsByList(show: Show): { list: GearList | null; sections: GearListSection[]; qty: number }[] {
  return [...show.info.gearLists, null]
    .map((list) => {
      const sections = gearList(show, list ? list.id : null)
      return { list, sections, qty: sections.reduce((n, s) => n + s.qty, 0) }
    })
    .filter((x) => x.qty > 0)
}

export function gearListToCsv(show: Show, choice: GearListChoice = 'all'): string {
  const rows = (sections: GearListSection[]) =>
    sections.flatMap(({ category, lines }) =>
      lines.map((l) => [category?.name ?? 'Uncategorized', String(l.qty), l.manufacturer, l.model, l.units, l.notes]),
    )
  const header = ['Category', 'Qty', 'Manufacturer', 'Model', 'Units', 'Notes']
  if (choice === 'by-list') {
    return toCsv([
      ['List', ...header],
      ...gearListsByList(show).flatMap(({ list, sections }) => rows(sections).map((r) => [list?.name ?? 'No list', ...r])),
    ])
  }
  return toCsv([header, ...rows(gearList(show, choice === 'all' ? undefined : choice))])
}

// Several units changed at once from the Gear tab. Only what's set changes.
export interface GearBatch {
  listId?: string | null
  categoryId?: string | null
  manufacturer?: string
  model?: string
  rackId?: string | null
  qty?: number
  // A line added to each unit's notes.
  addNote?: string
}

// A new manufacturer or model works as it does on one unit (the library fills in what it
// knows, and ports carry over to a model it doesn't know yet); a new rack places each unit
// in it, to be moved in the drawing. Cards stay in their units.
export function batchEditGear(show: Show, ids: string[], change: GearBatch): Show {
  const pick = new Set(ids)
  const simple: Partial<Gear> = {}
  if (change.listId !== undefined) simple.listId = change.listId
  if (change.categoryId !== undefined) simple.categoryId = change.categoryId
  if (change.qty !== undefined) simple.qty = Math.max(1, Math.floor(change.qty) || 1)
  const note = change.addNote?.trim() ?? ''
  let next: Show =
    Object.keys(simple).length || note
      ? {
          ...show,
          gear: show.gear.map((g) => {
            if (!pick.has(g.id)) return g
            const unit = { ...g, ...simple }
            if (note) unit.notes = unit.notes.trim() ? `${unit.notes.trimEnd()}\n${note}` : note
            return unit
          }),
        }
      : show
  if (change.manufacturer !== undefined || change.model !== undefined) {
    for (const id of ids) {
      const unit = next.gear.find((g) => g.id === id)
      if (!unit) continue
      const before = { manufacturer: unit.manufacturer, model: unit.model }
      const after = { manufacturer: change.manufacturer?.trim() ?? unit.manufacturer, model: change.model?.trim() ?? unit.model }
      if (after.manufacturer === before.manufacturer && after.model === before.model) continue
      next = { ...next, gear: next.gear.map((g) => (g.id === id ? { ...g, ...after } : g)) }
      next = applyLibrary(carryModelPorts(next, id, before), id)
    }
  }
  if (change.rackId !== undefined) {
    const rackId = change.rackId
    for (const id of ids) {
      const unit = next.gear.find((g) => g.id === id)
      if (!unit || unit.host || unit.steck || unit.rackId === rackId) continue
      next = { ...next, gear: next.gear.map((g) => (g.id === id ? { ...g, rackId, rackU: null, rackSlot: null } : g)) }
      if (rackId) next = placeGear(next, id)
    }
  }
  return next
}

// "Front", "Rear", "Front Left", "Rear R"… for the Side column.
function sideText(g: Gear): string {
  const side = g.rackSide === 'rear' ? 'Rear' : 'Front'
  return g.rackSlot ? `${side} ${g.rackSlot === 'left' ? 'Left' : 'Right'}` : side
}

function parseSide(text: string): Pick<Gear, 'rackSide' | 'rackSlot'> {
  const words = text.toLowerCase().split(/[\s,/-]+/)
  const has = (...w: string[]) => w.some((x) => words.includes(x))
  return {
    rackSide: has('rear', 'back') ? 'rear' : 'front',
    rackSlot: has('left', 'l') ? 'left' : has('right', 'r') ? 'right' : null,
  }
}

export const GEAR_HEADERS = ['Category', 'List', 'Name', 'Qty', 'Manufacturer', 'Model', 'Rack', 'Rack U', 'Side', 'Notes', 'Ports', 'RU']

// One row per entry, in the same columns import reads, so a list can go out to a
// spreadsheet and come back.
export function gearToCsv(show: Show): string {
  return toCsv([
    GEAR_HEADERS,
    ...gearSections(show).flatMap(({ category, gear }) =>
      gear.map((g) => [
        category?.name ?? '',
        gearListById(show, g.listId)?.name ?? '',
        g.name,
        String(g.qty),
        g.manufacturer,
        g.model,
        rackById(show, g.rackId)?.name ?? '',
        g.rackId && g.rackU != null ? String(g.rackU) : '',
        g.rackId ? sideText(g) : '',
        g.notes,
        gearModelOf(show, g)?.ports ?? '',
        String(gearRu(show, g) ?? ''),
      ]),
    ),
  ])
}

type GearField = 'category' | 'list' | 'name' | 'qty' | 'manufacturer' | 'model' | 'rack' | 'rackU' | 'side' | 'notes' | 'ports' | 'ru'

// Header names other gear lists use for the same columns.
const HEADER_ALIASES: Record<GearField, string[]> = {
  category: ['category', 'categories', 'department', 'dept', 'section', 'group'],
  list: ['list', 'gear list', 'order'],
  name: ['name', 'unit', 'unit name', 'label', 'id'],
  qty: ['qty', 'quantity', 'count', 'amount', '#'],
  manufacturer: ['manufacturer', 'make', 'brand', 'mfr', 'mfg', 'maker'],
  model: ['model', 'item', 'description', 'product', 'equipment', 'gear'],
  rack: ['rack', 'rack name'],
  rackU: ['rack u', 'u position', 'position', 'bottom u'],
  side: ['side', 'mount', 'rails'],
  notes: ['notes', 'note', 'comments', 'comment', 'remarks'],
  ports: ['ports', 'port list', 'i/o', 'io', 'connections'],
  ru: RU_HEADERS,
}

// A row from a gear CSV. A field is undefined when the file has no column for it, so
// importing a list without a Rack column doesn't clear racks.
export type GearRow = { [K in GearField]?: string }

export function gearRowsFromCsv(text: string): { rows: GearRow[]; warnings: string[] } {
  const all = parseCsv(text)
  if (all.length === 0) return { rows: [], warnings: ['The file is empty.'] }
  const header = all[0].map((h) => h.trim().toLowerCase())
  const columns = Object.fromEntries(
    (Object.keys(HEADER_ALIASES) as GearField[]).map((f) => [f, header.findIndex((h) => HEADER_ALIASES[f].includes(h))]),
  ) as Record<GearField, number>
  if (columns.name < 0 && columns.model < 0) {
    return { rows: [], warnings: ['No "Name" or "Model" column found.'] }
  }
  const warnings: string[] = []
  const rows: GearRow[] = []
  all.slice(1).forEach((r, i) => {
    const row: GearRow = {}
    for (const f of Object.keys(columns) as GearField[]) {
      if (columns[f] >= 0) row[f] = (r[columns[f]] ?? '').trim()
    }
    if (!row.name && !row.model && !row.manufacturer) {
      warnings.push(`Row ${i + 2}: no name or model, skipped.`)
      return
    }
    rows.push(row)
  })
  return { rows, warnings }
}

export interface GearImport {
  show: Show
  updated: number
  added: number
  newCategories: string[]
  newRacks: string[]
  newLists: string[]
  warnings: string[]
}

// Merges a gear list into the show. A named row updates the unit with that name (so
// cables stay linked); an unnamed row updates the bulk line with the same make, model
// and category. Anything else is added. New categories and racks are created.
export function importGear(show: Show, rows: GearRow[]): GearImport {
  let next: Show = {
    ...show,
    info: { ...show.info, gearLists: [...show.info.gearLists] },
    gearCategories: [...show.gearCategories],
    gear: [...show.gear],
  }
  const newCategories: string[] = []
  const newLists: string[] = []
  const racksBefore = show.racks.length
  const warnings: string[] = []
  const seenNames = new Set<string>()
  let updated = 0
  let added = 0

  const categoryFor = (name: string) => idByName(next.gearCategories, name, newCategories)
  const listFor = (name: string) => idByName(next.info.gearLists, name, newLists)
  const rackFor = (name: string): string | null => {
    const result = ensureRack(next, name)
    next = result.show
    return result.rackId
  }

  rows.forEach((row, i) => {
    const name = row.name ?? ''
    if (name) {
      if (seenNames.has(name.toLowerCase())) {
        warnings.push(`"${name}" is in the file more than once; only the first was used.`)
        return
      }
      seenNames.add(name.toLowerCase())
    }
    const changes: Partial<Gear> = {}
    if (row.category !== undefined) changes.categoryId = categoryFor(row.category)
    if (row.list !== undefined) changes.listId = listFor(row.list)
    if (row.manufacturer !== undefined) changes.manufacturer = row.manufacturer
    if (row.model !== undefined) changes.model = row.model
    if (row.rack !== undefined) changes.rackId = rackFor(row.rack)
    if (row.rackU !== undefined) {
      const u = Math.floor(Number(row.rackU))
      changes.rackU = u >= 1 ? u : null
    }
    if (row.side) Object.assign(changes, parseSide(row.side))
    if (row.notes !== undefined) changes.notes = row.notes
    if (row.qty !== undefined) {
      const qty = Math.floor(Number(row.qty))
      if (row.qty && !(qty >= 1)) warnings.push(`Row ${i + 2}: "${row.qty}" isn't a quantity, used 1.`)
      changes.qty = qty >= 1 ? qty : 1
    }
    const existing = name
      ? next.gear.findIndex((g) => sameText(g.name, name))
      : next.gear.findIndex(
          (g) =>
            !g.name.trim() &&
            sameText(g.manufacturer, row.manufacturer ?? '') &&
            sameText(g.model, row.model ?? '') &&
            (row.category === undefined || g.categoryId === changes.categoryId),
        )
    // A model the library knows fills in a missing manufacturer and category.
    let unit: Gear
    if (existing >= 0) {
      unit = fromLibrary(next, { ...next.gear[existing], ...changes })
      next.gear[existing] = unit
      updated++
    } else {
      unit = fromLibrary(next, newGear({ name, listId: defaultListId(next), ...changes }))
      next.gear.push(unit)
      added++
    }
    // Blank Ports and RU cells leave the model's alone; lists often repeat a model.
    const ru = row.ru ? parseRu(row.ru) : null
    if (row.ru && ru == null) warnings.push(`Row ${i + 2}: "${row.ru}" isn't a rack size, skipped.`)
    if (row.ports || ru != null) {
      if (modelKey(unit.manufacturer, unit.model)) {
        next = setModelField(next, unit, { ...(row.ports ? { ports: row.ports } : {}), ...(ru != null ? { ru } : {}) })
      } else {
        warnings.push(`Row ${i + 2}: ports and rack size need a model to belong to, skipped.`)
      }
    }
  })

  return {
    // Racked gear without a spot from the file gets one.
    show: placeUnplaced(next),
    updated,
    added,
    newCategories,
    newRacks: next.racks.slice(racksBefore).map((r) => r.name),
    newLists,
    warnings,
  }
}
