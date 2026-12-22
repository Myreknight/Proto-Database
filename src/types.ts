// Cable = one hard-wired piece. Trunk = the long run (a "mult") that takes tails.
// Tail = the fan or box that clips onto a trunk end. Adapter = barrels, turnarounds, couplers.
export type Part = 'Cable' | 'Trunk' | 'Tail' | 'Adapter'

export const PARTS: Part[] = ['Cable', 'Trunk', 'Tail', 'Adapter']

// The parts on the Cable Types tab. Tails have a tab of their own.
export const CABLE_PARTS: Part[] = ['Cable', 'Trunk', 'Adapter']

export interface CableType {
  id: string
  name: string
  part: Part
  // A tail's total, kept in step with its connectors (see tails.ts). Cables and trunks get
  // their channels from the tails on them, so theirs is only here for older versions.
  channels: number
  // The connector at each end. A tail's End A plugs into the cable, and its End B is its
  // connectors written out ("XLR3-M x19").
  endA: string
  endB: string
  lengths: number[]
  notes: string
  // Set when this is a tail.
  tail: TailSpec | null
}

// What a tail has on it, and which cable types it goes on.
export interface TailSpec {
  connectors: TailConnectors[]
  // Cable type ids. A cable's tail menus offer the tails that fit its type.
  fits: string[]
  // How many rack units tall, for a panel that mounts in a rack; null for a fan or a box.
  ru: number | null
}

// A run of matching connectors on a tail: 19 XLR3-M, or 2 NL4 carrying 2 channels each.
export interface TailConnectors {
  count: number
  connector: string
  channels: number
}

export type Deployment = 'loose' | 'bundled' | 'interconnect'

export const DEPLOYMENTS: Deployment[] = ['loose', 'bundled', 'interconnect']

// A piece of trunk in the run. The first is the main piece; any after it are Extensions.
export interface Segment {
  id: string
  length: number | null
  extension: boolean
}

// One of a cable's numbered channels (as many as its tails have). Its labels also carry the
// cable's name. Patch A/B are where it plugs in at each end (e.g. "AR133-1 - out").
export interface Tail {
  number: number
  name: string
  patchA: string
  patchB: string
}

export interface Cable {
  id: string
  name: string
  typeId: string
  // The tail on each end, if any.
  tailATypeId: string | null
  tailBTypeId: string | null
  deployment: Deployment
  bundleId: string | null
  // Which rack an interconnect patches inside of. Kept if the cable is switched away
  // from interconnect, so switching back doesn't lose it.
  rackId: string | null
  from: string
  to: string
  segments: Segment[]
  tails: Tail[]
  color: string | null
  // Which end got the flag when bundling, so every cable's same end lands together.
  flagEnd: 'A' | 'B' | null
  // Ends mounted in a steck: the rack panel where internal wiring meets a bundle. For a
  // trunk with a tail at that end, it's the tail's multipin side that mounts. Each one
  // prints a steck label.
  steckA: boolean
  steckB: boolean
  // Where each steck end mounts: a slot on a steck rail, typed like a patch point
  // ("SR 1 · 3") so it links to the rail and its slot.
  steckAAt: string
  steckBAt: string
  // Where the panel on each end is mounted, when the tail there is one (see panels.ts).
  panelA: PanelSpot | null
  panelB: PanelSpot | null
  // Cables that make up one signal path (interconnect → steck → bundled cable → steck →
  // interconnect) share a link id; linkOrder is this cable's place in that path.
  linkId: string | null
  linkOrder: number
  notes: string
}

// Where a panel sits: its rack, the bottom rack unit it's on, and which rails.
export interface PanelSpot {
  rackId: string
  rackU: number | null
  rackSide: RackSide
}

export interface Bundle {
  id: string
  name: string
  from: string
  to: string
  length: number | null
  notes: string
}

// A rack that interconnects patch inside of and gear mounts in.
export interface Rack {
  id: string
  name: string
  location: string
  // Height in rack units, or null until it's set. The gear list counts racks by size.
  size: number | null
  notes: string
  // Keeps its gear in the rack units it's in, so nothing moves by mistake.
  locked: boolean
  // How its patch lines run in the elevation, by cable id, once they've been dragged:
  // across from the front view's left edge, and down from the bottom of the rack.
  lines: Record<string, LineRoute>
  flow: FlowLayout
}

