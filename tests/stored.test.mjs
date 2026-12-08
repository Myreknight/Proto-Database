// The show kept in the browser, and other tabs saving it.
import assert from 'node:assert/strict'
import { after, beforeEach, describe, test } from 'node:test'
import { copy, show, stored } from './app.mjs'

const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
after(() => (was ? Object.defineProperty(globalThis, 'localStorage', was) : delete globalThis.localStorage))

// What's kept, how many times this tab has saved it, and what goes wrong.
let kept, saves, problem
const trouble = () => {
  if (problem) throw new Error(problem)
}
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: () => (trouble(), kept),
    setItem: (_, text) => {
      trouble()
      saves++
      kept = text
    },
  },
})

const s = { ...show.newShow(), name: 'Test' }
s.cables = [show.newCable(s, { name: 'One' }), show.newCable(s, { name: 'Two' })]
const text = JSON.stringify(s)
const rename = (from, name) => ({ ...from, cables: from.cables.map((c, i) => (i ? c : { ...c, name })) })

const damaged = [text.slice(0, -20), 'null', '{"cables":[]}', JSON.stringify({ ...s, cables: 5 })]

beforeEach(() => {
  kept = text
  saves = 0
  problem = null
})

describe('opening it', () => {
  test('one that can be read', () => {
    const opened = stored.loadStoredShow()
    assert.equal(opened.unreadable, null)
    assert.deepEqual(opened.show, s)
  })
  test("one that can't is handed over, not replaced", () => {
    for (const bad of damaged) {
      kept = bad
      const opened = stored.loadStoredShow()
      assert.equal(opened.unreadable, bad)
      stored.storeShow(opened.show)
      assert.equal(kept, bad)
    }
  })
  test('with nothing kept, or storage blocked, a new one', () => {
    kept = null
    assert.equal(stored.loadStoredShow().unreadable, null)
    problem = 'blocked'
    const opened = stored.loadStoredShow()
    assert.equal(opened.unreadable, null)
    assert.equal(stored.storeShow(opened.show), false)
  })
})

describe('with another tab open', () => {
  let mine
  beforeEach(() => (mine = stored.loadStoredShow().show))

  test('opening it saves nothing', () => {
    assert.ok(stored.storeShow(mine))
    assert.equal(saves, 0)
  })
  test("this tab's own changes aren't another's", () => {
    const next = rename(mine, 'Mine')
    assert.ok(stored.storeShow(next))
    assert.equal(saves, 1)
    assert.equal(stored.changedElsewhere(next), null)
  })
  test("the other's changes are picked up, and not saved back", () => {
    kept = JSON.stringify(rename(s, 'Theirs'))
    const changed = stored.changedElsewhere(mine)
    assert.equal(changed.unreadable, null)
    assert.equal(changed.show.cables[0].name, 'Theirs')
    stored.storeShow(changed.show)
    assert.equal(saves, 0)
    assert.equal(stored.changedElsewhere(changed.show), null)
  })
  test('going back to what it was before is saved', () => {
    kept = JSON.stringify(rename(s, 'Theirs'))
    stored.changedElsewhere(mine)
    stored.storeShow(mine)
    assert.deepEqual(JSON.parse(kept), copy(mine))
  })
  test('what they left alone is kept, not copied', () => {
    const added = show.newCable(s, { name: 'Added' })
    const theirs = rename(s, 'Theirs')
    theirs.cables = [added, ...theirs.cables]
    kept = JSON.stringify(theirs)
    const next = stored.changedElsewhere(mine).show
    assert.deepEqual(next, show.normalizeShow(theirs))
    assert.equal(next.cables[2], mine.cables[1])
    assert.equal(next.cables[1].segments, mine.cables[0].segments)
    assert.equal(next.cableTypes, mine.cableTypes)
    assert.notEqual(next.cables[1], mine.cables[0])
  })
  test('deleting and moving things', () => {
    kept = JSON.stringify({ ...s, cables: [s.cables[1], s.cables[0]] })
    let next = stored.changedElsewhere(mine).show
    assert.deepEqual(next.cables, [mine.cables[1], mine.cables[0]])
    kept = JSON.stringify({ ...s, cables: [s.cables[1]] })
    next = stored.changedElsewhere(next).show
    assert.deepEqual(next.cables, [mine.cables[1]])
  })
  test("one that can't be read is handed over, not replaced", () => {
    kept = damaged[0]
    const changed = stored.changedElsewhere(mine)
    assert.equal(changed.unreadable, damaged[0])
    stored.storeShow(changed.show)
    assert.equal(saves, 0)
  })
  test('site data cleared: what this tab has stays', () => {
    kept = null
    assert.equal(stored.changedElsewhere(mine), null)
  })
})
