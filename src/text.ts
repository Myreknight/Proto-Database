// Small things done to text all over the app.

// "1 cable", "2 cables", "3 entries".
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// "a, b and c"
export const andList = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`)

// Text to compare by: case and the spaces around it don't count.
export const plain = (text: string) => text.trim().toLowerCase()

export const sameText = (a: string, b: string) => plain(a) === plain(b)

// Whether a search box's text is in any of these. An empty search finds everything.
export function found(query: string, values: (string | null | undefined)[]): boolean {
  const q = plain(query)
  return !q || values.some((v) => v?.toLowerCase().includes(q))
}

// "d&b D80": a unit's or a model's make and model.
export const makeAndModel = (g: { manufacturer: string; model: string }) =>
  [g.manufacturer, g.model]
    .map((v) => v.trim())
    .filter(Boolean)
    .join(' ')

// "December 7, 2026", as printouts are dated.
export const today = () => new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })

// The names (made plain) that are there more than once.
export function repeated(names: string[]): Set<string> {
  const seen = new Set<string>()
  const twice = new Set<string>()
  for (const name of names.map(plain)) (seen.has(name) ? twice : seen).add(name)
  return twice
}