// Where a line's upright runs are, and the level it crosses at between each: [x, y, x]. A null
// at either end is a run straight off that port (see routes.ts).
export type LineRoute = (number | null)[]

// Where a rack's boxes sit in its flow drawing, by gear id, once they've been moved. Until
// then they're laid out for you.
export interface FlowLayout {
  locked: boolean
  at: Record<string, FlowSpot>
  // How its lines run, by cable id, once they've been dragged.
  lines: Record<string, LineRoute>
}

export interface FlowSpot {
  x: number
  y: number
}

// What gear is filed under on the gear list. Shows can rename, reorder and add to these.
export interface GearCategory {
  id: string
  name: string
}

export const GEAR_CATEGORY_NAMES = [
  'Consoles',
  'Playback & Computers',
  'Processing',
  'Amplifiers',
  'Speakers',
  'Wireless',
  'Microphones',
  'Monitors & IEM',
  'Comms',
  'Video',
  'Networking',
  'Cards',
  'Power',
  'Racks',
  'Hardware',
  'Misc',
]

// One unit of gear (Amp 1), or a bulk line with a quantity (20 mic clips). A cable end
// or patch point links to a unit when its text starts with the unit's name ("Amp 1-A").
export interface Gear {
  id: string
  name: string
  categoryId: string | null
  manufacturer: string
  model: string
  qty: number
  // The rack it's mounted in, and where: the bottom rack unit it sits on (U1 is the
  // bottom of the rack), front or rear rails, and which half for half-width gear. A bulk
  // line stacks its pieces upward from there.
  rackId: string | null
  rackU: number | null
  rackSide: RackSide
  rackSlot: RackSlot | null
  notes: string
  // Set when this is a steck rail built into a rack rather than a unit of gear (see stecks.ts).
  steck: SteckBuild | null
  // Set when this stands in for a panel on a cable's end (see panels.ts); never saved.
  // Its ports are its connectors, by number.
  panel?: { cableId: string; end: 'A' | 'B'; ru: number; ports: string[] }
  // Set when this is a card in another unit's slot (see cards.ts).
  host: GearHost | null
  // Which of the show's gear lists it's on (Main, Production…), or none.
  listId: string | null
  // A network switch's ports, by name: VLANs, trunk or access, colour (see network.ts).
  switchPorts: Record<string, SwitchPort>
}

// How one port of a network switch is set up, for its label. Access ports carry one
// VLAN; trunk ports carry tagged VLANs too, with `vlan` as the untagged (native) one.
export interface SwitchPort {
  mode: 'access' | 'trunk'
  vlan: number
  tagged: number[]
  // Fills the port on the label instead of its VLAN's colour.
  color: string | null
  // Printed by the port; when blank, the label says what's patched there.
  desc: string
}

// How a switch model's ports sit on its front panel, for drawing the label: one or two
// rows (odd ports on top, even below), which are SFP cages, and wider gaps between groups.
export interface SwitchLayout {
  rows: 1 | 2
  // SFP ports, by name or number ("25-28"); ports named SFP… count anyway.
  sfp: string
  // Ports with a wider gap before them ("25"), and the gap in mm.
  gapBefore: string
  gap: number
  // Also a gap every so many columns (0: never).
  groupCols: number
}

export interface Vlan {
  id: number
  name: string
  color: string
}

// Which unit a card is in, and which of its slots ("SD In 3", "RY 2").
export interface GearHost {
  gearId: string
  slot: string
}

export type CardNumbering = 'slot' | 'continue'

export type RackSide = 'front' | 'rear'

// A steck rail: so many rack units tall, with four quarters across it that marked cable
// ends are placed in (see stecks.ts). A quarter can also hold generic panel connectors
// with no cable on them yet ("XLR", "etherCON"…), listed by quarter.
export interface SteckBuild {
  ru: number
  generic: string[][]
}
export type RackSlot = 'left' | 'right'

