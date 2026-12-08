import { connectorsFromText, fitsFromBefore, newTail, withConnectors, withRu } from './tails'
import { sameText } from './text'
import { PARTS, type CableType, type Part, type Show, type TailConnectors } from './types'
import { newId } from './ids'

export const CABLE_TYPE_HEADERS = ['Name', 'Part', 'End A', 'End B', 'Standard Lengths (ft)', 'Notes']

// Fits, and (for a tail with a mix of connectors) the three after it, are lists: "8;4".
export const TAIL_HEADERS = ['Name', 'Fits', 'Tails', 'Connector', 'Channels Each', 'Plugs In With', 'Panel RU', 'Notes']

export const GEAR_MODEL_HEADERS = ['Manufacturer', 'Model', 'Category', 'RU', 'Width', 'Slots', 'Card', 'Numbering', 'Switch', 'SFP', 'Ports', 'Notes']

export interface GearModelRow {
  manufacturer: string
  model: string
  category: string
  ru: string
  width: string
  slots: string
  card: string
  numbering: string
  // A network switch: "1 row" or "2 rows" (blank: not a switch), and its SFP ports.
  switch: string
  sfp: string
  ports: string
  notes: string
}

// "Half", "1/2", "half rack" → half width; anything else is full width.
export function parseHalfWidth(text: string): boolean {
  return /half|1\/2|½/i.test(text)
}

// "Count on", "continue", "running" → ports count on through the slots; anything else, per slot.
export function parseNumbering(text: string): 'slot' | 'continue' {
  return /count|contin|running|through/i.test(text) ? 'continue' : 'slot'
}

// "2", "2U", "2 RU" → 2. Blank, zero or anything else is no rack size.
export function parseRu(text: string): number | null {
  const n = Number(text.trim().match(/^(\d+(?:\.\d+)?)\s*(?:r?u)?$/i)?.[1])
  return n > 0 ? n : null
}

export const RU_HEADERS = ['ru', 'rack units', 'rack unit', 'rack space', 'rack size', 'height (ru)', 'size (ru)']

// Header names other lists use for the same columns.
const MODEL_ALIASES: Record<keyof GearModelRow, string[]> = {
  manufacturer: ['manufacturer', 'make', 'brand', 'mfr', 'mfg', 'maker'],
  model: ['model', 'item', 'product'],
  category: ['category', 'categories', 'department', 'dept', 'section', 'group'],
  ru: RU_HEADERS,
  width: ['width', 'rack width', 'half width', 'half-width'],
  slots: ['slots', 'card slots', 'slot'],
  card: ['card', 'card type', 'card for', 'fits slot', 'slot type'],
  numbering: ['numbering', 'card numbering', 'port numbering'],
  switch: ['switch', 'network switch', 'switch rows'],
  sfp: ['sfp', 'sfp ports'],
  ports: ['ports', 'port list', 'i/o', 'io', 'connections'],
  notes: ['notes', 'note', 'comments', 'comment', 'remarks'],
}

// A model library: one row per manufacturer and model. Later duplicates are skipped.
export function gearModelsFromCsv(text: string): { rows: GearModelRow[]; warnings: string[] } {
  const all = parseCsv(text)
  if (all.length === 0) return { rows: [], warnings: ['The file is empty.'] }
  const header = all[0].map((h) => h.trim().toLowerCase())
  const fields = Object.keys(MODEL_ALIASES) as (keyof GearModelRow)[]
  const col = Object.fromEntries(fields.map((f) => [f, header.findIndex((h) => MODEL_ALIASES[f].includes(h))]))
  if (col.model < 0) return { rows: [], warnings: ['No "Model" column found.'] }
  const warnings: string[] = []
  const seen = new Set<string>()
  const rows: GearModelRow[] = []
  all.slice(1).forEach((r, i) => {
    const row = Object.fromEntries(fields.map((f) => [f, col[f] >= 0 ? (r[col[f]] ?? '').trim() : ''])) as unknown as GearModelRow
    if (!row.model) {
      warnings.push(`Row ${i + 2}: no model, skipped.`)
      return
    }
    const key = `${row.manufacturer}|${row.model}`.toLowerCase()
    if (seen.has(key)) {
      warnings.push(`Row ${i + 2}: ${row.manufacturer} ${row.model} is in the file twice; only the first was used.`)
      return
    }
    seen.add(key)
    rows.push(row)
  })
  return { rows, warnings }
}

