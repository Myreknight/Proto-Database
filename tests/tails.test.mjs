import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { checklists, copy, csv, gear, labels, patching, show, tails } from './app.mjs'

const seeded = show.newShow()
const T = (name) => seeded.cableTypes.find((t) => t.name === name)
const tail = (name, fits, connectors, s = seeded) => ({ ...tails.withConnectors(tails.newTail(s, [T(fits).id]), connectors), name })
const each = (count, connector, channels = 1) => ({ count, connector, channels })

// A 19pr mult with a fan on one end and a 12-way floor box on the other, and a tail with
// connectors that carry two channels.
const box = tail('19pr Floor Box', '19pr Mult', [each(8, 'XLR3-F'), each(4, 'XLR3-M')])
const combo = tail('Combo', '19pr Mult', [each(4, 'XLR3-F'), each(2, 'NL4', 2)])
const quad = tail('QUAD to 4x LC', 'Fiber opticalCON QUAD', [each(4, 'LC')])
const s = { ...seeded, cableTypes: [quad, combo, box, ...seeded.cableTypes] }
const mult = show.newCable(s, { typeId: T('19pr Mult').id, name: 'Floor' })
let floor = { ...mult, tailATypeId: T('19pr XLR-M Tail').id, tailBTypeId: box.id }
floor = show.setTailCells(s, floor, 'name', [0, 8, 18], ['Vox', 'Talkback', 'Spare'])
floor = show.setTailCells(s, floor, 'patchB', [8], ['Panel 9'])
s.cables = [floor]

describe('the starter tails', () => {
  test('every one fits a cable type', () => {
    const list = tails.tailsIn(seeded)
    assert.ok(list.length > 20)
    assert.deepEqual(list.filter((t) => !t.tail.fits.length).map((t) => t.name), [])
  })
  test('each size has fans, boxes and panels, both ways round', () => {
    for (const [size, channels] of [['3pr', 3], ['6pr', 6], ['9pr', 9], ['11pr', 11], ['15pr', 15], ['19pr', 19], ['8pr AES', 8]]) {
      const list = tails.tailsFor(seeded, T(`${size} Mult`).id)
      const kinds = ['Panel', 'Stage Box Tail', 'Tail'].flatMap((kind) => ['F', 'M'].map((g) => `${size} XLR-${g} ${kind}`))
      assert.deepEqual(list.map((t) => t.name).sort(), kinds.sort())
      assert.deepEqual([...new Set(list.map(tails.tailChannels))], [channels])
      assert.deepEqual(list.filter((t) => t.tail.ru).map((t) => t.name), kinds.filter((n) => n.endsWith('Panel')))
      assert.deepEqual([...new Set(list.flatMap((t) => t.tail.ru ?? []))], [channels < 9 ? 1 : 2])
    }
  })
  test('a show that has them all is missing none', () => assert.deepEqual(show.missingStarters(seeded), []))
  test('a show from before gets the ones it lacks, on the cable types it has', () => {
    const gone = (t) => t.name.startsWith('15pr') || t.name.endsWith('Panel')
    const before = { cableTypes: seeded.cableTypes.filter((t) => !gone(t)) }
    const added = show.missingStarters(before)
    assert.deepEqual(added.map((t) => t.name).sort(), seeded.cableTypes.filter(gone).map((t) => t.name).sort())
    const after = { cableTypes: [...before.cableTypes, ...added] }
    assert.deepEqual(show.missingStarters(after), [])
    for (const t of seeded.cableTypes.filter((x) => x.part === 'Trunk')) {
      const now = after.cableTypes.find((x) => x.name === t.name)
      assert.deepEqual([now.channels, tails.tailsFor(after, now.id).map((x) => x.name)], [t.channels, tails.tailsFor(seeded, t.id).map((x) => x.name)])
    }
  })
  test('opening the show again changes nothing', () => {
    assert.deepEqual(show.normalizeShow(copy(seeded)).cableTypes, seeded.cableTypes)
  })
  test('trunks keep a channel count, for older versions', () => {
    assert.deepEqual([T('19pr Mult').channels, T('NL8').channels, T('NL4').channels], [19, 4, 2])
  })
})

