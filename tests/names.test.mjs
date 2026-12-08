// One name on linked cables and both sides of a steck (Show Setup → Cables).
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { copy, gear, racking, show } from './app.mjs'

// An amp rack's interconnect and the bundled cable it meets at a steck, linked.
const seeded = show.newShow()
const T = (name) => seeded.cableTypes.find((t) => t.name === name).id
const rail = gear.newGear({ id: 'sr', name: 'SR 1', rackId: 'rack', rackU: 1, steck: { ru: 2, generic: [[], [], [], []] } })
const base = { ...seeded, racks: [{ id: 'rack', name: 'Amp Rack', location: '', size: 10, notes: '' }], gear: [rail] }
const cableOf = (id, name, more) => show.newCable(seeded, { id, name, typeId: T('NL4'), ...more })
const inside = (id, name, at = 'SR 1 · 3') => cableOf(id, name, { deployment: 'interconnect', rackId: 'rack', steckB: true, steckBAt: at })
const outside = (id, name, at = 'SR 1 · 3') => cableOf(id, name, { deployment: 'bundled', steckA: true, steckAAt: at })
const off = (...cables) => ({ ...base, cables })
const on = (...cables) => ({ ...off(...cables), info: { ...base.info, sameNames: true } })
const names = (s) => s.cables.map((c) => c.name)
const channels = (s, id) => s.cables.find((c) => c.id === id).tails.map((t) => t.name).filter(Boolean)
const link = (s, ...ids) => ids.slice(1).reduce((acc, id) => show.linkCable(acc, ids[0], id), s)

test('it starts off, and is saved with the show', () => {
  assert.equal(seeded.info.sameNames, false)
  assert.equal(show.normalizeShow(copy(on())).info.sameNames, true)
  const before = copy(off())
  delete before.info.sameNames
  assert.equal(show.normalizeShow(before).info.sameNames, false)
})

describe('renaming a linked cable', () => {
  const three = [inside('a', 'HL'), outside('b', 'HL'), outside('c', 'Other')]
  test('off: just the one', () => assert.deepEqual(names(show.renameCable(link(off(...three), 'a', 'b'), 'a', 'HR')), ['HR', 'HL', 'Other']))
  test('on: the rest of its path', () => {
    assert.deepEqual(names(show.renameCable(link(on(...three), 'a', 'b'), 'a', 'HR')), ['HR', 'HR', 'Other'])
    assert.deepEqual(names(show.renameCable(link(on(...three), 'a', 'b'), 'b', 'HR')), ['HR', 'HR', 'Other'])
    assert.deepEqual(names(show.renameCable(on(...three), 'a', 'HR')), ['HR', 'HL', 'Other'])
  })
  test('turning it on renames nothing', () => {
    const s = show.renameCable(link(off(...three), 'a', 'b'), 'a', 'HR')
    assert.deepEqual(names({ ...s, info: { ...s.info, sameNames: true } }), ['HR', 'HL', 'Other'])
  })
})