// RFC 4180-style parser: quoted fields, doubled quotes, CRLF or LF.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const src = text.replace(/^﻿/, '')

  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += c
      }
    } else if (c === '"') {
      quoted = true
    } else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += c
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''))
}

function escapeField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(escapeField).join(',')).join('\n') + '\n'
}

function parsePart(value: string): Part {
  const match = PARTS.find((p) => sameText(p, value))
  return match ?? 'Cable'
}

export function parseLengths(value: string): number[] {
  return value
    .split(/[;,/]/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0)
}

// Columns are matched by header name so reordering them in a spreadsheet is fine. Lists from
// before tails had their own (a Channels column, and rows with Part Tail) read too.
export function cableTypesFromCsv(text: string): { types: CableType[]; warnings: string[] } {
  const rows = parseCsv(text)
  const warnings: string[] = []
  if (rows.length === 0) return { types: [], warnings: ['The file is empty.'] }

  const header = rows[0].map((h) => h.trim().toLowerCase())
  const col = (name: string) => header.indexOf(name.toLowerCase())
  const idx = {
    name: col('Name'),
    part: col('Part'),
    channels: col('Channels'),
    endA: col('End A'),
    endB: col('End B'),
    lengths: col('Standard Lengths (ft)'),
    notes: col('Notes'),
  }
  if (idx.name < 0) return { types: [], warnings: ['No "Name" column found.'] }

  const seen = new Set<string>()
  const types: CableType[] = []
  rows.slice(1).forEach((r, i) => {
    const get = (j: number) => (j >= 0 ? (r[j] ?? '').trim() : '')
    const name = get(idx.name)
    if (!name) {
      warnings.push(`Row ${i + 2}: no name, skipped.`)
      return
    }
    if (seen.has(name.toLowerCase())) {
      warnings.push(`Row ${i + 2}: duplicate name "${name}", skipped.`)
      return
    }
    seen.add(name.toLowerCase())
    const channels = Math.max(1, Math.floor(Number(get(idx.channels)) || 1))
    const part = parsePart(get(idx.part))
    const endB = get(idx.endB)
    types.push({
      id: newId(),
      name,
      part,
      channels,
      endA: get(idx.endA),
      endB,
      lengths: parseLengths(get(idx.lengths)),
      notes: get(idx.notes),
      tail: part === 'Tail' ? { connectors: connectorsFromText(endB, channels), fits: [], ru: null } : null,
    })
  })
  return { types: types.map((t) => (t.tail ? { ...t, tail: { ...t.tail, fits: fitsFromBefore(t, types) } } : t)), warnings }
}

export function cableTypesToCsv(types: CableType[]): string {
  return toCsv([CABLE_TYPE_HEADERS, ...types.map((t) => [t.name, t.part, t.endA, t.endB, t.lengths.join(';'), t.notes])])
}

