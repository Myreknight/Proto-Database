// Panels: tails that mount in a rack.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { checklists, copy, csv, flow, gear, labels, panels, patching, racking, rackExport, show, tails } from './app.mjs'

// An amp rack with an amp at the top, a 19pr mult into it with a 2U panel on End B, and an
// interconnect in the same rack.
const seeded = show.newShow()
const T = (name) => seeded.cableTypes.find((t) => t.name === name)
const make = (name, fits, ru) => ({ ...tails.withRu(tails.withConnectors(tails.newTail(seeded, [T(fits).id]), [{ count: 4, connector: 'XLR3-F', channels: 1 }]), ru), name })
const twoU = make('19pr 2U', '19pr Mult', 2)
const other2U = make('19pr other 2U', '19pr Mult', 2)
const fourU = make('19pr 4U', '19pr Mult', 4)
const box = make('19pr Box', '19pr Mult', null)

let base = { ...seeded, cableTypes: [twoU, other2U, fourU, box, ...seeded.cableTypes] }
base = ['Amp Rack', 'FOH Rack'].reduce((s, name) => show.addRack(s, { id: name, name, size: 10 }).show, base)
base.gearModels = [{ ...base.gearModels[0], manufacturer: 'd', model: 'Amp', ru: 2, halfWidth: false, ports: 'In 1-4', slots: '' }]
base.gear = [gear.newGear({ id: 'amp', name: 'Amp 1', manufacturer: 'd', model: 'Amp' })]
base = racking.setGearRack(base, 'amp', 'Amp Rack')
const mult = show.newCable(base, { id: 'mult', name: 'HL Mult', typeId: T('19pr Mult').id, from: 'Stage', to: 'Amp Room' })
const inter = show.newCable(base, { id: 'inter', typeId: T('19pr Mult').id, deployment: 'interconnect', rackId: 'FOH Rack' })
base.cables = [mult, inter]

const cable = (s, id = 'mult') => s.cables.find((c) => c.id === id)
const at = (s, rack = 'Amp Rack') => racking.placedIn(s, rack).map((p) => `${p.gear.name || p.gear.model} U${racking.topOf(p)}–${p.bottom} ${p.side}`)
const id = panels.panelId('mult', 'B')

const on = racking.setTail(base, 'mult', 'B', twoU.id)
const racked = racking.setPanelRack(on, 'mult', 'B', 'Amp Rack')

describe('putting one on a cable', () => {
  test("it isn't in a rack until you say which", () => {
    assert.equal(panels.panelAt(on, cable(on), 'B').name, '19pr 2U')
    assert.deepEqual(at(on), ['Amp 1 U10–9 front'])
    assert.equal(panels.looseCount(on), 1)
  })
  test('in a rack, it takes the next free spot', () => {
    assert.deepEqual(at(racked), ['Amp 1 U10–9 front', 'HL Mult U8–7 front'])
    assert.equal(racking.frontRowsUsed(racked, 'Amp Rack'), 4)
    assert.equal(panels.looseCount(racked), 0)
  })
  test("an interconnect's goes in its own rack", () => {
    assert.deepEqual(at(racking.setTail(base, 'inter', 'A', twoU.id), 'FOH Rack'), ['19pr 2U U10–9 front'])
  })
  test("a fan or a box doesn't go in one", () => {
    const s = racking.setTail(base, 'inter', 'A', box.id)
    assert.deepEqual(at(s, 'FOH Rack'), [])
    assert.equal(panels.looseCount(s), 0)
  })
  test("it isn't gear", () => {
    assert.deepEqual(racked.gear, base.gear)
    assert.deepEqual(gear.rackGear(racked, 'Amp Rack').map((g) => g.name), ['Amp 1', 'HL Mult'])
  })
  test("it's counted with the tails on the cable list", () => {
    const section = show.pullList(racked).find((x) => x.part === 'Tail')
    assert.deepEqual(section.groups.map((g) => [g.type.name, g.quantity]), [['19pr 2U', 1]])
  })
})

