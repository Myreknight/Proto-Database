// Which way a patch line runs once it's been dragged: square corners, side by side with the
// lines it shares a run with, and still meeting its ports when they move.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { copy, drawing, flow, gear, racking, rackPatch, routes, show } from './app.mjs'

const { cornersOf, isRoute, layLines, nudge, pathOf, pull, settle, stretches, tracksOf } = routes
const down = (x, y) => ({ x, y, dir: 'down' })
const out = (x, y) => ({ x, y, dir: 'right' })
const into = (x, y) => ({ x, y, dir: 'left' })
const corners = (line) => cornersOf(line, tracksOf(line)).map((p) => [+p.x.toFixed(2), +p.y.toFixed(2)])
const square = (list) => list.slice(1).every(([x, y], i) => Math.abs(x - list[i][0]) < 0.01 || Math.abs(y - list[i][1]) < 0.01)

describe('a dragged line', () => {
  const [a, b] = [down(5, 3), down(8, 15)]
  test('hangs, runs down the side, and comes up into the other port', () => {
    assert.deepEqual(corners({ a, b, route: [22] }), [[5, 3], [5, 3.4], [22, 3.4], [22, 15.4], [8, 15.4], [8, 15]])
  })
  test('still meets its port when the unit moves', () => {
    const at = corners({ a, b: down(8, 30), route: [22] })
    assert.deepEqual(at.slice(-3), [[22, 30.4], [8, 30.4], [8, 30]])
  })
  test('pulled sideways gets a run, and pulled down a level', () => {
    assert.deepEqual(pull({ a, b }, null, { x: 6, y: 9 }, { x: 21.9, y: 10 }), [22])
    assert.deepEqual(pull({ a, b }, null, { x: 6, y: 9 }, { x: 7, y: 18 }), [null, 18, null])
  })
  test('every stretch of it drags on its own', () => {
    const line = { a, b, route: [22] }
    const [top, run, bottom] = stretches(line, tracksOf(line))
    assert.deepEqual([top.axis, run.axis, bottom.axis], ['level', 'run', 'level'])
    assert.deepEqual(pull(line, run, { x: 22, y: 9 }, { x: 24, y: 4 }), [24])
    const split = pull(line, bottom, { x: 15, y: 15.4 }, { x: 15, y: 12.4 })
    assert.deepEqual(split, [22, 12.5, null])
    assert.deepEqual(corners({ a, b, route: split }), [[5, 3], [5, 3.4], [22, 3.4], [22, 12.5], [8, 12.5], [8, 15]])
    const jog = pull({ a, b, route: split }, { axis: 'run', i: 1 }, { x: 8, y: 14 }, { x: 12, y: 14 })
    assert.deepEqual(jog, [22, 12.5, 12])
    assert.deepEqual(pull({ a, b, route: jog }, { axis: 'level', i: 1 }, { x: 15, y: 12.5 }, { x: 15, y: 8.5 }), [22, 8.5, 12])
    assert.deepEqual(pull(line, top, { x: 15, y: 3.4 }, { x: 15, y: 5.4 }), [null, 5.5, 22])
  })
  test('is always square, whatever is dragged where', () => {
    let seed = 7
    const random = (n) => (seed = (seed * 48271) % 2147483647) % n
    for (const [p, q] of [[a, b], [b, a], [out(14, 5), into(20, 9)], [out(33, 9), into(20, 3)], [into(1, 4), out(40, 8)]]) {
      let route
      for (let i = 0; i < 400; i++) {
        const line = { a: p, b: q, route }
        const held = route ? stretches(line, tracksOf(line))[random(3)] : null
        const from = { x: random(40), y: random(30) }
        const next = settle({ a: p, b: q, route: pull(line, held ?? null, from, { x: from.x + random(20) - 10, y: from.y + random(20) - 10 }) })
        assert.ok(next === null || isRoute(next), JSON.stringify(next))
        if (next) {
          const at = corners({ a: p, b: q, route: next })
          assert.ok(square(at), JSON.stringify([next, at]))
          assert.deepEqual([at[0], at.at(-1)], [[p.x, p.y], [q.x, q.y]])
          assert.ok(!pathOf(cornersOf({ a: p, b: q }, tracksOf({ a: p, b: q, route: next }))).includes('NaN'))
        }
        route = next ?? undefined
      }
    }
  })
  test('jogs pulled flat go', () => {
    assert.deepEqual(settle({ a, b, route: [22, 12.5, 22] }), [22])
    assert.deepEqual(settle({ a, b, route: [22, 15.25, null] }), [22])
    assert.deepEqual(settle({ a, b, route: [null, 3.25, 22] }), [22])
    assert.deepEqual(settle({ a, b, route: [22, 9, 12, 9.25, 24] }), [22, 9, 24])
    assert.equal(settle({ a, b: down(5, 15), route: [null, 9, null] }), null)
  })
  test("doesn't come back through the box it leaves", () => {
    const line = { a: out(33, 9), b: into(20, 3) }
    assert.deepEqual(pull(line, null, { x: 26, y: 6 }, { x: 18, y: 7 }), [null, 7, null])
    assert.deepEqual(corners({ ...line, route: [null, 1, null] }), [[33, 9], [34, 9], [34, 1], [19, 1], [19, 3], [20, 3]])
  })
  test('arrow keys move it', () => {
    assert.deepEqual(nudge({ a, b }, 0.5, 0), [7])
    assert.deepEqual(nudge({ a, b, route: [22] }, 0.5, 0), [22.5])
    assert.deepEqual(nudge({ a, b, route: [null, 12, 20] }, 0, -0.5), [null, 11.5, 20])
  })
})

