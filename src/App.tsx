import { useCallback, useEffect, useReducer, useState } from 'react'
import { BundlesView } from './components/BundlesView'
import { CablesView } from './components/CablesView'
import { CableTypesView } from './components/CableTypesView'
import { ChecklistsView } from './components/ChecklistsView'
import { FileMenu } from './components/FileMenu'
import { GearView } from './components/GearView'
import { HelpDialog, type HelpPage } from './components/HelpDialog'
import { PrintView } from './components/PrintView'
import { NetworkView } from './components/NetworkView'
import { RacksView } from './components/RacksView'
import { ShowSetupView } from './components/ShowSetupView'
import { StatusBar } from './components/StatusBar'
import { Suggestions } from './components/Suggestions'
import { TailsView } from './components/TailsView'
import { UnreadableDialog } from './components/UnreadableDialog'
import { MushroomIcon, PixelHud } from './components/PixelDecor'
import { AmpDisplay, AmpTitleBar } from './components/WinampDecor'
import { downloadText, pickTextFile, safeFilename } from './files'
import { gearLabel, patchReport } from './gear'
import { switchesOf } from './network'
import { pickSwitchLabel } from './switchLabels'
import { isTyping } from './keyboard'
import { historyReducer, initHistory, now, typingField } from './history'
import { panelUnits } from './panels'
import { loadPrintDoc, printDocForTab, storePrintDoc, type PrintDoc } from './printDocs'
import {
  bundleLengthMismatchCount,
  flagReversedCount,
  newCable,
  newShow,
  normalizeShow,
} from './show'
import { changedElsewhere, loadStoredShow, storeShow } from './stored'
import { tailsIn } from './tails'
import { plural } from './text'
import type { Show } from './types'

export type Update = (fn: (show: Show) => Show) => void

type Tab = 'setup' | 'cables' | 'bundles' | 'racks' | 'gear' | 'network' | 'checks' | 'print' | 'types' | 'tails'

// The skins are a per-viewer joke, so they live in browser storage, not the show. ⚡ goes
// classic → Winamp → Winamp with softer colors → classic; the mushroom tucked in the
// bottom-right corner flips 8-bit.
const SKIN_KEY = 'proto-database:skin'
type Skin = 'default' | 'winamp' | 'winamp-soft' | 'pixel'
const SKINS: Skin[] = ['default', 'winamp', 'winamp-soft', 'pixel']

// What ⚡ does next, from each skin.
const NEXT_AMP: Record<Skin, { skin: Skin; title: string }> = {
  default: { skin: 'winamp', title: 'Winamp skin (looks only, nothing else changes)' },
  pixel: { skin: 'winamp', title: 'Winamp skin (looks only, nothing else changes)' },
  winamp: { skin: 'winamp-soft', title: 'Winamp with softer colors' },
  'winamp-soft': { skin: 'default', title: 'Back to the classic skin' },
}

// The alpha banner, until it's been read in this browser.
const ALPHA_KEY = 'proto-database:alpha-read'

function alphaRead(): boolean {
  try {
    return localStorage.getItem(ALPHA_KEY) !== null
  } catch {
    return false
  }
}

function loadSkin(): Skin {
  try {
    const skin = localStorage.getItem(SKIN_KEY)
    return SKINS.find((s) => s === skin) ?? 'default'
  } catch {
    return 'default'
  }
}

