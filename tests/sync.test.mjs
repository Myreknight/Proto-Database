// Two people in a shared show, with an in-memory stand-in for Firebase between them.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { copy, flow, gear, load, panels, racking, rackPatch, show, tails } from './app.mjs'

// The session listens for the connection coming and going.
globalThis.window ??= { addEventListener() {}, removeEventListener() {} }
const { openSession, showOps } = await load('sync/session')
const { diffShows } = await load('sync/patch')

function server() {
  const db = { show: null, order: {}, items: {} }
  const watching = { show: [], order: [], items: {} }
  const log = []
  const watch = (list, cb, now) => {
    list.push(cb)
    setTimeout(now)
    return () => {}
  }
  const docs = (kind) => Object.entries(db.items[kind] ?? {}).map(([id, data]) => ({ id, data: copy(data) }))
  return {
    log,
    watchShow: (cb) => watch(watching.show, cb, () => cb(copy(db.show), true)),
    watchOrder: (cb) => watch(watching.order, cb, () => cb(copy(db.order), true)),
    watchItems: (kind, cb) => watch((watching.items[kind] ??= []), cb, () => cb(docs(kind), true)),
    async commit(ops) {
      log.push(copy(ops))
      for (const op of ops) {
        if (op.target === 'show') {
          db.show = { ...db.show, ...copy(op.set) }
          watching.show.forEach((cb) => cb(copy(db.show), true))
        } else if (op.target === 'order') {
          Object.assign(db.order, copy(op.set))
          watching.order.forEach((cb) => cb(copy(db.order), true))
        } else {
          const list = (db.items[op.kind] ??= {})
          if (op.removed) delete list[op.id]
          else list[op.id] = op.whole ? copy(op.data) : { ...list[op.id], ...copy(op.data) }
          const data = list[op.id] ? copy(list[op.id]) : null
          for (const cb of watching.items[op.kind] ?? []) cb([{ id: op.id, data }], true)
        }
      }
    },
  }
}

function person(backend, by, store) {
  const p = { show: null, errors: [], conflicts: [] }
  p.session = openSession(
    backend,
    {
      show: (s) => (p.show = s),
      status: (s) => (p.status = s),
      error: (e) => p.errors.push(e),
      conflicts: (list) => (p.conflicts = list),
    },
    { by, store, isOnline: () => true },
  )
  p.edit = (fn) => {
    const next = fn(p.show)
    p.session.push(diffShows(p.show, next))
    p.show = next
  }
  p.editType = (id, fn) => p.edit((s) => ({ ...s, cableTypes: s.cableTypes.map((t) => (t.id === id ? fn(t, s) : t)) }))
  p.type = (id) => p.show.cableTypes.find((t) => t.id === id)
  return p
}

// Longer than the session waits before sending what you typed.
const settle = () => new Promise((done) => setTimeout(done, 900))