// The show's model library. Ports are set once per model, so every D80 shares one list,
// typed as ranges: "In A-D, Out 1-4, Net Pri, Net Sec" or "1-48". Matched to gear by
// manufacturer and model; the category is what a new unit of that model gets.
export interface GearModel {
  id: string
  manufacturer: string
  model: string
  categoryId: string | null
  // Height in rack units (1U = 1.75 in, per EIA-310); null for gear that doesn't rack-mount.
  ru: number | null
  // Half the rack's width, so two can sit side by side in the same rack units.
  halfWidth: boolean
  // Card slots, typed like ports: "SD In 1-7, SD Out 1-7", "RY 1-6, HY 1-2".
  slots: string
  // For a card: the kind of slot it fits ("SD In", "RY", "HY"); empty for anything else.
  card: string
  // Set for a network switch: how its ports are laid out (see network.ts).
  switchLayout: SwitchLayout | null
  // How a card's ports are named in a unit: within its slot ("RY3 In 1"), or counting on
  // through the slots of its kind (the third SD input card's In 1 is In 17).
  cardNumbering: CardNumbering
  ports: string
  notes: string
}

export type RoleId = 'designer' | 'associate' | 'assistant' | 'productionAudio' | 'a1' | 'a2'

// The audio team, in the order they're credited on paperwork.
export const ROLES: { id: RoleId; label: string; add: string; credit: string }[] = [
  { id: 'designer', label: 'Sound Designer', add: 'designer', credit: 'Sound Design' },
  { id: 'associate', label: 'Associate Sound Designer', add: 'associate', credit: 'Associate' },
  { id: 'assistant', label: 'Assistant Sound Designer', add: 'assistant', credit: 'Assistant' },
  { id: 'productionAudio', label: 'Production Audio', add: 'production audio', credit: 'Production Audio' },
  { id: 'a1', label: 'A1', add: 'A1', credit: 'A1' },
  { id: 'a2', label: 'A2', add: 'A2', credit: 'A2' },
]

export type DateId = 'prep' | 'loadIn' | 'tech' | 'previews' | 'open' | 'close' | 'extension'

// Key dates for the production. Ranges have a start and end; the rest are a single day.
export const SCHEDULE: { id: DateId; label: string; range: boolean }[] = [
  { id: 'prep', label: 'Prep', range: true },
  { id: 'loadIn', label: 'Load in', range: true },
  { id: 'tech', label: 'Tech', range: true },
  { id: 'previews', label: 'Previews', range: true },
  { id: 'open', label: 'Open', range: false },
  { id: 'close', label: 'Close', range: false },
  { id: 'extension', label: 'Possible extension', range: false },
]

// Dates are YYYY-MM-DD, or '' when not set. Single-day entries only use start.
export interface DateSpan {
  start: string
  end: string
}

export interface ShowInfo {
  venue: string
  dates: Record<DateId, DateSpan>
  // Small PNG data URL, so the logo travels inside the show file.
  logo: string | null
  team: Record<RoleId, string[]>
  // Built-in roles this show doesn't use: hidden in setup and left out of the credits (their
  // names are kept, in case the role comes back).
  hiddenRoles: RoleId[]
  // Roles the show adds, credited by their own name.
  customRoles: CustomRole[]
  // The lists gear is split into for paperwork (Main, Production…), in print order. Each
  // unit is on one of them, or none.
  gearLists: GearList[]
  // The show's VLANs, for network switch port labels. VLAN 1 is always there.
  vlans: Vlan[]
  // Whether linked cables, and the two sides of a steck, go by the same name: renaming one
  // linked cable renames the rest, and a steck quarter warns when its sides differ.
  sameNames: boolean
}

export interface GearList {
  id: string
  name: string
}

export interface CustomRole {
  id: string
  label: string
  names: string[]
}

export type CheckStep = 'pulled' | 'labeled' | 'bundled' | 'tested'

// When each prep step was checked off (ISO time); a missing step isn't done yet.
export type Checks = Partial<Record<CheckStep, string>>

export interface Show {
  format: 'proto-database-show'
  formatVersion: 1
  name: string
  info: ShowInfo
  cableTypes: CableType[]
  cables: Cable[]
  bundles: Bundle[]
  racks: Rack[]
  gearCategories: GearCategory[]
  gear: Gear[]
  gearModels: GearModel[]
  // Prep checklist progress, keyed by checklist item (see checklists.ts).
  checks: Record<string, Checks>
}