describe('building a tail', () => {
  test('a new mult starts with none, and one channel', () => {
    assert.deepEqual([mult.tailATypeId, mult.tailBTypeId, show.visibleTails(s, mult).length], [null, null, 1])
  })
  test('it plugs in with what the cable has', () => assert.equal(box.endA, 'Multipin'))
  test('its channels add up from its connectors', () => {
    assert.deepEqual([box.endB, box.channels, tails.tailSummary(box)], ['XLR3-F x8 + XLR3-M x4', 12, '8 × XLR3-F + 4 × XLR3-M'])
  })
  test("it's offered on the types it fits, and no others", () => {
    const offered = (type) => tails.tailsFor(s, T(type).id).map((t) => t.name)
    assert.ok(offered('19pr Mult').includes('19pr Floor Box'))
    assert.ok(!offered('12pr Mult').includes('19pr Floor Box'))
  })
  test('a plain cable type takes tails once one fits it', () => {
    const q = show.newCable(s, { typeId: T('Fiber opticalCON QUAD').id, name: 'Fiber' })
    assert.deepEqual([tails.takesTails(s, q), tails.isTrunkRun(s, q)], [true, false])
    assert.equal(show.visibleTails(s, { ...q, tailBTypeId: quad.id }).length, 4)
  })
  test('taking a type off it leaves it on cables that have it', () => {
    const un = { ...s, cableTypes: s.cableTypes.map((t) => (t.id === box.id ? tails.unfitTail(t, T('19pr Mult').id) : t)) }
    assert.equal(tails.tailAt(un, floor, 'B')?.name, '19pr Floor Box')
  })
})

describe('a cable with different tails on its ends', () => {
  test('has as many channels as the bigger one', () => assert.equal(show.visibleTails(s, floor).length, 19))
  test('prints a label for each connector, on each end', () => {
    const [a, b] = labels.tailGroups(s, floor)
    assert.equal(a.labels.length, 20)
    assert.equal(b.labels.length, 13)
    assert.deepEqual(b.header.lines, ['End B', '12 tails'])
    const { number, tailName, gender, patch } = b.labels[9]
    assert.deepEqual([number, tailName, gender, patch], ['9', 'Talkback', 'Male', 'Panel 9'])
    assert.equal(b.labels[1].gender, 'Female')
  })
  test('pulls and checks off both', () => {
    const pulled = show.pullList(s).find((x) => x.part === 'Tail').groups.map((g) => [g.type.name, g.quantity])
    assert.deepEqual(pulled, [['19pr Floor Box', 1], ['19pr XLR-M Tail', 1]])
    const checks = checklists.tailChecklist(s)[0].items.map((i) => [i.type, i.detail])
    assert.deepEqual(checks, [['19pr XLR-M Tail', 'Male'], ['19pr Floor Box', 'Female / Male']])
  })
  test('patches by connector', () => {
    const ends = patching.fanEnds(s, gear.patchReport(s)).map((x) => [x.end, x.cells.length, x.cells[8].label])
    assert.deepEqual(ends, [['A', 19, '#9 Talkback'], ['B', 12, '#9 Talkback']])
  })
})

test('connectors that carry several channels are numbered by channel', () => {
  const c = { ...mult, tailBTypeId: combo.id }
  assert.deepEqual([show.visibleTails(s, c).length, tails.connectorsAt(s, c, 'B').length, tails.connectorsAt(s, c, 'A').length], [8, 6, 1])
  const [group] = labels.tailGroups(s, c)
  assert.deepEqual(group.labels.slice(1).map((l) => l.number), ['1', '2', '3', '4', '5–6', '7–8'])
  assert.deepEqual(group.header.lines, ['End B', '6 tails (8 circuits)'])
})

