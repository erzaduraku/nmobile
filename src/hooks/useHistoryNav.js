import { useEffect, useRef } from 'react'

// Browser/phone Back support without a router. Every in-app "level" is one history entry
// ({ nm: depth }, same URL): nav depth (home 0, Postimet/Cilësime 1, editor 1 + step index) plus one
// per open modal. Components only declare the depth they want; this module pushes entries to reach it
// (or history.go() back down) and turns an unsolicited Back (popstate) into: close open modals first,
// then lower the nav depth through the callback given to useHistoryNav.
const nav = { depth: 0, onPop: null }
const modals = [] // open modals, oldest first; each { close }
let cur = 0,
  installed = false,
  queued = false

const target = () => nav.depth + modals.length

function sync() {
  queued = false
  const t = target()
  while (cur < t) history.pushState({ nm: ++cur }, '')
  if (cur > t) {
    const n = cur - t
    cur = t
    history.go(-n)
  }
}
// effects of one render commit are applied together (consecutive history.go calls would not add up)
function schedule() {
  install()
  if (!queued) {
    queued = true
    queueMicrotask(sync)
  }
}

function onPopState(e) {
  const d = e.state?.nm ?? 0,
    t = target()
  cur = d
  if (d === t) return // arrived where we were heading (our own history.go)
  if (d > t) {
    cur = t
    history.go(t - d)
    return
  } // Forward onto an entry the UI is no longer at
  while (modals.length && target() > d) modals.pop().close() // Back: modals close first…
  if (nav.depth > d) {
    nav.depth = d
    nav.onPop?.(d)
  } // …then the screen / step goes up a level
}

function install() {
  if (installed) return
  installed = true
  // after a reload the entry may still carry an old depth; the app starts at the matching level, so restart the count
  if (history.state?.nm) history.replaceState({ nm: 0 }, '')
  cur = 0
  window.addEventListener('popstate', onPopState)
}

// Declare the current nav depth. onPop(newDepth) is called when the user presses Back to a lower one.
export function useHistoryNav(depth, onPop) {
  const cb = useRef(onPop)
  cb.current = onPop
  useEffect(() => {
    nav.depth = depth
    nav.onPop = (d) => cb.current(d)
    schedule()
  }, [depth])
}

// Call inside a modal/lightbox component (it is mounted only while open): Back closes it via onClose.
export function useModalBack(onClose) {
  const cb = useRef(onClose)
  cb.current = onClose
  useEffect(() => {
    const layer = { close: () => cb.current() }
    modals.push(layer)
    schedule()
    return () => {
      const i = modals.indexOf(layer)
      if (i >= 0) modals.splice(i, 1)
      schedule()
    }
  }, [])
}

export function resetHistoryNav() {
  // tests only
  window.removeEventListener('popstate', onPopState)
  nav.depth = 0
  nav.onPop = null
  modals.length = 0
  cur = 0
  installed = false
  queued = false
}