describe('changing it', () => {
  test('one the same size stays in place', () => {
    const moved = racking.setRackPosition(racked, id, { rackU: 3, rackSide: 'rear' })
    assert.deepEqual(at(racking.setTail(moved, 'mult', 'B', other2U.id)), ['Amp 1 U10–9 front', 'HL Mult U4–3 rear'])
  })
  test('a bigger one finds a new spot in the same rack', () => assert.deepEqual(at(racking.setTail(racked, 'mult', 'B', fourU.id)), ['Amp 1 U10–9 front', 'HL Mult U8–5 front']))
  test('a box, or nothing, takes it out', () => {
    for (const tail of [box.id, null]) {
      const s = racking.setTail(racked, 'mult', 'B', tail)
      assert.deepEqual(at(s), ['Amp 1 U10–9 front'])
      assert.equal(cable(s).panelB, null)
    }
  })
  test('each end has its own', () => {
    const s = racking.setPanelRack(racking.setTail(racked, 'mult', 'A', fourU.id), 'mult', 'A', 'FOH Rack')
    assert.deepEqual([at(s), at(s, 'FOH Rack')], [['Amp 1 U10–9 front', 'HL Mult U8–7 front'], ['HL Mult U10–7 front']])
  })
  test('moving it in the rack, and out', () => {
    assert.deepEqual(at(racking.nudgeGear(racked, id, -1)), ['Amp 1 U10–9 front', 'HL Mult U7–6 front'])
    assert.deepEqual(at(racking.setGearRack(racked, id, 'FOH Rack'), 'FOH Rack'), ['HL Mult U10–9 front'])
    const out = racking.setGearRack(racked, id, null)
    assert.equal(cable(out).panelB, null)
    assert.equal(cable(out).tailBTypeId, twoU.id)
  })
  test('overlapping something is a warning', () => {
    const s = racking.setRackPosition(racked, id, { rackU: 9 })
    assert.equal(racking.rackProblems(s, s.racks[0]).get(id), 'Overlaps Amp 1')
  })
  test("a tail that stops being a panel leaves, and comes back if it's one again", () => {
    const as = (ru) => ({ ...racked, cableTypes: racked.cableTypes.map((t) => (t.id === twoU.id ? tails.withRu(t, ru) : t)) })
    assert.deepEqual(at(as(null)), ['Amp 1 U10–9 front'])
    assert.deepEqual(at(as(1)), ['Amp 1 U10–9 front', 'HL Mult U7–7 front'])
  })
  test('editing the rest of a tail keeps it a panel', () => {
    assert.equal(tails.withConnectors(twoU, []).tail.ru, 2)
    assert.equal(tails.fitTail(seeded, twoU, T('XLR3').id).tail.ru, 2)
    assert.equal(tails.unfitTail(twoU, T('19pr Mult').id).tail.ru, 2)
    assert.equal(tails.tailSummary(twoU), '4 × XLR3-F · 2U panel')
  })
})

describe('its rack and cable', () => {
  test('deleting the rack leaves it on the cable', () => {
    assert.match(show.rackDeleteMessage(racked, racked.racks[0]), /1 panel stays on its cable with no rack/)
    const s = show.deleteRack(racked, 'Amp Rack')
    assert.equal(cable(s).panelB, null)
    assert.equal(panels.looseCount(s), 1)
  })
  test('deleting the cable takes it out of the rack', () => assert.deepEqual(at({ ...racked, cables: [inter] }), ['Amp 1 U10–9 front']))
  test("a copy of the cable isn't in the rack", () => {
    const s = { ...racked, cables: [...racked.cables, show.duplicateCable(cable(racked))] }
    assert.equal(at(s).length, 2)
    assert.equal(panels.looseCount(s), 1)
  })
})

describe('saving', () => {
  test('it opens the same as it was saved', () => assert.deepEqual(show.normalizeShow(copy(racked)), racked))
  test("a rack that isn't there", () => {
    const junk = copy(racked)
    junk.cables[0].panelB.rackId = 'gone'
    junk.cables[0].panelA = 'no'
    const s = show.normalizeShow(junk)
    assert.deepEqual([cable(s).panelA, cable(s).panelB], [null, null])
  })
  test('one with no spot yet gets one', () => {
    const junk = copy(racked)
    junk.cables[0].panelB = { rackId: 'Amp Rack' }
    assert.deepEqual(at(show.normalizeShow(junk)), ['Amp 1 U10–9 front', 'HL Mult U8–7 front'])
  })
  test('the CSV keeps its size', () => {
    const { tails: list, warnings } = csv.tailsFromCsv(csv.tailsToCsv(base), base.cableTypes)
    assert.deepEqual(warnings, [])
    assert.deepEqual(['19pr 2U', '19pr 4U', '19pr Box'].map((n) => list.find((t) => t.name === n).tail.ru), [2, 4, null])
  })
  test("one without the column leaves it alone", () => {
    const { tails: list } = csv.tailsFromCsv('Name,Fits,Tails,Connector\n19pr 2U,19pr Mult,4,XLR3-F', base.cableTypes)
    assert.equal(csv.mergeCableTypes(base.cableTypes, list).types.find((t) => t.id === twoU.id).tail.ru, 2)
  })
})