describe('lines that share a run', () => {
  const lines = (n, make) => Array.from({ length: n }, (_, i) => ({ key: `${i}`, ...make(i) }))
  const crossings = (list) => {
    const laid = layLines(list)
    const parts = list.map((l) => stretches(l, laid.get(l.key)))
    let n = 0
    parts.forEach((p, i) => parts.slice(i + 1).forEach((q) => p.forEach((s) => q.forEach((t) => {
      if (s.axis === t.axis) return
      const [run, level] = s.axis === 'run' ? [s, t] : [t, s]
      const between = (v, m, k) => v > Math.min(m, k) + 0.001 && v < Math.max(m, k) - 0.001
      if (between(run.from.x, level.from.x, level.to.x) && between(level.from.y, run.from.y, run.to.y)) n++
    }))))
    return n
  }
  test('sit side by side, none on another', () => {
    const list = lines(8, (i) => ({ a: down(5 + i, 3), b: down(5 + i, 20), route: [24] }))
    const xs = [...layLines(list).values()].map((t) => t.xs[0]).sort((p, q) => p - q)
    assert.ok(xs.slice(1).every((x, i) => Math.abs(x - xs[i] - 0.3) < 0.001))
    assert.ok(Math.abs((xs[0] + xs[7]) / 2 - 24) < 0.001)
    // Close together under a row of ports, so they're drawn thinner; a line by itself isn't.
    assert.ok([...layLines(list).values()].every((t) => t.apart < 0.1))
    assert.equal(layLines(list.slice(0, 1)).get('0').apart, undefined)
  })
  test('ones apart on the same upright stay on it', () => {
    const list = [{ key: 'p', a: down(5, 3), b: down(5, 8), route: [24] }, { key: 'q', a: down(5, 20), b: down(5, 28), route: [24] }]
    assert.deepEqual([...layLines(list).values()].map((t) => t.xs[0]), [24, 24])
  })
  test("don't cross between two boxes, going down or up", () => {
    assert.equal(crossings(lines(6, (i) => ({ a: out(14, 3 + i), b: into(24, 12 + i), route: [18] }))), 0)
    assert.equal(crossings(lines(6, (i) => ({ a: out(14, 12 + i), b: into(24, 3 + i), route: [18] }))), 0)
    // Nested, one unit's ports to the units under it.
    assert.equal(crossings(lines(4, (i) => ({ a: down(5, 3 + i), b: down(5, 30 - i * 3), route: [24] }))), 0)
  })
})

