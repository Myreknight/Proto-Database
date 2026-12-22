// Patching inside a rack: finding ports by typing, new and existing interconnects, runs of them,
// moving ends, and where the drawings put things.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { copy, drawing, flow, gear, labels, panels, patching, racking, rackPatch, show, tails } from './app.mjs'

const seeded = show.newShow()
const T = (name) => seeded.cableTypes.find((t) => t.name === name)
const panel = { ...tails.withRu(tails.withConnectors(tails.newTail(seeded, [T('19pr Mult').id]), [{ count: 4, connector: 'XLR3-F', channels: 1 }]), 2), name: '19pr 2U' }

let base = show.addRack({ ...seeded, cableTypes: [panel, ...seeded.cableTypes] }, { id: 'rack', name: 'Amp Rack', size: 16 }).show
const model = (model, ports, ru = 1) => ({ ...base.gearModels[0], id: model, manufacturer: 'd', model, ru, halfWidth: false, ports, slots: '', card: '' })
base.gearModels = [model('DSP', 'In 1-8, Out 1-8, Net'), model('Amp', 'In A-D, Out A-D, Net 1-2', 2), model('Blank', '')]
const unit = (name, model, more) => gear.newGear({ id: name, name, manufacturer: model && 'd', model, ...more })
base.gear = [unit('DSP 1', 'DSP'), unit('Amp 1', 'Amp'), unit('Amp 2', 'Amp'), unit('Thing', 'Blank'), unit('SR 1', '', { steck: { ru: 1, generic: [[], [], [], []] } })]
base = base.gear.reduce((s, g) => racking.setGearRack(s, g.id, 'rack'), base)
// A mult into a panel with a named channel, and a speaker cable that starts at the steck.
const mult = { ...show.newCable(base, { id: 'mult', name: 'FOH Mult', typeId: T('19pr Mult').id, color: '#ec9a92' }) }
const speaker = show.newCable(base, { id: 'spk', name: 'HL Main', typeId: T('NL4').id, color: '#a3c4ea', deployment: 'bundled', steckA: true, steckAAt: 'SR 1 · 2', to: 'HL Pros' })
base.cables = [mult, speaker]
base = racking.setPanelRack(racking.setTail(base, 'mult', 'B', panel.id), 'mult', 'B', 'rack')
base.cables = base.cables.map((c) => (c.id === 'mult' ? show.setTailCells(base, c, 'name', [1], ['Vox L']) : c))

const rack = (s) => s.racks[0]
const report = (s) => gear.patchReport(s)
const at = (s, name, port) => ({ gear: racking.inRackOrder(s, 'rack').find((g) => g.name === name), port })
const title = (s, list) => list.map((t) => rackPatch.portTitle(s, t))
const xlr = { typeId: T('XLR3').id, length: 3 }
const patch = (s, from, to, names = [], ids = ['new'], count = 1) => {
  const run = (t) => rackPatch.portRun(s, report(s), rack(s), t).slice(0, count)
  const lines = rackPatch.newLines(s, report(s), run(from), run(to)).map((l, i) => ({ ...l, name: names[i] ?? l.name }))
  return rackPatch.patchNew(s, rack(s), lines, xlr, ids)
}
const cable = (s, id = 'new') => s.cables.find((c) => c.id === id)
const ends = (c) => [c.steckA ? c.steckAAt : c.from, c.steckB ? c.steckBAt : c.to]

