// Loads the app's code for tests (through Vite, which reads the TypeScript and the CSVs).
import { after } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
})
after(() => server.close())

export const load = (file) => server.ssrLoadModule(`/src/${file}.ts`)

export const show = await load('show')
export const tails = await load('tails')
export const gear = await load('gear')
export const ports = await load('ports')
export const match = await load('match')
export const labels = await load('labels')
export const checklists = await load('checklists')
export const patching = await load('patching')
export const flow = await load('flow')
export const csv = await load('csv')
export const network = await load('network')
export const history = await load('history')
export const stored = await load('stored')
export const panels = await load('panels')
export const racking = await load('racking')
export const rackExport = await load('rackExport')
export const rackPatch = await load('rackPatch')
export const drawing = await load('drawing')
export const routes = await load('routes')

// What saving to a file and opening it again leaves.
export const copy = (value) => JSON.parse(JSON.stringify(value))
