# Collapsed Dot Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the "minimize to Dock" park behavior with a 52×52 always-visible status dot so Steam Big Picture's Resume button always finds a window to switch to.

**Architecture:** Two new IPC channels let the renderer ask the main process to collapse/expand the window. The main process resizes the `BrowserWindow` (saving and restoring dimensions), and pushes a `WINDOW_COLLAPSED` boolean so the renderer knows whether to draw the full UI or the status dot. A `parkMode` localStorage setting lets the user choose between dot and legacy Dock-minimize; the Settings drawer exposes that toggle.

**Tech Stack:** Electron (BrowserWindow resize API), TypeScript, vanilla DOM, `localStorage` (same pattern as `uiScale` and `collapsedGuilds`).

## Global Constraints

- Dot size: exactly `52` px × `52` px.
- Dot colors: connected `#23a559`, connecting `#f0b232`, disconnected `#4e5058`.
- Setting key: `'parkMode'`; values: `'dot'` (default) or `'minimize'`.
- `parkMode` lives in `localStorage`, not `electron-store` — same pattern as `uiScale`.
- Global hotkey Ctrl+Shift+` is unchanged: always hides/shows the full window regardless of `parkMode`.
- No new npm dependencies.
- All TypeScript must compile with `npx tsc --noEmit` before each commit.
- Existing tests must stay green: `npx vitest run`.

---

### Task 1: IPC channels + preload

Add the two new channels to the shared constants and wire them into the preload bridge. Nothing in main or renderer touches them yet — this task just establishes the contract both sides will use.

**Files:**
- Modify: `src/shared/ipc.ts`
- Modify: `src/preload/index.ts`

**Interfaces:**
- Produces:
  - `IPC.WINDOW_COLLAPSE_TOGGLE = 'window:collapseToggle'` — invoke channel; renderer calls, main toggles.
  - `IPC.WINDOW_COLLAPSED = 'window:collapsed'` — push channel; main sends `boolean` to renderer.
  - `window.api.collapseToggle(): Promise<void>`
  - `window.api.onWindowCollapsed(callback: (collapsed: boolean) => void): void`

- [ ] **Step 1: Add the two IPC constants to `src/shared/ipc.ts`**

Open `src/shared/ipc.ts`. The `IPC` const already ends with `WINDOW_PARKED: 'window:parked'`. Add the two new entries immediately after it:

```ts
export const IPC = {
  // ... existing entries unchanged ...
  WINDOW_PARKED: 'window:parked',
  // Collapse/expand the window to/from the 52px status dot.
  WINDOW_COLLAPSE_TOGGLE: 'window:collapseToggle',
  // Pushed by main after each collapse/expand: true = dot, false = full UI.
  WINDOW_COLLAPSED: 'window:collapsed'
} as const
```

- [ ] **Step 2: Add the two preload methods to `src/preload/index.ts`**

The `api` object already has `onWindowParked`. Add `collapseToggle` and `onWindowCollapsed` immediately after it:

```ts
  onWindowParked(callback: (parked: boolean) => void): void {
    ipcRenderer.on(IPC.WINDOW_PARKED, (_event, parked: boolean) => callback(parked))
  },
  collapseToggle(): Promise<void> {
    return ipcRenderer.invoke(IPC.WINDOW_COLLAPSE_TOGGLE)
  },
  onWindowCollapsed(callback: (collapsed: boolean) => void): void {
    ipcRenderer.on(IPC.WINDOW_COLLAPSED, (_event, collapsed: boolean) => callback(collapsed))
  },
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
npx tsc --noEmit
```

Expected: zero errors. (`window.api.collapseToggle` and `window.api.onWindowCollapsed` are now typed on `window.api` automatically via `typeof api`.)

- [ ] **Step 4: Run existing tests**

```bash
npx vitest run
```

Expected: all existing tests pass (no logic changed).

- [ ] **Step 5: Commit**

```bash
git add src/shared/ipc.ts src/preload/index.ts
git commit -m "feat: add window collapse/expand IPC channels"
```

---

### Task 2: Main process — collapse/expand window

Wire up the actual window-resize behavior. The main process tracks collapsed state, saves/restores window dimensions, and modifies `showWindow` so Steam Big Picture's Resume automatically expands the dot.

**Files:**
- Modify: `src/main/index.ts`

**Interfaces:**
- Consumes: `IPC.WINDOW_COLLAPSE_TOGGLE`, `IPC.WINDOW_COLLAPSED` from Task 1.
- Produces: `collapseToDot(win)` and `expandFromDot(win)` helpers (internal); modified `showWindow` that expands before focusing; new `ipcMain.handle` for `WINDOW_COLLAPSE_TOGGLE`.

- [ ] **Step 1: Add the `DOT_SIZE` constant near the other window constants**

`src/main/index.ts` already has `DEFAULT_WIDTH = 460`, `DEFAULT_HEIGHT = 760`, `EDGE_MARGIN = 16`. Add `DOT_SIZE` alongside them:

```ts
const DEFAULT_WIDTH = 460
const DEFAULT_HEIGHT = 760
const EDGE_MARGIN = 16
const DOT_SIZE = 52
```

- [ ] **Step 2: Add module-level collapse state alongside the other module-level vars**

The file already has `let mainWindow`, `let appStore`, `let discordService`, etc. Add two more in that same block:

```ts
let mainWindow: BrowserWindow | null = null
let appStore: AppStore | null = null
let discordService: DiscordService | null = null
let lastState: AppState | null = null
let lastUpdateStatus: UpdateStatus | null = null
let lastErrorReport: ErrorReport | null = null
// Collapse-to-dot state: true while the window is in its 52px dot form.
let windowCollapsed = false
// Full dimensions saved when collapsing so they can be restored exactly.
let savedWindowSize: { width: number; height: number } | null = null
```

- [ ] **Step 3: Add `collapseToDot` and `expandFromDot` helpers**

Place these immediately after `toggleMinimize` (which is already in the file):

```ts
function collapseToDot(win: BrowserWindow): void {
  const [width, height] = win.getSize()
  savedWindowSize = { width, height }
  win.setSize(DOT_SIZE, DOT_SIZE)
  windowCollapsed = true
  if (!win.isDestroyed()) win.webContents.send(IPC.WINDOW_COLLAPSED, true)
}