describe('typing a port', () => {
  const find = (q) => title(base, rackPatch.findPorts(base, report(base), rack(base), q))
  for (const [q, first] of [
    ['amp 1 a', 'Amp 1 · In A'],
    ['Amp 1 · In A', 'Amp 1 · In A'],
    ['amp2outb', 'Amp 2 · Out B'],
    ['dsp out 3', 'DSP 1 · Out 3'],
    ['sr 1 3', 'SR 1 · 3'],
    ['vox', 'FOH Mult · #2 Vox L'],
    ['foh mult 4', 'FOH Mult · #4'],
    ['amp 1 net', 'Amp 1 · Net 1'],
  ])
    test(`"${q}" is ${first}`, () => assert.equal(find(q)[0], first))
  test('nothing matches nonsense', () => assert.deepEqual(find('zzz'), []))
  test('nothing typed lists them all, top to bottom', () => {
    const all = find('')
    assert.equal(all[0], 'DSP 1 · In 1')
    assert.equal(all.length, 17 + 10 + 10 + 4 + 4)
  })
  test('free ones come before used ones, unless it names one outright', () => {
    const s = patch(base, at(base, 'DSP 1', 'Out 1'), at(base, 'Amp 1', 'In A'))
    const f = (q) => title(s, rackPatch.findPorts(s, report(s), rack(s), q))[0]
    assert.equal(f('amp 1 in'), 'Amp 1 · In B')
    assert.equal(f('amp 1 in a'), 'Amp 1 · In A')
  })
})

describe('a new interconnect', () => {
  test('goes in the rack, from one port to the other', () => {
    const s = patch(base, at(base, 'DSP 1', 'Out 1'), at(base, 'Amp 1', 'In A'), ['AES 1'])
    const c = cable(s)
    assert.deepEqual([c.name, c.deployment, c.rackId, c.segments[0].length, ...ends(c)], ['AES 1', 'interconnect', 'rack', 3, 'DSP 1 · Out 1', 'Amp 1 · In A'])
    assert.equal(report(s).issues, 0)
    assert.deepEqual(flow.rackCords(s, rack(s)).cords.map((x) => [x.a.gearId, x.a.port, x.b.gearId, x.b.port]), [['DSP 1', 'Out 1', 'Amp 1', 'In A']])
  })
  test('signal runs out to in, whichever was picked first', () => {
    const back = (a, b) => rackPatch.backwards(base, report(base), at(base, ...a), at(base, ...b))
    assert.equal(back(['Amp 1', 'In A'], ['DSP 1', 'Out 1']), true)
    assert.equal(back(['DSP 1', 'Out 1'], ['Amp 1', 'In A']), false)
    assert.equal(back(['Amp 1', 'In A'], ['FOH Mult', '1']), true)
    assert.equal(back(['DSP 1', 'Net'], ['Amp 1', 'Net 1']), false)
    // The speaker cable starts at the steck, so the line goes into it.
    assert.equal(back(['SR 1', '2'], ['Amp 1', 'Out A']), true)
  })
  test("takes the name and color of the trunk's channel behind a panel", () => {
    const s = patch(base, at(base, 'FOH Mult', '2'), at(base, 'DSP 1', 'In 2'))
    assert.deepEqual([cable(s).name, cable(s).color, ...ends(cable(s))], ['Vox L', '#ec9a92', 'FOH Mult · 2', 'DSP 1 · In 2'])
  })
  test('meets the cable outside a steck, and shares its color on the labels', () => {
    const s = patch(base, at(base, 'Amp 1', 'Out A'), at(base, 'SR 1', '2'))
    const c = cable(s)
    assert.deepEqual([c.name, c.color, ...ends(c)], ['HL Main', '#a3c4ea', 'Amp 1 · Out A', 'SR 1 · 2'])
    assert.deepEqual(show.linkedCables(s, c).map((x) => x.id), ['new', 'spk'])
    const red = show.setCableColor(s, 'new', '#ec9a92')
    assert.equal(cable(red, 'spk').color, '#ec9a92')
    assert.ok(labels.tailGroups(red, cable(red, 'spk')).every((g) => g.labels.every((l) => l.color === '#ec9a92')))
    assert.deepEqual(rackPatch.meetsAt(s, report(s), at(s, 'SR 1', '2')), [])
  })
  test('a new color there goes to both', () => {
    const t = [at(base, 'Amp 1', 'Out A'), at(base, 'SR 1', '2')]
    const lines = rackPatch.newLines(base, report(base), [t[0]], [t[1]]).map((l) => ({ ...l, color: '#f3df86' }))
    const s = rackPatch.patchNew(base, rack(base), lines, xlr, ['new'])
    assert.deepEqual([cable(s).color, cable(s, 'spk').color], ['#f3df86', '#f3df86'])
  })
})

