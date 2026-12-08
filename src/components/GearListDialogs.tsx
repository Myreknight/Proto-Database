import type { Update } from '../App'
import { plural } from '../text'
import type { Show } from '../types'
import { NamedListDialog } from './NamedListDialog'

interface Props {
  show: Show
  update: Update
  onClose: () => void
}

// The show's gear categories. The gear list prints them in this order.
export function GearCategoriesDialog({ show, update, onClose }: Props) {
  return (
    <NamedListDialog
      title="Gear categories"
      intro="The gear list prints in this order. Renaming a category renames it everywhere."
      word="category"
      items={show.gearCategories}
      placeholder="New category, e.g. Orchestra"
      used={(id) => show.gear.filter((g) => g.categoryId === id).length}
      usedText={(n) => `Used by ${plural(n, 'gear entry', 'gear entries')}`}
      onChange={(fn) => update((s) => ({ ...s, gearCategories: fn(s.gearCategories) }))}
      onRemove={(category, n) => {
        const what = n === 1 ? 'gear entry becomes' : 'gear entries become'
        if (n && !confirm(`Delete ${category.name || 'this category'}? Its ${n} ${what} Uncategorized.`)) return
        update((s) => ({
          ...s,
          gearCategories: s.gearCategories.filter((c) => c.id !== category.id),
          gear: s.gear.map((g) => (g.categoryId === category.id ? { ...g, categoryId: null } : g)),
        }))
      }}
      onClose={onClose}
    />
  )
}

// The show's gear lists (Main, Production…). Each unit is on one; the gear list prints
// them in this order, and new gear goes on the first.
export function GearListsDialog({ show, update, onClose }: Props) {
  return (
    <NamedListDialog
      title="Gear lists"
      intro="Each unit is on one list. The gear list prints them in this order, and new gear goes on the first, along with the racks and steck rails."
      word="list"
      items={show.info.gearLists}
      empty="No lists: all gear prints as one gear list."
      placeholder="New list, e.g. House"
      used={(id) => show.gear.filter((g) => g.listId === id && !g.steck).length}
      usedText={(n) => `${plural(n, 'unit')} on it`}
      onChange={(fn) => update((s) => ({ ...s, info: { ...s.info, gearLists: fn(s.info.gearLists) } }))}
      onRemove={(list, n) => {
        if (n && !confirm(`Delete ${list.name || 'this list'}? Its ${plural(n, 'unit')} won't be on any list.`)) return
        update((s) => ({
          ...s,
          info: { ...s.info, gearLists: s.info.gearLists.filter((l) => l.id !== list.id) },
          gear: s.gear.map((g) => (g.listId === list.id ? { ...g, listId: null } : g)),
        }))
      }}
      onClose={onClose}
    />
  )
}