function expandFromDot(win: BrowserWindow): void {
  const w = savedWindowSize?.width ?? DEFAULT_WIDTH
  const h = savedWindowSize?.height ?? DEFAULT_HEIGHT
  win.setSize(w, h)
  savedWindowSize = null
  windowCollapsed = false
  if (!win.isDestroyed()) win.webContents.send(IPC.WINDOW_COLLAPSED, false)
}
```

- [ ] **Step 4: Modify `showWindow` to expand first if the window is in dot form**

The current `showWindow` is:

```ts
function showWindow(window: BrowserWindow): void {
  if (window.isMinimized()) window.restore()
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  window.show()
  window.focus()
  window.setVisibleOnAllWorkspaces(false)
}
```

Replace it with:

```ts
function showWindow(window: BrowserWindow): void {
  if (windowCollapsed) expandFromDot(window)
  if (window.isMinimized()) window.restore()
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  window.show()
  window.focus()
  window.setVisibleOnAllWorkspaces(false)
}
```

- [ ] **Step 5: Add the `WINDOW_COLLAPSE_TOGGLE` IPC handler inside `startService`**

`startService` already has a block of `ipcMain.handle(...)` calls. Add the new handler alongside them:

```ts
ipcMain.handle(IPC.WINDOW_COLLAPSE_TOGGLE, () => {
  const win = ensureWindow()
  if (windowCollapsed) expandFromDot(win)
  else collapseToDot(win)
})
```

- [ ] **Step 6: Verify TypeScript compiles**

```bash
npx tsc --noEmit
```

Expected: zero errors.

- [ ] **Step 7: Smoke-test in the running app**

```bash
npm run dev
```

Open the Electron DevTools console (View → Toggle Developer Tools in the menu, or `Cmd+Option+I`), then run:

```js
window.api.collapseToggle()
```

Expected: the window shrinks to a 52×52 square. Run it again and the window restores to its previous size. (The renderer renders nothing useful yet — that's Task 3.)

- [ ] **Step 8: Commit**

```bash
git add src/main/index.ts
git commit -m "feat: collapse window to dot on park (main process)"
```

---

### Task 3: Renderer — dot view + collapsed guard + collapse trigger

Draw the status dot when collapsed, suppress gamepad input while collapsed, and route the `minimize` action to `collapseToggle` (dot is the only park mode at this stage; Task 4 adds the setting to switch back to legacy Dock-minimize).

**Files:**
- Modify: `src/renderer/main.ts`
- Modify: `src/renderer/styles.css`

**Interfaces:**
- Consumes: `window.api.collapseToggle()`, `window.api.onWindowCollapsed(cb)` from Task 1; `IPC.WINDOW_COLLAPSED` push from Task 2.
- Produces: `windowCollapsed` renderer state; `renderDot()` function; updated `render()`, `handleAction`, and all `minimize` action cases.

- [ ] **Step 1: Add `windowCollapsed` state variable near `windowParked`**

`src/renderer/main.ts` already has `let windowParked = false`. Add the new flag immediately after:

```ts
let windowParked = false
// True while the window is in its 52px dot form (main process sent WINDOW_COLLAPSED:true).
let windowCollapsed = false
```

- [ ] **Step 2: Add the `onWindowCollapsed` listener alongside `onWindowParked`**

Find this existing block near the bottom of the file:

```ts
window.api.onWindowParked((parked) => {
  windowParked = parked
})
```

Add immediately after:

```ts
window.api.onWindowCollapsed((collapsed) => {
  windowCollapsed = collapsed
  render()
})
```

- [ ] **Step 3: Add the `renderDot` function**

Add this function immediately before `render()`:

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

- [ ] **Step 4: Add the early-return guard at the top of `render()`**

`render()` currently starts with `clampSelection()`. Add the dot bail-out before it:

```ts
function render(): void {
  if (windowCollapsed) {
    renderDot()
    return
  }
  clampSelection()
  // ... rest of render() unchanged
```

- [ ] **Step 5: Update the `handleAction` parked guard to include `windowCollapsed`**

Find this existing guard near the top of `handleAction`:

```ts
  if (
    (document.visibilityState === 'hidden' || windowParked) &&
    action.type !== 'toggleVisibility' &&
    action.type !== 'minimize'
  )
    return
```

Replace with:

```ts
  if (
    (document.visibilityState === 'hidden' || windowParked || windowCollapsed) &&
    action.type !== 'toggleVisibility' &&
    action.type !== 'minimize'
  )
    return
```

- [ ] **Step 6: Route all three `minimize` cases to `collapseToggle`**

The `minimize` action appears in three `switch` blocks inside `handleAction`. Find and update all three:

**In the `reorderingGuildId` block:**
```ts
      case 'minimize':
        void window.api.collapseToggle().catch(() => {})
        return
```

**In the `isMenuMode()` block:**
```ts
      case 'minimize':
        void window.api.collapseToggle().catch(() => {})
        return
```

**In the main `switch` block:**
```ts
    case 'minimize':
      void window.api.collapseToggle().catch(() => {})
      break
```

- [ ] **Step 7: Add dot CSS to `src/renderer/styles.css`**

Append to the end of the file:

```css
/* Collapsed-dot mode: a 52×52 full-viewport block colored by connection status. */
.dot {
  width: 100vw;
  height: 100vh;
  cursor: pointer;
  border-radius: 8px;
}
.dot--connected { background: #23a559; }
.dot--connecting { background: #f0b232; }
.dot--disconnected { background: #4e5058; }
```

- [ ] **Step 8: Verify TypeScript compiles**

```bash
npx tsc --noEmit
```

Expected: zero errors.

- [ ] **Step 9: Run existing tests**

```bash
npx vitest run
```

Expected: all pass (no pure logic changed).

- [ ] **Step 10: Smoke-test the dot**

```bash
npm run dev
```

Trigger collapse via the controller LB+R3 chord, or in the DevTools console:

```js
window.api.collapseToggle()
```

Expected:
- Window shrinks to a small square.
- The square shows a green/amber/dark-gray block depending on Discord connection status.
- Clicking the square expands the window back to full size.
- While collapsed, pressing other controller buttons does nothing (gamepad guard active).
- Pressing LB+R3 again (or clicking the dot) restores the full UI.

- [ ] **Step 11: Commit**

```bash
git add src/renderer/main.ts src/renderer/styles.css
git commit -m "feat: render status dot and suppress input when collapsed"
```

---

### Task 4: Settings drawer — parkMode toggle

Add `loadParkMode`/`saveParkMode` helpers, branch the `minimize` action on the setting, and add a "When parked" section to the Settings drawer with a tip for Steam Input.

**Files:**
- Modify: `src/renderer/main.ts`
- Modify: `src/renderer/styles.css`

**Interfaces:**
- Consumes: `window.api.minimize()` (existing); `window.api.collapseToggle()` (Task 1); `loadParkMode()` (new, defined here).
- Produces: `loadParkMode(): 'dot' | 'minimize'`; `saveParkMode(mode)`.

- [ ] **Step 1: Add `loadParkMode` and `saveParkMode` near the other localStorage helpers**

`src/renderer/main.ts` already has `loadScale()`, `loadJsonArray()`, `loadCollapsed()`, etc. Add these two immediately after `loadScale`:

```ts
const PARK_MODE_KEY = 'parkMode'
type ParkMode = 'dot' | 'minimize'

function loadParkMode(): ParkMode {
  return localStorage.getItem(PARK_MODE_KEY) === 'minimize' ? 'minimize' : 'dot'
}

function saveParkMode(mode: ParkMode): void {
  localStorage.setItem(PARK_MODE_KEY, mode)
}
```

- [ ] **Step 2: Branch all three `minimize` cases on `loadParkMode()`**

Task 3 made all three call `collapseToggle()`. Now branch on the setting.

**In the `reorderingGuildId` block:**
```ts
      case 'minimize':
        if (loadParkMode() === 'dot') void window.api.collapseToggle().catch(() => {})
        else void window.api.minimize().catch(() => {})
        return
```

**In the `isMenuMode()` block:**
```ts
      case 'minimize':
        if (loadParkMode() === 'dot') void window.api.collapseToggle().catch(() => {})
        else void window.api.minimize().catch(() => {})
        return
```

**In the main `switch` block:**
```ts
    case 'minimize':
      if (loadParkMode() === 'dot') void window.api.collapseToggle().catch(() => {})
      else void window.api.minimize().catch(() => {})
      break
```

- [ ] **Step 3: Add the "When parked" section to `renderHelpDrawer`**

`renderHelpDrawer` already builds `section` ("Controls"), `listEl`, and appends them to `panel`. After `panel.appendChild(listEl)`, add:

```ts
  const parkSectionLabel = document.createElement('div')
  parkSectionLabel.className = 'help-section-label'
  parkSectionLabel.textContent = 'When parked'
  panel.appendChild(parkSectionLabel)

  const currentParkMode = loadParkMode()
  for (const opt of [
    { value: 'dot' as ParkMode, label: 'Collapse to dot' },
    { value: 'minimize' as ParkMode, label: 'Minimize' }
  ]) {
    const row = document.createElement('div')
    row.className = 'help-row'
    row.style.cursor = 'pointer'

    const icon = document.createElement('span')
    icon.className = 'legend-icon'
    icon.textContent = currentParkMode === opt.value ? '●' : '○'

    const label = document.createElement('span')
    label.className = 'help-label'
    label.textContent = opt.label

    row.append(icon, label)
    row.addEventListener('click', (e) => {
      e.stopPropagation()
      saveParkMode(opt.value)
      // Rebuild the drawer in place; renderHelpDrawer re-applies .open when helpOpen is true.
      document.querySelector('.help-backdrop')?.replaceWith(
        renderHelpDrawer(isMenuMode() ? 'menu' : 'channels')
      )
    })
    panel.appendChild(row)

    if (opt.value === 'minimize' && currentParkMode === 'minimize') {
      const tip = document.createElement('div')
      tip.className = 'help-tip'
      tip.textContent =
        'Bind Ctrl+Shift+` in Steam Input to restore with the controller'
      panel.appendChild(tip)
    }
  }
```

`●` is ● (filled circle), `○` is ○ (empty circle). ``` is the backtick.

- [ ] **Step 4: Add `.help-tip` CSS to `src/renderer/styles.css`**

Append after the `.dot` block added in Task 3:

```css
/* Tip line under the Minimize park-mode option. */
.help-tip {
  font-size: 0.55rem;
  color: var(--fg-muted);
  padding: 0.1rem 0.2rem 0.3rem 1.4rem;
  line-height: 1.4;
}
```

- [ ] **Step 5: Verify TypeScript compiles**

```bash
npx tsc --noEmit
```

Expected: zero errors.

- [ ] **Step 6: Run existing tests**

```bash
npx vitest run
```

Expected: all pass.

- [ ] **Step 7: Smoke-test the setting**

```bash
npm run dev
```

1. Open Settings (Select button / `h` key).
2. The "When parked" section appears below Controls with two options: ● Collapse to dot and ○ Minimize.
3. Click "Collapse to dot" — it's already selected (default). LB+R3 collapses to the green/amber/gray dot.
4. Click "Minimize" — it becomes ●, and the tip text appears below. LB+R3 now minimizes to the Dock (the original behavior).
5. Switching back to "Collapse to dot" removes the tip and restores dot behavior.

- [ ] **Step 8: Commit**

```bash
git add src/renderer/main.ts src/renderer/styles.css
git commit -m "feat: add park mode setting to settings drawer"
```