describe('several in a row', () => {
  const run = (name, port) => title(base, rackPatch.portRun(base, report(base), rack(base), at(base, name, port)))
  test('ports by the same words, then the next unit of the model', () => {
    assert.deepEqual(run('Amp 1', 'In C'), ['Amp 1 · In C', 'Amp 1 · In D', 'Amp 2 · In A', 'Amp 2 · In B', 'Amp 2 · In C', 'Amp 2 · In D'])
    assert.deepEqual(run('DSP 1', 'Out 7'), ['DSP 1 · Out 7', 'DSP 1 · Out 8'])
    assert.deepEqual(run('FOH Mult', '3'), ['FOH Mult · #3', 'FOH Mult · #4'])
  })
  test('a steck quarter takes as many as it has room for', () => assert.deepEqual(run('SR 1', '3'), ['SR 1 · 3', 'SR 1 · 3', 'SR 1 · 4', 'SR 1 · 4']))
  test('eight lines, and their names', () => {
    const ids = Array.from({ length: 8 }, (_, i) => `n${i}`)
    const s = patch(base, at(base, 'DSP 1', 'Out 1'), at(base, 'Amp 1', 'In A'), rackPatch.namesFor('AES', 8), ids, 8)
    assert.deepEqual(ids.map((id) => cable(s, id).name), ['AES 1', 'AES 2', 'AES 3', 'AES 4', 'AES 5', 'AES 6', 'AES 7', 'AES 8'])
    assert.deepEqual(ends(cable(s, 'n7')), ['DSP 1 · Out 8', 'Amp 2 · In D'])
    assert.equal(report(s).issues, 0)
    assert.equal(rackPatch.nextName(s, 'AES 8'), 'AES 9')
    assert.equal(rackPatch.nextName(s, 'AES 2'), 'AES 9')
    assert.equal(rackPatch.nextName(base, 'AES 1'), 'AES 1')
  })
  test('in words', () => {
    const list = rackPatch.portRun(base, report(base), rack(base), at(base, 'Amp 1', 'In A'))
    assert.equal(rackPatch.runText(base, list), 'Amp 1 · In A–D, Amp 2 · In A–D')
  })
})