describe('where it shows up', () => {
  const patched = { ...racked, cables: racked.cables.map((c) => (c.id === 'mult' ? show.setTailCells(racked, c, 'patchB', [0, 2], ['Amp 1 · In 1', 'Amp 1 · In 3']) : c)) }
  const named = { ...patched, cables: patched.cables.map((c) => (c.id === 'mult' ? show.setTailCells(patched, c, 'name', [2], ['Vox']) : c)) }

  test("the rack's parts list", () => assert.deepEqual(rackExport.rackParts(racked, racked.racks[0]).map((p) => [p.u, p.gear, p.model]), [['10–9', 'Amp 1', 'd Amp'], ['8–7', 'HL Mult', '19pr 2U']]))
  test('the flow: each connector in use, into what it feeds', () => {
    const texts = flow.rackFlow(named, named.racks[0]).texts.map((t) => t.text)
    for (const text of ['Amp 1 · d Amp', 'In 1', 'In 3', 'HL Mult · 19pr 2U', '#1', '#3 Vox']) assert.ok(texts.includes(text), `${text} in ${texts.join(' | ')}`)
  })
  test("its pairs are offered in its rack, whatever they're patched to", () => {
    const rackOf = (s) => patching.fanEnds(s, gear.patchReport(s)).find((f) => f.cable.id === 'mult' && f.end === 'B').rackId
    assert.equal(rackOf(racked), 'Amp Rack')
    assert.equal(rackOf(racking.setPanelRack(patched, 'mult', 'B', 'FOH Rack')), 'FOH Rack')
  })
  test('labels and the checklist name the rack', () => {
    const [group] = labels.tailGroups(racked, cable(racked))
    assert.deepEqual(group.labels[0].lines, ['19pr 2U', '@ Amp Rack'])
    assert.deepEqual(checklists.tailChecklist(racked).flatMap((g) => g.items.map((i) => [i.type, i.location])), [['19pr 2U', '@ Amp Rack']])
    assert.deepEqual(labels.tailGroups(on, cable(on))[0].labels[0].lines, ['19pr 2U', 'Amp Room'])
  })
})