describe('two people in a shared show', () => {
  // Saved before tails said what they fit.
  const saved = JSON.parse(readFileSync(new URL('fixtures/show-before-tails.json', import.meta.url), 'utf8'))
  const backend = server()
  let a, b, tail, run
  const xlrs = (count) => (t) => tails.withConnectors(t, [{ count, connector: 'XLR3-M', channels: 1 }])

  before(async () => {
    await backend.commit(showOps({ ...saved, checks: saved.checks ?? {} }))
    backend.log.length = 0
    a = person(backend, 'a')
    b = person(backend, 'b')
    await settle()
    tail = tails.tailsIn(a.show)[0]
    run = tails.runTypes(a.show).find((t) => !tail.tail.fits.includes(t.id))
  })
  beforeEach(() => (backend.log.length = 0))
  after(() => {
    a.session.close()
    b.session.close()
  })

  test('an older show opens, and opening it sends nothing', () => {
    assert.ok(!saved.cableTypes.some((t) => t.tail))
    assert.ok(tails.tailsIn(a.show).every((t) => t.tail.connectors.length))
    assert.deepEqual(a.show, b.show)
    assert.equal(a.status.state, 'synced')
  })

  test('a change sends only the fields it changed', async () => {
    a.editType(tail.id, xlrs(7))
    await settle()
    assert.equal(backend.log.length, 1)
    assert.equal(backend.log[0].length, 1)
    assert.deepEqual(Object.keys(backend.log[0][0].data).sort(), ['_by', 'channels', 'endB', 'tail'])
    assert.equal(tails.tailChannels(b.type(tail.id)), 7)
  })

  test('changing different parts of one tail at once keeps both', async () => {
    a.editType(tail.id, xlrs(9))
    b.editType(tail.id, (t, s) => tails.fitTail(s, t, run.id))
    await settle()
    for (const p of [a, b]) {
      assert.equal(tails.tailChannels(p.type(tail.id)), 9)
      assert.ok(p.type(tail.id).tail.fits.includes(run.id))
      assert.deepEqual(p.conflicts, [])
    }
  })

  test('adding and deleting', async () => {
    a.edit((s) => ({ ...s, cableTypes: [{ ...tails.newTail(s, [run.id]), id: 'new', name: 'New tail' }, ...s.cableTypes] }))
    await settle()
    assert.equal(b.show.cableTypes[0].id, 'new')
    assert.ok(b.type('new').tail.fits.includes(run.id))
    b.edit((s) => ({ ...s, cableTypes: s.cableTypes.filter((t) => t.id !== 'new') }))
    await settle()
    assert.equal(a.type('new'), undefined)
    assert.deepEqual(a.show, b.show)
  })

  test('changing the same name at once leaves one to decide', async () => {
    a.editType(tail.id, (t) => ({ ...t, name: 'Mine' }))
    b.editType(tail.id, (t) => ({ ...t, name: 'Yours' }))
    await settle()
    assert.equal(a.conflicts.length + b.conflicts.length, 1)
    assert.equal(a.type(tail.id).name, b.type(tail.id).name)
  })

  test('starter tails and cable types added to it reach everyone', async () => {
    assert.equal(a.show.cableTypes.some((t) => t.tail?.ru), false)
    a.edit((s) => ({ ...s, cableTypes: [...s.cableTypes, ...show.missingStarters(s)] }))
    await settle()
    assert.ok(b.show.cableTypes.some((t) => t.name === '15pr XLR-M Panel'))
    assert.deepEqual([show.missingStarters(b.show), a.show.cableTypes], [[], b.show.cableTypes])
  })

  test('a panel put in a rack is there for everyone, and moves for everyone', async () => {
    const panel = a.show.cableTypes.find((t) => t.name === '19pr XLR-M Panel')
    const cable = a.show.cables.find((c) => c.typeId === panel.tail.fits[0])
    a.edit((s) => ({ ...s, racks: [...s.racks, { id: 'pr', name: 'Panel Rack', location: '', size: 10, notes: '' }] }))
    a.edit((s) => racking.setTail(s, cable.id, 'B', panel.id))
    a.edit((s) => racking.setPanelRack(s, cable.id, 'B', 'pr'))
    await settle()
    const spot = (p) => panels.rackedPanels(p.show).map((g) => [g.rackId, g.rackU, g.rackSide])
    assert.deepEqual(spot(b), [['pr', 9, 'front']])
    // Different things about where it is, changed at once.
    a.edit((s) => racking.setRackPosition(s, panels.panelId(cable.id, 'B'), { rackU: 1 }))
    b.edit((s) => racking.setRackPosition(s, panels.panelId(cable.id, 'B'), { rackSide: 'rear' }))
    await settle()
    for (const p of [a, b]) assert.deepEqual(spot(p), [['pr', 1, 'rear']])
    b.edit((s) => show.deleteRack(s, 'pr'))
    await settle()
    for (const p of [a, b]) assert.deepEqual([spot(p), panels.looseCount(p.show)], [[], 1])
  })

  // A rack as it was saved before its gear and flow boxes could be locked.
  const oldRack = (s, more) => {
    const { locked: _locked, flow: _flow, lines: _lines, ...rest } = show.addRack(s, { name: 'Old Rack', size: 8, ...more }).show.racks.at(-1)
    return rest
  }
  const rackOf = (p, id) => p.show.racks.find((r) => r.id === id)
  const whole = (kind, { id, ...data }) => ({ target: 'item', kind, id, data: { ...data, _whole: true }, whole: true })

  test('a rack from before patching on the drawing opens, and is patched for everyone', async () => {
    const units = ['DSP', 'Amp'].map((name) => gear.newGear({ id: name, name, manufacturer: 'x', model: name, rackId: 'old' }))
    const models = [['DSP', 'Out 1-4'], ['Amp', 'In A-D']].map(([model, ports]) => ({ ...a.show.gearModels[0], id: `m-${model}`, manufacturer: 'x', model, ports }))
    await backend.commit([whole('racks', oldRack(a.show, { id: 'old' })), ...units.map((g) => whole('gear', g)), ...models.map((m) => whole('gearModels', m))])
    await settle()
    for (const p of [a, b]) assert.deepEqual([rackOf(p, 'old').locked, rackOf(p, 'old').lines, rackOf(p, 'old').flow], [false, {}, { locked: false, at: {}, lines: {} }])
    backend.log.length = 0
    await settle()
    assert.deepEqual(backend.log, [])

    a.edit((s) => {
      const at = (name, port) => ({ gear: s.gear.find((g) => g.id === name), port })
      const lines = rackPatch.newLines(s, gear.patchReport(s), [at('DSP', 'Out 1')], [at('Amp', 'In A')]).map((l) => ({ ...l, name: 'AES 1', color: '#ec9a92' }))
      return rackPatch.patchNew(s, rackOf(a, 'old'), lines, { typeId: run.id, length: 3 }, ['aes'])
    })
    b.edit((s) => ({ ...s, racks: s.racks.map((r) => (r.id === 'old' ? { ...r, locked: true } : r)) }))
    await settle()
    for (const p of [a, b]) {
      assert.equal(rackOf(p, 'old').locked, true)
      assert.deepEqual(flow.rackCords(p.show, rackOf(p, 'old')).cords.map((c) => [c.cable.name, c.cable.color, c.a.port, c.b.port]), [['AES 1', '#ec9a92', 'Out 1', 'In A']])
    }
  })

  test('moving flow boxes at the same time is nothing to decide', async () => {
    const start = { DSP: { x: 1, y: 0 }, Amp: { x: 20, y: 0 } }
    a.edit((s) => flow.keepFlow(s, 'old', { ...start, DSP: { x: 5, y: 5 } }))
    b.edit((s) => flow.keepFlow(s, 'old', { ...start, Amp: { x: 30, y: 8 } }))
    await settle()
    assert.deepEqual([...a.conflicts, ...b.conflicts].filter((c) => c.kind === 'racks'), [])
    assert.deepEqual(rackOf(a, 'old').flow, rackOf(b, 'old').flow)
  })

  test('lines run around the rack reach everyone, and running one at the same time is nothing to decide', async () => {
    const run = (p, view, route) => p.edit((s) => racking.routeLines(s, 'old', view, { aes: route }))
    run(a, 'elevation', [20.5, -4, null])
    run(a, 'flow', [null, 12, null])
    await settle()
    for (const p of [a, b]) assert.deepEqual([rackOf(p, 'old').lines, rackOf(p, 'old').flow.lines], [{ aes: [20.5, -4, null] }, { aes: [null, 12, null] }])
    // The same line, both ways at once, and one put back while the other person moves it.
    for (const [mine, theirs] of [[[-2.5], [21]], [[20], [21, -6, null]], [null, [-3]]]) {
      for (const view of ['elevation', 'flow']) {
        run(a, view, mine)
        run(b, view, theirs)
      }
      await settle()
      assert.deepEqual([...a.conflicts, ...b.conflicts].filter((c) => c.kind === 'racks'), [])
      assert.deepEqual([rackOf(a, 'old').lines, rackOf(a, 'old').flow], [rackOf(b, 'old').lines, rackOf(b, 'old').flow])
    }
  })

  test('a rack made offline before the update opens after it', async () => {
    const { id, ...set } = oldRack(a.show, { id: 'offline' })
    const held = { pending: { items: { racks: { [id]: { set, whole: true } } } }, bases: {}, conflicts: [] }
    const seen = []
    const c = person(backend, 'c', { adopt: async () => [held], save: () => true, close() {} })
    const watch = setInterval(() => c.show && seen.push(rackOf(c, id)))
    await settle()
    clearInterval(watch)
    c.session.close()
    assert.ok(seen.some(Boolean))
    for (const r of seen) if (r) assert.deepEqual([r.lines, r.flow], [{}, { locked: false, at: {}, lines: {} }])
    assert.deepEqual(rackOf(b, id).flow, { locked: false, at: {}, lines: {} })
  })

  test('nothing went wrong on the way', () => assert.deepEqual([...a.errors, ...b.errors], []))
})