describe("changing a cable's type", () => {
  const narrow = show.withType(s, floor, T('12pr Mult').id)
  test("drops tails that don't fit", () => assert.deepEqual([narrow.tailATypeId, narrow.tailBTypeId], [null, null]))
  test('keeps its channel names', () => assert.equal(show.visibleTails(s, narrow).length, 19))
  test('keeps a tail that fits both', () => {
    const wide = { ...s, cableTypes: s.cableTypes.map((t) => (t.id === box.id ? tails.fitTail(s, t, T('12pr Mult').id) : t)) }
    assert.equal(show.withType(wide, floor, T('12pr Mult').id).tailBTypeId, box.id)
  })
})

describe('CSV', () => {
  test('tails out and back in change nothing', () => {
    const back = csv.tailsFromCsv(csv.tailsToCsv(s), s.cableTypes)
    assert.deepEqual(back.warnings, [])
    const merged = csv.mergeCableTypes(s.cableTypes, back.tails)
    assert.equal(merged.added, 0)
    assert.deepEqual(merged.types, s.cableTypes)
  })
  test('cable types out and back in change nothing', () => {
    const out = csv.cableTypesToCsv(s.cableTypes.filter((t) => t.part !== 'Tail'))
    const merged = csv.mergeCableTypes(s.cableTypes, csv.cableTypesFromCsv(out).types)
    assert.equal(merged.added, 0)
    assert.deepEqual(merged.types, s.cableTypes)
  })
  test("a cable type that isn't there is mentioned", () => {
    const { warnings } = csv.tailsFromCsv('Name,Fits,Tails,Connector\nX,Nope,4,XLR3-F\n', s.cableTypes)
    assert.deepEqual(warnings, ['Row 2: no cable type called "Nope" for X to fit.'])
  })
  test('a cable type list from before tails had their own still reads', () => {
    const old = csv.cableTypesFromCsv(readFileSync(new URL('fixtures/cable-types-before-tails.csv', import.meta.url), 'utf8')).types
    const { types } = csv.mergeCableTypes([], old)
    const nl8 = tails.tailsFor({ cableTypes: types }, types.find((t) => t.name === 'NL8').id)
    assert.deepEqual(nl8.map((t) => [t.name, t.tail.connectors]), [
      ['NL8 to 2x NL4 Tail', [each(2, 'NL4', 2)]],
      ['NL8 to 4x NL2 Tail', [each(4, 'NL2')]],
    ])
  })
})

describe('reading connectors from text', () => {
  const read = (text, channels) => tails.connectorsFromText(text, channels).map((c) => `${c.count}×${c.connector}@${c.channels}`).join(',')
  for (const [text, channels, want] of [
    ['XLR3-F x19 (Box)', 19, '19×XLR3-F (Box)@1'],
    ['NL4 x2', 4, '2×NL4@2'],
    ['NL4x2', 4, '2×NL4@2'],
    ['2x NL4', 4, '2×NL4@2'],
    ['XLR3-M', 4, '4×XLR3-M@1'],
    ['NEMA 5-20R x6', 6, '6×NEMA 5-20R@1'],
    ['XLR3-F x8, XLR3-M x4', 12, '8×XLR3-F@1,4×XLR3-M@1'],
    ['Socapex 19-pin', 1, '1×Socapex 19-pin@1'],
    ['', 3, '3×@1'],
  ])
    test(`"${text}" over ${channels}`, () => assert.equal(read(text, channels), want))
})

test('bad data in a file is cleaned up', () => {
  const junk = [
    { id: 'x', name: 'X', part: 'Tail', endB: 'XLR3-M x2', channels: 2, tail: { connectors: [null, { count: 9e9, channels: -1 }], fits: [5, 'a'], ru: 'x' } },
    { id: 'y', name: 'Y', part: 'Tail', tail: 'no' },
  ]
  assert.deepEqual(
    show.normalizeShow({ ...copy(s), cableTypes: junk }).cableTypes.map((t) => t.tail),
    [{ connectors: [each(200, '')], fits: ['a'], ru: null }, { connectors: [each(1, '')], fits: [], ru: null }],
  )
})