describe('channel names', () => {
  const mults = ['a', 'b'].map((id) => cableOf(id, 'Mult', { typeId: T('19pr Mult'), tailATypeId: T('19pr XLR-F Tail') }))
  const bare = cableOf('c', 'Mult', { typeId: T('19pr Mult') })
  const set = (s, values, id = 'a') => show.setChannels(s, id, 'name', values.map((_, i) => i), values)
  test('off: just the one', () => assert.deepEqual(channels(set(link(off(...mults), 'a', 'b'), ['Main L']), 'b'), []))
  test('on: the same ones along its path', () => {
    assert.deepEqual(channels(set(link(on(...mults), 'a', 'b'), ['Main L', 'Main R']), 'b'), ['Main L', 'Main R'])
    assert.deepEqual(channels(set(set(link(on(...mults), 'a', 'b'), ['Main L', 'Main R']), ['']), 'b'), ['Main R'])
  })
  test('not where it plugs in', () => {
    const s = show.setChannels(link(on(...mults), 'a', 'b'), 'a', 'patchA', [0], ['Amp 1 · In 1'])
    assert.equal(s.cables[1].tails[0]?.patchA ?? '', '')
  })
  test('not onto one with a different number of them', () => assert.deepEqual(channels(set(link(on(mults[0], bare), 'a', 'c'), ['Main L']), 'c'), []))
  test('a cable that joins takes them, and fills in any blank', () => {
    const s = set(set(on(...mults), ['Main L', '', 'Sub']), ['Not this', 'Main R'], 'b')
    const linked = link(s, 'a', 'b')
    for (const id of ['a', 'b']) assert.deepEqual(channels(linked, id), ['Main L', 'Main R', 'Sub'])
  })
  test('one that gets its tails later takes them then', () => {
    const s = racking.setTail(set(link(on(mults[0], bare), 'a', 'c'), ['Main L']), 'c', 'B', T('19pr XLR-M Tail'))
    assert.deepEqual(channels(show.matchChannels(s, 'c'), 'c'), ['Main L'])
  })
  test('with nothing to change, nothing does', () => {
    const s = set(link(on(...mults), 'a', 'b'), ['Main L'])
    assert.equal(show.matchNames(s, 'a'), s)
  })
})

describe("a steck's two sides", () => {
  const issues = (s) => {
    const report = gear.patchReport(s)
    return [report.rackIssues, [...new Set((report.byGear.get('sr') ?? []).map((p) => p.issue).filter(Boolean))].join()]
  }
  test('off: nothing to say', () => assert.deepEqual(issues(off(inside('a', 'HL'), outside('b', 'HR'))), [0, '']))
  test('on: different names warn', () => assert.deepEqual(issues(on(inside('a', 'HL'), outside('b', 'HR'))), [2, 'SR 1 · 3: HL inside, but HR outside']))
  test('turning it on or off shows right away', () => {
    const s = off(inside('a', 'HL'), outside('b', 'HR'))
    assert.deepEqual([s, { ...s, info: { ...s.info, sameNames: true } }, s].map((x) => issues(x)[0]), [0, 2, 0])
  })
  test('the same name is fine, however it was typed', () => assert.deepEqual(issues(on(inside('a', 'HL Main'), outside('b', ' hl main'))), [0, '']))
  test("only the ones that don't match, when several share a quarter", () =>
    assert.deepEqual(issues(on(inside('a', 'HL'), inside('c', 'HR'), outside('b', 'HC'), outside('d', 'hl'))), [2, 'SR 1 · 3: HR inside, but HC outside']))
  test("one with nothing to meet yet isn't wrong, nor is one with no name", () => {
    assert.equal(issues(on(inside('a', 'HL')))[0], 0)
    assert.equal(issues(on(inside('a', 'HL'), outside('b', '')))[0], 0)
    assert.equal(issues(on(inside('a', 'HL'), inside('c', 'HR'), outside('b', 'HL')))[0], 0)
    assert.equal(issues(on(inside('a', 'HL'), outside('b', 'HR', 'SR 1 · 2')))[0], 0)
  })
  test("a tail is both sides, and a pair patched to a quarter goes by its channel's name", () => {
    const mult = cableOf('m', 'Mult', { typeId: T('19pr Mult'), tailBTypeId: T('19pr XLR-F Tail') })
    assert.equal(issues(on({ ...mult, steckB: true, steckBAt: 'SR 1 · 1' }))[0], 0)
    const pair = { ...mult, tails: show.resizeTails([{ name: 'Main L', patchA: '', patchB: 'SR 1 · 2' }], 19) }
    assert.equal(issues(on(pair, outside('b', 'Main L', 'SR 1 · 2')))[0], 0)
    assert.deepEqual(issues(on(pair, outside('b', 'Sub', 'SR 1 · 2'))), [2, 'SR 1 · 2: Main L inside, but Sub outside'])
  })
})