export default function App() {
  const [stored] = useState(loadStoredShow)
  const [history, dispatch] = useReducer(historyReducer, stored.show, initHistory)
  const { show } = history
  // What's kept in this browser when it can't be read, until you replace it.
  const [unreadable, setUnreadable] = useState(stored.unreadable)
  const [tab, setTab] = useState<Tab>('cables')
  const [selectedCableId, setSelectedCableId] = useState<string | null>(null)
  const [selectedBundleId, setSelectedBundleId] = useState<string | null>(null)
  const [selectedRackId, setSelectedRackId] = useState<string | null>(null)
  const [selectedSwitchId, setSelectedSwitchId] = useState<string | null>(null)
  // The cable type the Tails tab is showing tails for ('' for all of them).
  const [tailFits, setTailFits] = useState('')
  const [selectedGearId, setSelectedGearId] = useState<string | null>(null)
  const [skin, setSkin] = useState<Skin>(loadSkin)
  const [help, setHelp] = useState<HelpPage | null>(null)
  const helpOpen = help !== null
  const [alphaBanner, setAlphaBanner] = useState(() => !alphaRead())
  const [kept, setKept] = useState(true)
  const [printDoc, setPrintDoc] = useState<PrintDoc>(loadPrintDoc)
  // The softer one builds on it: its own colors, fonts and sizes.
  const soft = skin === 'winamp-soft'
  const winamp = skin === 'winamp' || soft
  const pixel = skin === 'pixel'

  useEffect(() => {
    const root = document.documentElement
    root.dataset.skin = winamp ? 'winamp' : skin
    if (soft) root.dataset.tone = 'soft'
    else delete root.dataset.tone
    try {
      localStorage.setItem(SKIN_KEY, skin)
    } catch {
      // Storage blocked: the skin just won't be remembered.
    }
  }, [skin, winamp, soft])

  // Kept in this browser as you work, but not over a show that couldn't be read; `kept` is
  // false when it couldn't be.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- storage is outside React, and this is how it says it's full
    if (unreadable === null) setKept(storeShow(show))
  }, [show, unreadable])
  // Another tab's changes show up here as they're made. A tab can miss one while it's asleep,
  // so it looks again when you come back to it.
  useEffect(() => {
    const look = () => {
      const changed = changedElsewhere(show)
      if (!changed) return
      setUnreadable(changed.unreadable)
      // Each one is a step to undo, like a change made here.
      if (changed.unreadable === null) dispatch({ type: 'update', fn: () => changed.show, at: now(), field: window })
    }
    const events = ['storage', 'focus', 'pageshow', 'visibilitychange']
    for (const e of events) window.addEventListener(e, look)
    return () => {
      for (const e of events) window.removeEventListener(e, look)
    }
  }, [show])
  useEffect(() => storePrintDoc(printDoc), [printDoc])

  // The Print tab, opened on a given document or the last one used.
  const openPrint = useCallback((doc?: PrintDoc) => {
    if (doc) setPrintDoc(doc)
    setTab('print')
  }, [])

  // Which cable ends and patch cells land on which gear ports, shared by every tab.
  const patches = patchReport(show)

  const update: Update = useCallback((fn) => dispatch({ type: 'update', fn, at: now(), field: typingField() }), [])
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const redo = useCallback(() => dispatch({ type: 'redo' }), [])

  const saveShow = useCallback(() => {
    if (unreadable !== null) downloadText('Unreadable show.protodb.json', unreadable, 'application/json')
    else downloadText(`${safeFilename(show.name)}.protodb.json`, JSON.stringify(show, null, 2), 'application/json')
  }, [show, unreadable])

  const replaceShow = (next: Show) => {
    if (unreadable !== null) {
      saveShow()
      setUnreadable(null)
    }
    dispatch({ type: 'replace', show: next, at: now() })
  }

  useEffect(() => {
    // Captured before inputs see it, so ⌘Z is the app's undo even while typing in a field.
    // ⌘P prints from the Print tab; anywhere else it opens the Print tab, on the printout
    // that goes with the tab you're on.
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      const key = e.key.toLowerCase()
      if (key === 'p' && !e.shiftKey && !e.altKey) {
        if (tab === 'print') return
        e.preventDefault()
        openPrint(printDocForTab(tab))
      } else if (key === 's') {
        e.preventDefault()
        saveShow()
      } else if (key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [saveShow, undo, redo, tab, openPrint])

  // A new cable from anywhere, opened in the Cables tab with its name ready to type.
  const addCable = useCallback(() => {
    const cable = newCable(show)
    update((s) => ({ ...s, cables: [...s.cables, cable] }))
    setSelectedCableId(cable.id)
    setTab('cables')
  }, [show, update])

  useEffect(() => {
    // Enter ticks a checkbox (or picks a radio) like Space does, for working without a mouse.
    const onKey = (e: KeyboardEvent) => {
      const t = e.target
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey) return
      if (t instanceof HTMLInputElement && (t.type === 'checkbox' || t.type === 'radio')) {
        e.preventDefault()
        t.click()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    // N adds a cable, unless you're typing in a field or a dialog is open.
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      if (isTyping(e.target) || document.querySelector('.dialog-backdrop')) return
      e.preventDefault()
      addCable()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [addCable])

  useEffect(() => {
    // ? opens the tips and closes them again, unless you're typing or another dialog is open.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      if (isTyping(e.target) || (!helpOpen && document.querySelector('.dialog-backdrop'))) return
      e.preventDefault()
      setHelp((open) => (open ? null : 'tips'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [helpOpen])

  const startNewShow = () => {
    if (
      unreadable === null &&
      !confirm(
        'Start a new show? This replaces the current show in this browser. Save it first if you want to keep it.',
      )
    )
      return
    replaceShow(newShow())
    setSelectedCableId(null)
    setSelectedBundleId(null)
    setSelectedRackId(null)
    setSelectedGearId(null)
  }

  const openShow = async () => {
    const text = await pickTextFile('.json,application/json')
    if (text == null) return
    try {
      replaceShow(normalizeShow(JSON.parse(text)))
      setSelectedCableId(null)
      setSelectedBundleId(null)
      setSelectedRackId(null)
      setSelectedGearId(null)
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not open that file.')
    }
  }

  const openCable = (id: string) => {
    setSelectedCableId(id)
    setTab('cables')
  }

  const openBundle = (id: string) => {
    setSelectedBundleId(id)
    setTab('bundles')
  }

  const openRack = (id: string) => {
    setSelectedRackId(id)
    setTab('racks')
  }

  const openSwitch = (id: string) => {
    setSelectedSwitchId(id)
    setTab('network')
  }

  // The Tails tab, on the tails that fit a cable type.
  const openTails = (typeId: string) => {
    setTailFits(typeId)
    setTab('tails')
  }

  // Steck rails and panels aren't on the Gear tab, so opening one goes to its rack.
  const openGear = (id: string) => {
    const built = [...show.gear, ...panelUnits(show)].find((g) => g.id === id && (g.steck || g.panel))
    if (built?.rackId) {
      openRack(built.rackId)
      return
    }
    if (built?.panel) {
      openCable(built.panel.cableId)
      return
    }
    setSelectedGearId(id)
    setTab('gear')
  }

  const bundleIssues = bundleLengthMismatchCount(show) + flagReversedCount(show)
  const tabs: { id: Tab; label: string; count?: number; flags?: number; flagTitle?: string }[] = [
    { id: 'cables', label: 'Cables', count: show.cables.length },
    {
      id: 'bundles',
      label: 'Bundles',
      count: show.bundles.length,
      flags: bundleIssues,
      flagTitle: `${plural(bundleIssues, 'bundle warning')}: lengths that don't match, or ends flagged opposite the rest`,
    },
    {
      id: 'racks',
      label: 'Racks',
      count: show.racks.length,
      flags: patches.rackIssues,
      flagTitle: `${plural(patches.rackIssues, 'rack warning')}: a steck quarter that's over or has different names on its two sides, a tail too big for its rail, or two cables on one panel connector`,
    },
    {
      id: 'gear',
      label: 'Gear',
      count: show.gear.filter((g) => !g.steck).length,
      flags: patches.issues,
      flagTitle: `${plural(patches.issues, 'patch warning')}: ports a model doesn't list, or two cables on one port`,
    },
    { id: 'network', label: 'Network', count: switchesOf(show).length },
    { id: 'checks', label: 'Checklists' },
    { id: 'print', label: 'Print' },
    { id: 'types', label: 'Cable Types', count: show.cableTypes.length - tailsIn(show).length },
    { id: 'tails', label: 'Tails', count: tailsIn(show).length },
  ]

  // What's open on this tab, for the bar along the bottom.
  const selectedName = (): string | null => {
    const named = (list: { id: string; name: string }[], id: string | null, what: string) => {
      const item = list.find((x) => x.id === id)
      return item ? item.name.trim() || `Unnamed ${what}` : null
    }
    if (tab === 'cables') return named(show.cables, selectedCableId, 'cable')
    if (tab === 'bundles') return named(show.bundles, selectedBundleId, 'bundle')
    if (tab === 'racks') return named(show.racks, selectedRackId, 'rack')
    const unit = show.gear.find((g) => g.id === (tab === 'gear' ? selectedGearId : tab === 'network' ? selectedSwitchId : null))
    return unit ? gearLabel(unit) : null
  }

  return (
    <div className="app">
      {winamp && <AmpTitleBar />}
      {pixel && <PixelHud show={show} tab={tab} />}
      <header className="topbar">
        <div className="brand">
          <span>Proto Database</span>
          <button className="alpha-tag" onClick={() => setHelp('alpha')} title="Known bug: inactivity can delete your show. How to save, load and share">
            Alpha
          </button>
          {soft && <span className="tagline">Theatre sound / cable inventory</span>}
        </div>
        {show.info.logo && (
          <button className="topbar-logo" onClick={() => setTab('setup')} title="Show setup">
            <img src={show.info.logo} alt={`${show.name} logo`} />
          </button>
        )}
        <label className="bar-field">
          <span>Show</span>
          <input
            className="show-name"
            aria-label="Show name"
            value={show.name}
            onChange={(e) => update((s) => ({ ...s, name: e.target.value }))}
          />
        </label>
        {/* Where the other two have their display. */}
        {soft && (
          <label className="bar-field">
            <span>Venue</span>
            <input
              value={show.info.venue}
              onChange={(e) => update((s) => ({ ...s, info: { ...s.info, venue: e.target.value } }))}
            />
          </label>
        )}
        {((winamp && !soft) || pixel) && <AmpDisplay show={show} />}
        <div className="file-actions">
          <button
            className="icon-btn"
            onClick={undo}
            disabled={history.past.length === 0}
            title="Undo (⌘Z)"
            aria-label="Undo"
          >
            ↶
          </button>
          <button
            className="icon-btn"
            onClick={redo}
            disabled={history.future.length === 0}
            title="Redo (⇧⌘Z)"
            aria-label="Redo"
          >
            ↷
          </button>
          <button
            className="skin-toggle"
            aria-pressed={winamp}
            aria-label="Winamp skin"
            title={NEXT_AMP[skin].title}
            onClick={() => setSkin((s) => NEXT_AMP[s].skin)}
          >
            ⚡
          </button>
          <button
            className={tab === 'setup' ? 'setup-btn active' : 'setup-btn'}
            aria-current={tab === 'setup' ? 'page' : undefined}
            onClick={() => setTab('setup')}
          >
            Show Setup
          </button>
          <FileMenu onSave={saveShow} onOpen={openShow} onNew={startNewShow} />
          <button
            className="icon-btn help-btn"
            onClick={() => setHelp('tips')}
            title="Tips and shortcuts (?)"
            aria-label="Tips and shortcuts"
          >
            ?
          </button>
        </div>
      </header>

      {!kept && (
        <div className="alpha-banner" role="alert">
          <span>
            ⚠ <strong>This browser isn't saving your changes.</strong> Its storage is full or blocked, so anything new is
            lost when you close this page. Save a file now.
          </span>
          <button className="primary" onClick={saveShow}>
            Save file
          </button>
        </div>
      )}

      {alphaBanner && (
        <div className="alpha-banner" role="note">
          <span>
            ⚠ <strong>Alpha: inactivity can delete your show.</strong> Shows are stored in your browser's site data, which
            browsers clear on their own (Safari after 7 days). Save a file every time you stop working.
          </span>
          <button className="primary" onClick={() => setHelp('alpha')}>
            How to save, load and share
          </button>
          <button
            onClick={() => {
              setAlphaBanner(false)
              try {
                localStorage.setItem(ALPHA_KEY, '1')
              } catch {
                // Storage blocked: it'll be back next time.
              }
            }}
          >
            Got it
          </button>
        </div>
      )}

      <nav className="tabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            className={tab === t.id ? 'tab active' : 'tab'}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.count != null && <span className="count">{t.count}</span>}
            {!!t.flags && (
              <span className="count flagged" title={t.flagTitle}>
                ⚠ {t.flags}
              </span>
            )}
          </button>
        ))}
      </nav>

      <main className="content">
        {tab === 'setup' && <ShowSetupView show={show} update={update} />}
        {tab === 'cables' && (
          <CablesView
            show={show}
            update={update}
            selectedId={selectedCableId}
            onSelect={setSelectedCableId}
            onOpenBundle={openBundle}
            onOpenRack={openRack}
            onOpenGear={openGear}
            onOpenTails={openTails}
            patches={patches}
          />
        )}
        {tab === 'racks' && (
          <RacksView
            show={show}
            update={update}
            selectedId={selectedRackId}
            onSelect={setSelectedRackId}
            onOpenCable={openCable}
            onOpenGear={openGear}
            onOpenPrint={() => openPrint('rack-drawings')}
          />
        )}
        {tab === 'gear' && (
          <GearView
            show={show}
            patches={patches}
            update={update}
            selectedId={selectedGearId}
            onSelect={setSelectedGearId}
            onOpenCable={openCable}
            onOpenRack={openRack}
            onOpenSwitch={openSwitch}
            onOpenPrint={() => openPrint('gear-list')}
          />
        )}
        {tab === 'network' && (
          <NetworkView
            show={show}
            patches={patches}
            update={update}
            selectedId={selectedSwitchId}
            onSelect={setSelectedSwitchId}
            onOpenGear={openGear}
            onPrint={(id) => {
              pickSwitchLabel(id)
              openPrint('switch-labels')
            }}
          />
        )}
        {tab === 'bundles' && (
          <BundlesView
            show={show}
            update={update}
            selectedId={selectedBundleId}
            onSelect={setSelectedBundleId}
            onOpenCable={openCable}
            onOpenPrint={() => openPrint('bundle-sheets')}
          />
        )}
        {tab === 'checks' && (
          <ChecklistsView show={show} update={update} onOpenPrint={() => openPrint('checklists')} />
        )}
        {tab === 'print' && (
          <PrintView
            show={show}
            patches={patches}
            update={update}
            doc={printDoc}
            onDoc={setPrintDoc}
            onOpenBundle={openBundle}
            onOpenGear={openGear}
          />
        )}
        {tab === 'types' && <CableTypesView show={show} update={update} onOpenTails={openTails} />}
        {tab === 'tails' && <TailsView show={show} update={update} fits={tailFits} onFits={setTailFits} />}
      </main>

      <Suggestions show={show} patches={patches} />

      {help && <HelpDialog key={help} show={help} onClose={() => setHelp(null)} />}
      {unreadable !== null && <UnreadableDialog onSave={saveShow} onOpen={openShow} onNew={startNewShow} />}

      <StatusBar selected={selectedName()} showName={show.name}>
        {/* The 8-bit skin's switch: a mushroom, tucked away in the corner. */}
        <button
          className="mushroom-toggle"
          aria-pressed={pixel}
          aria-label="8-bit skin"
          title={pixel ? 'Back to the classic skin' : '8-bit skin (looks only, nothing else changes)'}
          onClick={() => setSkin((s) => (s === 'pixel' ? 'default' : 'pixel'))}
        >
          <MushroomIcon />
        </button>
      </StatusBar>
    </div>
  )
}