describe('using one that is there', () => {
  const inter = (id, from, to, more) => show.newCable(base, { id, name: id, typeId: xlr.typeId, deployment: 'interconnect', rackId: 'rack', from, to, ...more })
  const s = { ...base, cables: [...base.cables, inter('spare', '', ''), inter('half', 'DSP 1 · Out 1', ''), inter('busy', 'DSP 1 · Out 2', 'Amp 2 · In A'), inter('elsewhere', '', '', { rackId: null })] }
  const choices = (from, to) => rackPatch.choicesFor(s, report(s), rack(s), [at(s, ...from)], [at(s, ...to)])

  test('one already on the port comes first, then spares, then ones in use', () => {
    assert.deepEqual(choices(['DSP 1', 'Out 1'], ['Amp 1', 'In A']).map((c) => [c.cable.id, c.kind]), [['half', 'half'], ['spare', 'spare'], ['busy', 'patched']])
  })
  test('the half-patched one keeps its end', () => {
    const next = rackPatch.patchWith(s, choices(['DSP 1', 'Out 1'], ['Amp 1', 'In A'])[0])
    assert.deepEqual(ends(cable(next, 'half')), ['DSP 1 · Out 1', 'Amp 1 · In A'])
  })
  test('one in use comes off where it was', () => {
    const next = rackPatch.patchWith(s, choices(['DSP 1', 'Out 5'], ['Amp 1', 'In D']).find((c) => c.cable.id === 'busy'))
    assert.deepEqual(ends(cable(next, 'busy')), ['DSP 1 · Out 5', 'Amp 1 · In D'])
  })
  test("a multi-channel one uses its next free channels", () => {
    const fan = { ...tails.withConnectors(tails.newTail(base, [T('19pr Mult').id]), [{ count: 8, connector: 'XLR3-F', channels: 1 }]), id: 'fan', name: 'Fan' }
    const snake = { ...s, cableTypes: [fan, ...s.cableTypes], cables: [...s.cables, inter('snake', '', '', { typeId: T('19pr Mult').id, tailATypeId: 'fan', tailBTypeId: 'fan' })] }
    const put = (x, port, to, n) => {
      const r = (t) => rackPatch.portRun(x, report(x), rack(x), t).slice(0, n)
      const c = rackPatch.choicesFor(x, report(x), rack(x), r(at(x, 'DSP 1', port)), r(at(x, 'Amp 1', to))).find((c) => c.cable.id === 'snake')
      return [rackPatch.patchWith(x, c), c.detail]
    }
    const [one, first] = put(snake, 'Out 1', 'In A', 2)
    const [two, second] = put(one, 'Out 3', 'In C', 2)
    assert.deepEqual([first, second], ['Channels 1–2 free', 'Channels 3–4 free'])
    assert.deepEqual(cable(two, 'snake').tails.slice(0, 5).map((t) => [t.patchA, t.patchB]), [['DSP 1 · Out 1', 'Amp 1 · In A'], ['DSP 1 · Out 2', 'Amp 1 · In B'], ['DSP 1 · Out 3', 'Amp 1 · In C'], ['DSP 1 · Out 4', 'Amp 1 · In D'], ['', '']])
    assert.equal(flow.rackCords(two, rack(two)).cords.length, 5)
  })
  test("moving what's on a port to another", () => {
    const [move] = rackPatch.movesFor(s, report(s), at(s, 'Amp 2', 'In A'), at(s, 'Amp 1', 'In A'))
    assert.deepEqual([move.point.cable.id, move.far], ['busy', 'DSP 1 · Out 2'])
    assert.deepEqual(ends(cable(rackPatch.movePoint(s, move.point, move.to), 'busy')), ['DSP 1 · Out 2', 'Amp 1 · In A'])
  })
  test('to a steck and back', () => {
    const point = (x) => report(x).byField.get(gear.fieldKey('busy', 'to')) ?? report(x).byField.get(gear.fieldKey('busy', 'steckB'))
    const on = rackPatch.movePoint(s, point(s), at(s, 'SR 1', '4'))
    assert.deepEqual([cable(on, 'busy').to, cable(on, 'busy').steckB, cable(on, 'busy').steckBAt], ['', true, 'SR 1 · 4'])
    const off = rackPatch.movePoint(on, point(on), at(on, 'Amp 2', 'In B'))
    assert.deepEqual([cable(off, 'busy').to, cable(off, 'busy').steckB, cable(off, 'busy').steckBAt], ['Amp 2 · In B', false, ''])
  })
  test('unplugged, it is a spare again', () => {
    const [cord] = flow.rackCords(s, rack(s)).cords.filter((c) => c.cable.id === 'busy')
    const off = rackPatch.unplug(s, [cord.a.point, cord.b.point])
    assert.deepEqual(ends(cable(off, 'busy')), ['', ''])
    assert.deepEqual(rackPatch.looseEnds(off, rack(off)).map((l) => [l.cable.id, l.text]), [['spare', 'Neither end'], ['half', 'End B free'], ['busy', 'Neither end']])
  })
  test('turned around, both ends swap', () => {
    const c = cable(patching.swapEnds(s, 'busy'), 'busy')
    assert.deepEqual(ends(c), ['Amp 2 · In A', 'DSP 1 · Out 2'])
  })
  test('the next is likely the type ones like it are', () => {
    const like = rackPatch.likelyCable(s, report(s), at(s, 'DSP 1', 'Out 7'), at(s, 'Amp 1', 'In D'))
    assert.equal(like.typeId, xlr.typeId)
    const mic = rackPatch.likelyCable(base, report(base), at(base, 'FOH Mult', '1'), at(base, 'DSP 1', 'In 1'))
    assert.equal(mic.typeId, xlr.typeId)
    const net = rackPatch.likelyCable(s, report(s), at(s, 'DSP 1', 'Net'), at(s, 'Amp 1', 'Net 1'))
    assert.match(s.cableTypes.find((t) => t.id === net.typeId).endA, /RJ45|etherCON/)
  })
})

