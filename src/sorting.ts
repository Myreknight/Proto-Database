export type SortState<K extends string> = { key: K; dir: 1 | -1 } | null

export type SortValue = string | number | null

// Natural order ("2pr" before "12pr"), ignoring case and accents. Made once: working out
// the rules again for every comparison is what makes sorting slow.
export const compareText = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare

export const byName = (a: { name: string }, b: { name: string }) => compareText(a.name, b.name)

// Blanks sort last in either direction; text compares naturally ("2pr" before "12pr").
export function compareValues(a: SortValue, b: SortValue, dir: 1 | -1): number {
  const blankA = a == null || a === ''
  const blankB = b == null || b === ''
  if (blankA || blankB) return blankA === blankB ? 0 : blankA ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return (a - b) * dir
  return compareText(String(a), String(b)) * dir
}

// Clicking a header: ascending, then descending, then back to the original order.
export function nextSort<K extends string>(current: SortState<K>, key: K): SortState<K> {
  if (current?.key !== key) return { key, dir: 1 }
  if (current.dir === 1) return { key, dir: -1 }
  return null
}

// Sorts a copy; items that tie keep their original order.
export function sortItems<T, K extends string>(
  items: T[],
  sort: SortState<K>,
  value: (item: T, key: K) => SortValue,
): T[] {
  if (!sort) return items
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => compareValues(value(a.item, sort.key), value(b.item, sort.key), sort.dir) || a.index - b.index)
    .map(({ item }) => item)
}
