// Opening saved shows, and what the app works out from them. The second half compares with
// a recording (shows.test.mjs.snapshot), so a change that isn't meant to alter labels,
// lists or patching can be seen not to. When one is meant to, record it again:
//   npm run test:record
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checklists, copy, flow, gear, labels, patching, show, tails } from './app.mjs'

const read = (file) => JSON.parse(readFileSync(new URL(`fixtures/${file}`, import.meta.url), 'utf8'))
const saved = read('show-before-tails.json')
const s = show.normalizeShow(saved)

test('a new show opens the same as it was saved', () => {
  const fresh = show.newShow()
  assert.deepEqual(show.normalizeShow(copy(fresh)), fresh)
})

test('an old show, once opened and saved, opens the same again', () => {
  assert.deepEqual(show.normalizeShow(copy(s)), s)
})

test('nothing is lost from an old show', () => {
  assert.equal(s.cables.length, saved.cables.length)
  saved.cables.forEach((was, i) => {
    const now = s.cables[i]
    for (const field of ['id', 'name', 'typeId', 'tailATypeId', 'tailBTypeId', 'from', 'to', 'steckAAt', 'steckBAt', 'notes']) assert.deepEqual(now[field], was[field], `${was.name}: ${field}`)
    const named = (c) => c.tails.map((t) => `${t.name}|${t.patchA}|${t.patchB}`).filter((x) => x !== '||')
    assert.deepEqual(named(now), named(was), was.name)
  })
})

test('an old show offers the same tails on each cable type as it did', () => {
  for (const [type, names] of Object.entries(read('tails-offered-before.json'))) {
    const now = tails.tailsFor(s, s.cableTypes.find((t) => t.name === type).id).map((t) => t.name)
    assert.deepEqual(now.sort(), names.sort(), type)
  }
})

test("a file that isn't a show is refused", () => {
  assert.throws(() => show.normalizeShow({ hello: 1 }))
  assert.throws(() => show.normalizeShow(null))
})

// One line per cable for each thing made from it.
const report = gear.patchReport(s)
const perCable = (fn) => s.cables.map((c) => `${c.name}: ${fn(c)}`)
const groupText = (g) =>
  `[${g.header.lines.join(' / ')}] ` +
  g.labels.map((l) => (l.lines ? `${l.kind} ${l.lines.join('/')}` : [l.number, l.tailName, l.gender, l.patch, l.location].map((v) => v ?? '').join('|'))).join(', ')

test('labels', (t) => {
  t.assert.snapshot(perCable((c) => labels.cableGroups(s, c, labels.DEFAULT_LABEL_SETTINGS).map(groupText).join(' ')))
  t.assert.snapshot(perCable((c) => labels.tailGroups(s, c).map(groupText).join(' ')))
  t.assert.snapshot(s.cables.flatMap((c) => labels.steckGroups(s, c).map(groupText)))
})

test('cable list', (t) => {
  t.assert.snapshot(show.pullList(s).flatMap((x) => x.groups.map((g) => `${x.part} · ${g.type.name} ×${g.quantity}: ${g.lines.map((l) => `${l.length ?? '?'}${l.extension ? ' ext' : ''} ×${l.quantity}`).join(', ')}`)))
})

test('checklists', (t) => {
  for (const kind of ['cables', 'bundles', 'tails']) t.assert.snapshot(checklists.checklist(s, kind).flatMap((g) => g.items.map((i) => `${i.type} · ${i.detail}`)))
})

test('patching', (t) => {
  t.assert.snapshot([...report.byField].map(([field, p]) => `${field.split('|')[1]} ${p.cable.name} · ${p.place}: ${p.gear.name} ${p.port}${p.issue ? ' ⚠' : ''}`))
  t.assert.snapshot([report.issues, report.steckIssues, report.freeSteckSlots])
  t.assert.snapshot(patching.fanEnds(s, report).map((f) => `${f.cable.name} ${f.end}: ${f.cells.map((c) => `${c.label}=${c.text}`).join(', ')}`))
})

test('rack flow', (t) => {
  const racked = { ...s, gear: s.gear.map((g) => (g.name === 'Amp 1' ? { ...g, rackId: s.racks[0].id, rackU: 5 } : g)) }
  const drawing = flow.rackFlow(racked, racked.racks[0])
  t.assert.snapshot([drawing.texts.map((x) => x.text), drawing.boxes.map((b) => b.kind).join(' '), drawing.lines.length])
})