describe('on the drawings', () => {
  const portsOf = (g) => rackPatch.patchPorts(base, report(base), g)
  const inside = (d) => {
    for (const p of d.ports) {
      const box = d.boxes.filter((b) => b.gearId === p.gearId).some((b) => p.x >= b.x - 0.1 && p.x <= b.x + b.w + 0.1 && p.y >= b.y && p.y <= b.y + b.h)
      assert.ok(box, `${p.gearId} · ${p.port} is on its unit`)
    }
    const spots = new Set(d.ports.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`))
    assert.equal(spots.size, d.ports.length, 'no two in one place')
  }
  test('every port is on its unit in the elevation, however many there are', () => {
    for (const count of [1, 10, 24, 48, 96, 160]) {
      const s = { ...base, gearModels: base.gearModels.map((m) => (m.model === 'DSP' ? { ...m, ports: `In 1-${count}` } : m)) }
      const d = drawing.rackDrawing(s, rack(s), { portsOf: (g) => rackPatch.patchPorts(s, report(s), g) })
      assert.equal(d.ports.filter((p) => p.gearId === 'DSP 1').length, count)
      inside(d)
    }
  })
  test('without ports, the elevation is as it was', () => assert.equal(drawing.rackDrawing(base, rack(base)).ports, undefined))
  test('the board has every unit, and none overlap', () => {
    const d = flow.flowBoard(base, rack(base), portsOf)
    assert.deepEqual(new Set(d.boxes.map((b) => b.gearId)), new Set([...base.gear.map((g) => g.id), panels.panelId('mult', 'B')]))
    const clear = (a, b) => a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y
    for (const a of d.boxes) for (const b of d.boxes) assert.ok(clear(a, b), `${a.gearId} and ${b.gearId}`)
    inside(d)
  })
  test('a trunk arriving is on the left, and its ports face the gear', () => {
    const d = flow.flowBoard(base, rack(base), portsOf)
    const left = (id) => d.boxes.find((b) => b.gearId === id).x
    const way = (id) => d.ports.find((p) => p.gearId === id).dir
    const foh = panels.panelId('mult', 'B')
    assert.ok(left(foh) < left('DSP 1') && left('DSP 1') < left('SR 1'))
    assert.deepEqual([way(foh), way('SR 1')], ['right', 'left'])
    const over = flow.flowBoard(base, rack(base), portsOf, { at: { ...flow.flowSpots(d), [foh]: { x: 90, y: 0 } } })
    assert.equal(over.ports.find((p) => p.gearId === foh).dir, 'left')
  })
  test('moved boxes stay put, in the flow and on the board, and are saved', () => {
    const s = patch(base, at(base, 'DSP 1', 'Out 1'), at(base, 'Amp 1', 'In A'), ['AES 1'])
    const spots = { 'DSP 1': { x: 30, y: 4 }, 'Amp 1': { x: 2, y: 10 } }
    const kept = show.normalizeShow(copy(flow.keepFlow(s, 'rack', spots)))
    assert.deepEqual(rack(kept).flow.at, spots)
    for (const d of [flow.rackFlow(kept, rack(kept)), flow.flowBoard(kept, rack(kept), portsOf)]) {
      const now = flow.flowSpots(d)
      for (const id of Object.keys(spots)) assert.deepEqual(now[id], spots[id], id)
      for (const l of d.lines) for (const v of [l.x1, l.x2]) assert.ok(v >= 0 && v <= d.width)
    }
  })
  test('racks from before this open with nothing locked or moved', () => {
    const old = copy(base)
    delete old.racks[0].locked
    delete old.racks[0].flow
    delete old.racks[0].lines
    const now = rack(show.normalizeShow(old))
    assert.deepEqual([now.locked, now.lines, now.flow], [false, {}, { locked: false, at: {}, lines: {} }])
  })
})