// A list of tails. `types` are the cable types their Fits column names.
export function tailsFromCsv(text: string, types: CableType[]): { tails: CableType[]; warnings: string[] } {
  const rows = parseCsv(text)
  const warnings: string[] = []
  if (rows.length === 0) return { tails: [], warnings: ['The file is empty.'] }
  const header = rows[0].map((h) => h.trim().toLowerCase())
  const idx = TAIL_HEADERS.map((h) => header.indexOf(h.toLowerCase()))
  if (idx[0] < 0) return { tails: [], warnings: ['No "Name" column found.'] }
  if (idx[2] < 0 && idx[3] < 0) return { tails: [], warnings: ['No "Tails" or "Connector" column found.'] }

  const list = (value: string) => value.split(';').map((v) => v.trim())
  const seen = new Set<string>()
  const tails: CableType[] = []
  rows.slice(1).forEach((r, i) => {
    const [name, fitNames, counts, connectors, each, plug, ru, notes] = idx.map((j) => (j >= 0 ? (r[j] ?? '').trim() : ''))
    if (!name) {
      warnings.push(`Row ${i + 2}: no name, skipped.`)
      return
    }
    if (seen.has(name.toLowerCase())) {
      warnings.push(`Row ${i + 2}: duplicate name "${name}", skipped.`)
      return
    }
    seen.add(name.toLowerCase())
    const fits = list(fitNames)
      .filter(Boolean)
      .flatMap((fit) => {
        const type = types.find((t) => t.part !== 'Tail' && sameText(t.name, fit))
        if (!type) warnings.push(`Row ${i + 2}: no cable type called "${fit}" for ${name} to fit.`)
        return type ? [type.id] : []
      })
    const [ns, cs, es] = [counts, connectors, each].map(list)
    const n = (value: string | undefined) => Math.min(200, Math.max(1, Math.floor(Number(value) || 1)))
    const groups: TailConnectors[] = Array.from({ length: Math.max(ns.length, cs.length) }, (_, k) => ({
      count: n(ns[k]),
      connector: cs[k] ?? '',
      channels: n(es[k]),
    }))
    const tail = newTail({ cableTypes: types }, fits)
    tails.push({ ...withRu(withConnectors(tail, groups), parseRu(ru)), name, endA: plug || tail.endA, notes })
  })
  return { tails, warnings }
}

export function tailsToCsv(show: Pick<Show, 'cableTypes'>): string {
  const nameOf = (id: string) => show.cableTypes.find((t) => t.id === id)?.name
  return toCsv([
    TAIL_HEADERS,
    ...show.cableTypes
      .filter((t) => t.part === 'Tail')
      .map((t) => {
        const groups = t.tail?.connectors ?? []
        return [
          t.name,
          (t.tail?.fits ?? []).map(nameOf).filter(Boolean).join(';'),
          groups.map((g) => g.count).join(';'),
          groups.map((g) => g.connector).join(';'),
          groups.map((g) => g.channels).join(';'),
          t.endA,
          t.tail?.ru ? String(t.tail.ru) : '',
          t.notes,
        ]
      }),
  ])
}

// Puts an imported list into the show's, by name: a match is updated in place (so cables keep
// pointing at it), a new name is added, and types that aren't in the list are left alone.
export function mergeCableTypes(current: CableType[], incoming: CableType[]): { types: CableType[]; updated: number; added: number } {
  const find = (name: string) => current.find((t) => sameText(t.name, name))
  // The ids incoming types end up with, for the tails that fit them.
  const ids = new Map(incoming.map((t) => [t.id, find(t.name)?.id ?? t.id]))
  const merged = incoming.map((t): CableType => {
    const old = find(t.name)
    const fits = t.tail?.fits.map((id) => ids.get(id) ?? id) ?? []
    return {
      ...t,
      id: old?.id ?? t.id,
      channels: t.tail || !old ? t.channels : old.channels,
      tail: t.tail && { ...t.tail, fits: fits.length ? fits : (old?.tail?.fits ?? []), ru: t.tail.ru ?? old?.tail?.ru ?? null },
    }
  })
  const byId = new Map(merged.map((t) => [t.id, t]))
  const updated = current.filter((t) => byId.has(t.id)).length
  const added = merged.filter((t) => !current.some((c) => c.id === t.id))
  return { types: [...current.map((t) => byId.get(t.id) ?? t), ...added], updated, added: added.length }
}
