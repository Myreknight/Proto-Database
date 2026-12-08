import { memo, useMemo } from 'react'
import { gearNames, type PatchReport } from '../gear'
import { locations } from '../show'
import type { Show } from '../types'

// The lists that fields suggest from as you type. A big show has thousands of ports to
// offer, so each list is only drawn again when something in it changes.

const sameList = (a: string[], b: string[]) => a === b || (a.length === b.length && a.every((v, i) => v === b[i]))

const Options = memo(
  function Options({ id, values }: { id: string; values: string[] }) {
    return (
      <datalist id={id}>
        {values.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
    )
  },
  (a, b) => a.id === b.id && sameList(a.values, b.values),
)

export function Suggestions({ show, patches }: { show: Show; patches: PatchReport }) {
  const { cables, cableTypes, bundles, racks, gear } = show
  const places = useMemo(() => locations({ cables, cableTypes, bundles, racks, gear }), [cables, cableTypes, bundles, racks, gear])
  const names = useMemo(() => gearNames({ gear }), [gear])
  const points = [...new Set([...names, ...patches.freePorts])]
  const slots = patches.freeSteckSlots
  return (
    <>
      {/* Location fields (racks, bundles) suggest places only. */}
      <Options id="locations" values={places} />
      {/* A cable's From/To can be a place or a device's port. */}
      <Options id="cable-ends" values={[...new Set([...places, ...points])]} />
      <Options id="patch-points" values={points} />
      {/* Steck slots with room on the side a cable end would take (see steckFaces). */}
      <Options id="steck-slots" values={slots.whole} />
      <Options id="steck-slots-inside" values={slots.inside} />
      <Options id="steck-slots-outside" values={slots.outside} />
    </>
  )
}
