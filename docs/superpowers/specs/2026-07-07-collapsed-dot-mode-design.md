# Collapsed Dot Mode Design

**Goal:** Keep Sitcord's window always visible as a tiny colored dot when parked, so Steam Big Picture's Resume button always has a target to switch to.

**Problem:** Steam Big Picture "Resume" beeps and refuses to switch to Sitcord when the window is hidden or minimized — it needs a visible window. The dot stays on screen so Resume always works.

---

## Behavior

LB+R3 (the existing park chord) collapses the window to a 52×52 dot and expands it back. Clicking the dot also expands. While collapsed, the gamepad loop keeps running (backgroundThrottling is already off) but all input except LB+R3 is suppressed, same as the existing parked guard.

The dot is a solid-colored square — the color signals connection status at a glance:

| Status | Color |
|---|---|
| connected | green (`#23a559`) |
| connecting | amber (`#f0b232`) |
| disconnected | dark gray (`#4e5058`) |

No text, icons, or chrome — just the color.

## Setting

A new **"When parked"** section in the Settings drawer (below Controls) lets the user choose:

- **Collapse to dot** (default) — window shrinks to the 52px status dot; Steam Resume works
- **Minimize** — minimizes to the Dock/taskbar (current behavior); shows a tip: *"Bind Ctrl+Shift+\` in Steam Input to restore with the controller"*

Stored in `localStorage` under the key `parkMode` (`'dot'` | `'minimize'`). Default is `'dot'`.

The existing global hotkey (Ctrl+Shift+\`) is unchanged — it always hides/shows the full window regardless of `parkMode`.

## Architecture

### IPC (shared/ipc.ts)

Two new channels:

```ts
WINDOW_COLLAPSE_TOGGLE: 'window:collapseToggle'  // invoke: renderer → main
WINDOW_COLLAPSED: 'window:collapsed'              // push: main → renderer, boolean
```

### Main process (src/main/index.ts)

New module-level state:

```ts
let windowCollapsed = false
let savedSize: { width: number; height: number } | null = null
```

New `collapseToDot(win)` and `expandFromDot(win)` helpers:

- **collapseToDot:** save `{ width: win.getSize()[0], height: win.getSize()[1] }` to `savedSize`, call `win.setSize(DOT_SIZE, DOT_SIZE)`, set `windowCollapsed = true`, push `WINDOW_COLLAPSED: true`
- **expandFromDot:** call `win.setSize(savedSize.width ?? DEFAULT_WIDTH, savedSize.height ?? DEFAULT_HEIGHT)`, set `windowCollapsed = false`, push `WINDOW_COLLAPSED: false`

`DOT_SIZE = 52` (constant).

**`showWindow()` modified:** if `windowCollapsed`, call `expandFromDot(win)` first, then proceed with the existing restore → show → focus sequence. This makes Steam Resume expand the dot automatically.

**New IPC handler** for `WINDOW_COLLAPSE_TOGGLE`: toggle between `collapseToDot` and `expandFromDot`.

### Preload (src/preload/index.ts)

```ts
collapseToggle(): Promise<void> {
  return ipcRenderer.invoke(IPC.WINDOW_COLLAPSE_TOGGLE)
},
onWindowCollapsed(callback: (collapsed: boolean) => void): void {
  ipcRenderer.on(IPC.WINDOW_COLLAPSED, (_event, collapsed: boolean) => callback(collapsed))
},
```

### Renderer (src/renderer/main.ts)

**New state:** `let windowCollapsed = false`

**New IPC listener:**
```ts
window.api.onWindowCollapsed((collapsed) => {
  windowCollapsed = collapsed
  render()
})
```

**`handleAction` guard** — add `windowCollapsed` to the parked check:
```ts
if (
  (document.visibilityState === 'hidden' || windowParked || windowCollapsed) &&
  action.type !== 'toggleVisibility' &&
  action.type !== 'minimize'
)
  return
```

**`minimize` action routing** — check `parkMode` setting:
```ts
case 'minimize':
  if (loadParkMode() === 'dot') void window.api.collapseToggle().catch(() => {})
  else void window.api.minimize().catch(() => {})
  break
```

**`render()`** — if `windowCollapsed`, render dot view instead of full UI:
```ts
if (windowCollapsed) {
  renderDot()
  return
}
```

**`renderDot()`** — replaces the `#app` contents with a single full-viewport div:

```ts
function renderDot(): void {
  const app = document.getElementById('app')
  if (!app) return
  app.innerHTML = ''
  const dot = document.createElement('div')
  dot.className = `dot dot--${state.status}`
  dot.addEventListener('click', () => void window.api.collapseToggle().catch(() => {}))
  app.appendChild(dot)
}
```

CSS:
```css
.dot {
  width: 100vw;
  height: 100vh;
  cursor: pointer;
  border-radius: 8px;
}
.dot--connected    { background: #23a559; }
.dot--connecting   { background: #f0b232; }
.dot--disconnected { background: #4e5058; }
```

### Settings drawer (src/renderer/main.ts — renderHelpDrawer)

Add a "When parked" section below the Controls list:

```
When parked
  ● Collapse to dot   (parkMode === 'dot')
  ○ Minimize          (parkMode === 'minimize')
  [tip shown only when Minimize is selected]
  "Bind Ctrl+Shift+` in Steam Input to restore with the controller"
```

`loadParkMode()` reads `localStorage.getItem('parkMode') ?? 'dot'`.
`saveParkMode(mode)` writes to `localStorage.setItem('parkMode', mode)`.

Changing the radio immediately saves and re-renders the drawer (no full render needed — just rebuild the setting section).

## Out of scope

- Dot transparency or hover-reveal of status text
- Per-monitor position snapping of the dot
- Persisting `parkMode` to `electron-store` (renderer localStorage is sufficient; same pattern as `uiScale` and `collapsedGuilds`)
- Changing the behavior of Ctrl+Shift+\` (global hotkey stays hide/show)