describe('plugging an interconnect into one', () => {
  const XLR = T('XLR3').id
  const jumper = (id, from, to, more = {}) => show.newCable(racked, { id, name: id, typeId: XLR, deployment: 'interconnect', rackId: 'Amp Rack', from, to, ...more })
  const plus = (s, ...cables) => ({ ...s, cables: [...s.cables, ...cables] })
  const report = (s) => gear.patchReport(s)
  const onEnd = (s, cableId, field = 'from') => {
    const p = report(s).byField.get(gear.fieldKey(cableId, field))
    return p && [p.gear.id, p.port]
  }
  const link = (from, more, s = racked) => onEnd(plus(s, jumper('j', from, '', more)), 'j')
  const texts = (s, rack = 0) => flow.rackFlow(s, s.racks[rack])?.texts.map((t) => t.text)
  const patch = (s, values) => ({ ...s, cables: s.cables.map((c) => (c.id === 'mult' ? show.setTailCells(s, c, 'patchB', values.map((_, i) => i), values) : c)) })

  test('by its cable and the connector', () => {
    for (const text of ['HL Mult · 3', 'hl mult 3', 'HL Mult #3', 'HL Mult-3']) assert.deepEqual(link(text), [id, '3'], text)
  })
  test('anything else is just a place', () => {
    for (const text of ['HL Mult', 'HL Mult Left', 'HL Mult · 5', 'HL Mult 2 · 1', 'HL Mult3']) assert.equal(link(text), undefined, text)
    assert.ok(show.locations(plus(racked, jumper('j', 'HL Mult Left', ''))).includes('HL Mult Left'))
    assert.ok(!show.locations(plus(racked, jumper('j', 'HL Mult · 3', ''))).includes('HL Mult · 3'))
  })
  test("not into its own", () => {
    const s = { ...racked, cables: racked.cables.map((c) => (c.id === 'mult' ? { ...c, from: 'HL Mult · 3' } : c)) }
    assert.equal(onEnd(s, 'mult'), undefined)
  })
  test("a cable with one on each end: the interconnect's is in its rack", () => {
    const both = racking.setPanelRack(racking.setTail(racked, 'mult', 'A', twoU.id), 'mult', 'A', 'FOH Rack')
    assert.deepEqual(link('HL Mult · 3', {}, both), [id, '3'])
    assert.deepEqual(link('HL Mult · 3', { rackId: 'FOH Rack' }, both), [panels.panelId('mult', 'A'), '3'])
  })
  test('gear with the same name, or a longer one, comes first', () => {
    const also = (name) => ({ ...racked, gear: [...racked.gear, gear.newGear({ id: 'g', name })] })
    assert.deepEqual(link('HL Mult · 3', {}, also('HL Mult')), ['g', '3'])
    assert.deepEqual(link('HL Mult 3 · 1', {}, also('HL Mult 3')), ['g', '1'])
    assert.deepEqual(link('HL Mult · 3', {}, also('HL')), [id, '3'])
  })
  test('the free ones are suggested', () => {
    const free = (s) => report(s).freePorts.filter((p) => p.startsWith('HL Mult'))
    assert.deepEqual(free(racked), ['HL Mult · 1', 'HL Mult · 2', 'HL Mult · 3', 'HL Mult · 4'])
    assert.deepEqual(free(plus(racked, jumper('j', 'HL Mult · 3', ''))), ['HL Mult · 1', 'HL Mult · 2', 'HL Mult · 4'])
  })
  test('filling down goes through them', () => {
    assert.deepEqual(gear.patchSeries(racked, cable(racked, 'inter'), 'HL Mult · 2', 3), ['HL Mult · 2', 'HL Mult · 3', 'HL Mult · 4'])
  })

  test('two on one connector warn, on the Racks tab', () => {
    const r = report(plus(racked, jumper('j1', 'HL Mult · 3', ''), jumper('j2', 'HL Mult · 3', '')))
    assert.deepEqual([r.issues, r.rackIssues], [0, 2])
  })
  test('the patch cell can say where it goes', () => {
    const s = plus(patch(racked, ['Amp 1 · In 1', 'Amp 1 · In 2']), jumper('j1', 'HL Mult · 1', 'Amp 1 · In 1'))
    assert.deepEqual([report(s).issues, report(s).rackIssues], [0, 0])
    const wrong = plus(patch(racked, ['Amp 1 · In 1']), jumper('j1', 'HL Mult · 1', 'Amp 1 · In 2'))
    assert.equal(report(wrong).byField.get(gear.fieldKey('mult', 'patchB-0')).issue, 'j1 on this connector goes to Amp 1 · In 2')
    const other = plus(patch(racked, ['Amp 1 · In 1']), jumper('j1', 'HL Mult · 2', 'Amp 1 · In 1'))
    assert.equal(report(other).issues, 2)
  })
  test("where the far end goes", () => {
    const far = (c) => patching.farEnd(plus(racked, c), report(plus(racked, c)).byGear.get(id)[0])
    assert.equal(far(jumper('j', 'HL Mult · 1', 'Amp 1 · In 1')), 'Amp 1 · In 1')
    assert.equal(far(jumper('j', 'Amp 1 · In 1', 'HL Mult · 1')), 'Amp 1 · In 1')
    const fan = jumper('j', '', 'Desk', { typeId: T('DB25 to XLR3-M').id, tails: [] })
    assert.equal(far(show.setTailCells(racked, { ...fan, from: 'Desk', to: '' }, 'patchB', [2], ['HL Mult · 1'])), 'Desk')
  })

  test('renaming its cable takes them along', () => {
    const s = plus(racked, jumper('j', 'HL Mult · 1', 'HL Mult Left'), jumper('k', 'Amp 1 · In 1', 'hl mult #2'))
    const renamed = { ...s, cables: s.cables.map((c) => (c.id === 'mult' ? { ...c, name: 'HR Mult' } : c)) }
    const now = gear.renamePanelLinks(renamed, 'mult', 'HL Mult')
    assert.deepEqual([cable(now, 'j').from, cable(now, 'j').to, cable(now, 'k').to], ['HR Mult · 1', 'HL Mult Left', 'HR Mult #2'])
  })
  test("from the panel's side: it joins the rack the panel's in", () => {
    const s = plus(racked, jumper('j', '', '', { rackId: 'FOH Rack' }))
    const now = cable(patching.plugEnd(s, 'j', 'A', { gear: panels.panelUnits(s)[0], port: '4' }), 'j')
    assert.deepEqual([now.from, now.rackId], ['HL Mult · 4', 'Amp Rack'])
  })
  test("one that isn't in a rack can be plugged into too", () => assert.deepEqual(link('HL Mult · 3', {}, on), [id, '3']))

  test('the flow draws it from the panel to the gear, inside the rack', () => {
    const t = texts(plus(racked, jumper('Jump', 'HL Mult · 3', 'Amp 1 · In 1')))
    for (const text of ['HL Mult · 19pr 2U', '#3', 'Amp 1 · d Amp', 'In 1', 'Jump']) assert.ok(t.includes(text), `${text} in ${t.join(' | ')}`)
    assert.ok(!t.includes('Outside the rack'))
  })
  test('its connectors and ports are in order, whatever order the cables are in', () => {
    const t = texts(plus(racked, jumper('J', 'HL Mult · 4', 'Amp 1 · In 4'), jumper('K', 'HL Mult · 2', 'Amp 1 · In 1')))
    assert.deepEqual(t.filter((x) => /^#|^In /.test(x)), ['In 1', 'In 4', '#2', '#4'])
  })
  test('with nothing on its other end, it says so', () => {
    const t = texts(plus(racked, jumper('Jump', 'HL Mult · 3', '')))
    assert.ok(t.includes('Not patched yet') && !t.includes('Outside the rack'), t.join(' | '))
  })
  test("the mult's own patch to the same port isn't drawn as well", () => {
    const t = texts(plus(patch(racked, ['Amp 1 · In 1', 'Amp 1 · In 2']), jumper('Jump', 'Amp 1 · In 1', 'HL Mult · 1')))
    assert.deepEqual(t.filter((x) => x === 'Jump' || x === 'HL Mult').sort(), ['HL Mult', 'Jump'])
  })
  test('from a panel to a panel, to a steck, and out of the rack', () => {
    const two = racking.setPanelRack(racking.setTail(racked, 'inter', 'A', twoU.id), 'inter', 'A', 'Amp Rack')
    const s = { ...two, gear: [...two.gear, gear.newGear({ id: 'sr', name: 'SR 1', rackId: 'Amp Rack', rackU: 1, steck: { ru: 1, generic: [[], [], [], []] } })] }
    const named = { ...s, cables: s.cables.map((c) => (c.id === 'inter' ? { ...c, name: 'Tie' } : c)) }
    const drawn = flow.rackFlow(plus(named, jumper('Across', 'HL Mult · 1', 'Tie · 2'), jumper('Steck', 'HL Mult · 2', '', { steckB: true, steckBAt: 'SR 1 · 3' }), jumper('Out', 'Booth', 'Tie · 4')), named.racks[0])
    const t = drawn.texts.map((x) => x.text)
    for (const text of ['HL Mult · 19pr 2U', 'Tie · 19pr 2U', '#1', '#2', '#4', 'Across', '3 · Steck', 'Outside the rack', 'Out ← Booth']) assert.ok(t.includes(text), `${text} in ${t.join(' | ')}`)
    for (const l of drawn.lines) for (const v of [l.x1, l.x2]) assert.ok(v >= 0 && v <= drawn.width, `${JSON.stringify(l)} in ${drawn.width}`)
    for (const l of drawn.lines) for (const v of [l.y1, l.y2]) assert.ok(v >= 0 && v <= drawn.height, `${JSON.stringify(l)} in ${drawn.height}`)
  })
})