describe('kept with the rack', () => {
  let base = show.addRack(show.newShow(), { id: 'rack', name: 'Rack', size: 10 }).show
  base.gearModels = [['DSP', 'Out 1-4'], ['Amp', 'In A-D']].map(([model, ports]) => ({ ...base.gearModels[0], id: model, manufacturer: 'x', model, ru: 1, halfWidth: false, ports }))
  base.gear = ['DSP', 'Amp'].map((name) => gear.newGear({ id: name, name, manufacturer: 'x', model: name }))
  base = base.gear.reduce((s, g) => racking.setGearRack(s, g.id, 'rack'), base)
  const at = (name, port) => ({ gear: base.gear.find((g) => g.id === name), port })
  const line = rackPatch.newLines(base, gear.patchReport(base), [at('DSP', 'Out 1')], [at('Amp', 'In A')])
  base = rackPatch.patchNew(base, base.racks[0], line, { typeId: base.cableTypes[0].id, length: 3 }, ['c'])
  const rack = (s) => s.racks[0]

  test('saved, and dropped when its cable goes', () => {
    let s = racking.routeLines(racking.routeLines(base, 'rack', 'elevation', { c: [20.5] }), 'rack', 'flow', { c: [null, 4, null] })
    s = show.normalizeShow(copy(s))
    assert.deepEqual([rack(s).lines, rack(s).flow.lines], [{ c: [20.5] }, { c: [null, 4, null] }])
    assert.deepEqual(rack(racking.routeLines(s, 'rack', 'elevation', { c: null })).lines, {})
    const gone = racking.routeLines({ ...s, cables: [] }, 'rack', 'elevation', { other: [3] })
    assert.deepEqual(rack(gone).lines, {})
  })
  test('nonsense in a file is left out', () => {
    const s = copy(base)
    rack(s).lines = { a: [1, 2], b: [null], c: [1, null, 2], d: 'x', e: [4], f: [null, 2, null], g: [1, 'y', 3] }
    assert.deepEqual(rack(show.normalizeShow(s)).lines, { e: [4], f: [null, 2, null] })
  })
  test('the side of the rack is clear of the gear, in every size of rack', () => {
    for (const size of [4, 10, 42]) {
      const s = racking.routeLines({ ...base, racks: [{ ...rack(base), size }] }, 'rack', 'elevation', {})
      const d = drawing.rackDrawing(s, rack(s), { portsOf: (g) => rackPatch.patchPorts(s, gear.patchReport(s), g) })
      const [a, b] = ['DSP|out1', 'Amp|ina'].map((id) => d.ports.find((p) => rackPatch.portId(p) === id))
      for (const side of ['left', 'right']) {
        const [x] = routes.sideRoute(d.views, drawing.RACK_WIDTH_IN, a, b, side)
        assert.ok(side === 'left' ? x < d.views[0].x && x > 0 : x > d.views[0].x + drawing.RACK_WIDTH_IN && x < d.width)
        // Measured from the rack, so it's the same whatever size that is.
        assert.equal(routes.shifted([x], { x: -d.origin.x, y: -d.origin.y })[0], side === 'left' ? -2.4 : 20.4)
      }
    }
  })
  test('the printed flow goes the same way', () => {
    const spots = { DSP: { x: 1, y: 0 }, Amp: { x: 30, y: 6 } }
    const kept = flow.keepFlow(base, 'rack', spots)
    const plain = flow.rackFlow(kept, rack(kept), { title: ['Rack'] })
    const s = racking.routeLines(kept, 'rack', 'flow', { c: [null, 14, null] })
    const d = flow.rackFlow(s, rack(s), { title: ['Rack'] })
    const wires = (x) => x.lines.filter((l) => l.kind === 'wire')
    assert.ok(wires(d).some((l) => l.y1 === l.y2 && Math.abs(l.y1 - (14 + d.origin.y)) < 0.01))
    assert.ok(d.height > plain.height)
    assert.ok(wires(d).every((l) => l.x1 >= 0 && l.x2 <= d.width && l.y1 <= d.height))
    // And only once the boxes are where they were put.
    const auto = { ...s, racks: [{ ...rack(s), flow: { ...rack(s).flow, at: {} } }] }
    assert.deepEqual(flow.rackFlow(auto, rack(auto)).lines, flow.rackFlow(base, rack(base)).lines)
  })
  test("a dragged line doesn't sit on one that wasn't, in the printed flow", () => {
    const two = [at('DSP', 'Out 2')], [spot] = [{ DSP: { x: 1, y: 0 }, Amp: { x: 30, y: 9 } }]
    const other = rackPatch.newLines(base, gear.patchReport(base), two, [at('Amp', 'In B')])
    let s = flow.keepFlow(rackPatch.patchNew(base, rack(base), other, { typeId: base.cableTypes[0].id, length: 3 }, ['d']), 'rack', spot)
    const uprights = (x) => flow.rackFlow(x, rack(x)).lines.filter((l) => l.kind === 'wire' && l.x1 === l.x2).map((l) => l.x1)
    const [, auto] = uprights(s)
    s = racking.routeLines(s, 'rack', 'flow', { c: [auto] })
    const [p, q] = uprights(s)
    assert.ok(Math.abs(p - q) > 0.2, `${p} ${q}`)
  })
  test('used somewhere new, a spare starts over', () => {
    const s = racking.routeLines(base, 'rack', 'elevation', { c: [20.5] })
    const [cord] = flow.rackCords(s, rack(s)).cords
    const off = rackPatch.unplug(s, [cord.a.point, cord.b.point])
    const [choice] = rackPatch.choicesFor(off, gear.patchReport(off), rack(off), [at('DSP', 'Out 3')], [at('Amp', 'In C')])
    assert.deepEqual(rack(rackPatch.patchWith(off, choice)).lines, {})
  })
})
