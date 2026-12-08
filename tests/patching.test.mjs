import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { copy, gear, history, match, network, ports, show } from './app.mjs'

const unit = (name, extra) => gear.newGear({ id: name, name, ...extra })

describe('which unit some text names', () => {
  const find = match.gearMatcher(['Amp', 'Amp 1', 'Amp 10', 'amp 1 ', 'Switch 1'].map((n) => unit(n)))
  for (const [text, name, rest] of [
    ['Amp 1-A', 'Amp 1', 'A'],
    ['amp 10', 'Amp 10', ''],
    [' Amp 1 · 3', 'Amp 1', '3'],
    ['Amp 1 port 2', 'Amp 1', '2'],
    ['Amp 100', 'Amp', '100'],
    ['Amp', 'Amp', ''],
    ['Switch 1 · In 24', 'Switch 1', 'In 24'],
  ])
    test(`"${text}" is ${name}`, () => {
      const hit = find(text)
      assert.deepEqual([hit?.gear.name, hit?.rest], [name, rest])
    })
  for (const text of ['Ampere', '', '  ', 'FOH', 'Switch 12']) test(`"${text}" is nothing`, () => assert.equal(find(text), undefined))
})

describe('port lists', () => {
  const list = ports.expandPorts('In A-D, Out 1-4, Net Pri, "Thru 1-8"')
  test('expand', () => assert.deepEqual(list, ['In A', 'In B', 'In C', 'In D', 'Out 1', 'Out 2', 'Out 3', 'Out 4', 'Net Pri', 'Thru 1-8']))
  test('match by name, or last word when only one fits', () => {
    assert.equal(ports.findPort(list, 'in  a').port, 'In A')
    assert.equal(ports.findPort(list, 'A').port, 'In A')
    assert.deepEqual(ports.findPort(ports.expandPorts('In 1-2, Out 1-2'), '1'), { port: null, candidates: ['In 1', 'Out 1'] })
  })
  test('a typo in a range stays one port', () => assert.deepEqual(ports.expandPorts('1-99999'), ['1-99999']))
})

describe('the patch report', () => {
  const base = show.newShow()
  base.gearModels = [{ ...base.gearModels[0], id: 'm', manufacturer: 'X', model: 'Y', ports: 'In 1-4', slots: '', card: '' }]
  base.gear = [unit('Amp 1', { manufacturer: 'X', model: 'Y' })]
  const xlr = base.cableTypes.find((t) => t.name === 'XLR3').id
  const cable = (name, to) => show.newCable(base, { id: name, name, typeId: xlr, to })
  base.cables = [cable('a', 'Amp 1 · In 1'), cable('b', 'amp 1 in 2')]

  test('finds ports, and which are free', () => {
    const r = gear.patchReport(base)
    assert.deepEqual([...r.byField.values()].map((p) => [p.cable.name, p.port, p.issue]), [['a', 'In 1', null], ['b', 'In 2', null]])
    assert.deepEqual(r.freePorts, ['Amp 1 · In 3', 'Amp 1 · In 4'])
    assert.equal(r.issues, 0)
  })
  test("warns about two cables on one port, and a port that isn't there", () => {
    const r = gear.patchReport({ ...base, cables: [cable('a', 'Amp 1 · In 1'), cable('b', 'Amp 1 · In 1'), cable('c', 'Amp 1 · In 9')] })
    assert.equal(r.issues, 3)
  })
  test('is kept until something it reads changes', () => {
    const r = gear.patchReport(base)
    assert.equal(gear.patchReport({ ...base, name: 'New name', racks: [] }), r)
    for (const list of ['cables', 'cableTypes', 'gear', 'gearModels']) assert.notEqual(gear.patchReport({ ...base, [list]: [...base[list]] }), r, list)
  })
  test('is the same worked out from a saved copy', () => {
    const text = (x) => [...gear.patchReport(x).byField.entries()].map(([k, p]) => `${k} ${p.gear.name} ${p.port} ${p.issue}`)
    assert.deepEqual(text(copy(base)), text(base))
  })
  test('renaming a unit keeps its cables on it', () => {
    const renamed = { ...base, gear: base.gear.map((g) => ({ ...g, name: 'Amp 1A' })) }
    assert.deepEqual(gear.renameGearLinks(renamed, 'Amp 1', 'Amp 1').cables.map((c) => c.to), ['Amp 1A · In 1', 'Amp 1A in 2'])
  })
})

test('VLAN lists read both ways', () => {
  assert.deepEqual(network.parseVlanList('1, 5-7'), [1, 5, 6, 7])
  assert.deepEqual(network.parseVlanList(network.vlanListText([1, 5, 6, 7])), [1, 5, 6, 7])
  assert.equal(network.parseVlanList('nope'), null)
})

describe('undo', () => {
  const field = {}
  const rename = (name, at, where = field) => ({ type: 'update', fn: (s) => ({ ...s, name }), at, field: where })
  const run = (...actions) => actions.reduce(history.historyReducer, history.initHistory({ ...show.newShow(), name: 'Start' }))
  const undo = { type: 'undo' }
  const redo = { type: 'redo' }
  test('typing in one field is one step', () => assert.equal(run(rename('a', 5000), rename('ab', 5100), undo).show.name, 'Start'))
  test('separate fields are separate steps', () => assert.equal(run(rename('a', 5000), rename('ab', 5100, {}), undo).show.name, 'a'))
  test('redo puts it back', () => assert.equal(run(rename('a', 5000), undo, redo).show.name, 'a'))
  test('a change that does nothing is not a step', () => assert.equal(run({ type: 'update', fn: (s) => s, at: 5000, field }, undo).show.name, 'Start'))
})
