# Gamepad UX improvements — design

Date: 2026-07-07
Status: design approved

## Context

First user feedback from in-game testing surfaced three issues:

1. **Button bleed while parked** — gamepad actions fire through to Sitcord even when its window is hidden/minimized, so hitting B in-game disconnects the user from voice chat.
2. **Volume chord hint unclear** — the legend shows `LB ◀▶` (space-separated), which doesn't communicate that LB must be *held* while pressing the d-pad. The user kept tapping LB/RB alone.
3. **No collapse-all shortcut** — with a large server list, finding a specific channel requires collapsing groups one at a time.

## Change 1: Visibility gate (bug fix)

### Root cause

`backgroundThrottling: false` keeps the `requestAnimationFrame` loop alive so the LB+R3 show/hide chord can bring the window back while it's parked. However `handleAction` in `src/renderer/main.ts` has no awareness of whether the window is actually visible, so every other mapped button (B=disconnect, X=mute, Y=deafen, etc.) also fires.

### Fix

Add a guard at the very top of `handleAction`, before any existing modal checks:

```ts
if (document.visibilityState === 'hidden' &&
    action.type !== 'toggleVisibility' &&
    action.type !== 'minimize') return
```

`document.visibilityState` is `'hidden'` for both `window.hide()` (the toggle-visibility path) and `window.minimize()` in Electron. The two exempted action types fire so the user can summon the window back from either state. Everything else — disconnect, mute, join, favorite, zoom, nav — is suppressed.

### Testing

Manual smoke test only (DOM-bound): join a voice channel, hide with LB+R3, press B in-game — must not disconnect. LB+R3 again — window must return.

## Change 2: Volume chord hint

### Problem

Legend and volume-bar hints show `LB ◀▶` (space between bumper and arrows), which reads as "LB then arrows" rather than "hold LB while pressing arrows". The existing Show/Hide entry already uses `+` (`LB+R3`) to indicate a simultaneous chord.

### Fix

Two locations:

**`src/renderer/controller-profile.ts` — `buildLegend`:**

```ts
// Before
{ icon: `${g.lb} ◀▶`, label: 'Mic volume' },
{ icon: `${g.rb} ◀▶`, label: 'Discord volume' },

// After
{ icon: `${g.lb}+◀▶`, label: 'Mic volume' },
{ icon: `${g.rb}+◀▶`, label: 'Discord volume' },
```

**`src/renderer/main.ts` — `renderVolumeBar`:**

```ts
// Before
bar.appendChild(volumeControl('input', `${g.lb} ◀▶`, state.inputVolume))
bar.appendChild(volumeControl('output', `${g.rb} ◀▶`, state.outputVolume))

// After
bar.appendChild(volumeControl('input', `${g.lb}+◀▶`, state.inputVolume))
bar.appendChild(volumeControl('output', `${g.rb}+◀▶`, state.outputVolume))
```

### Testing

Extend the existing `buildLegend` unit tests to assert `+◀▶` is present in the volume entries' `icon` fields.

## Change 3: Collapse/expand all (LT + RT chord)

### New action

Add `{ type: 'toggleCollapseAll' }` to the `InputAction` union in `src/renderer/gamepad.ts`.

### Gamepad mapping

Detect LT and RT pressed simultaneously in the `poll()` loop, using the same chord-detection pattern as the LB+R3 window chord:

```ts
const collapseChord = pressed(gamepad, BUTTON_LEFT_TRIGGER) && pressed(gamepad, BUTTON_RIGHT_TRIGGER)
const collapseChordKey = `${gamepad.index}:collapseChord`
if (collapseChord && !wasPressed.get(collapseChordKey)) onAction({ type: 'toggleCollapseAll' })
wasPressed.set(collapseChordKey, collapseChord)
```

When the chord fires, the individual LT/RT actions (zoom out/in) do NOT fire — the chord key supersedes them. Implement by checking the chord first and marking individual trigger press-state consumed:

```ts
// Before the individual fireOnPress for LT and RT:
const collapseChord = pressed(gamepad, BUTTON_LEFT_TRIGGER) && pressed(gamepad, BUTTON_RIGHT_TRIGGER)
const collapseChordKey = `${gamepad.index}:collapseChord`
if (collapseChord && !wasPressed.get(collapseChordKey)) onAction({ type: 'toggleCollapseAll' })
wasPressed.set(collapseChordKey, collapseChord)
// Only fire individual zoom if this is NOT a chord frame
if (!collapseChord) {
  fireOnPress(gamepad, BUTTON_LEFT_TRIGGER, { type: 'zoom', direction: 'out' })
  fireOnPress(gamepad, BUTTON_RIGHT_TRIGGER, { type: 'zoom', direction: 'in' })
}
```

### Keyboard equivalent

Add `c: { type: 'toggleCollapseAll' }` to `KEY_ACTIONS` in `src/renderer/gamepad.ts`.

### Renderer handler

In `handleAction` (`src/renderer/main.ts`), add a `toggleCollapseAll` case in the channels-mode block only (no-op in menu mode, where there are no groups):

**Toggle logic:** if any guild is currently expanded (i.e. `collapsed` does not contain its id), collapse all groups. If all guilds are already collapsed, expand all (clear `collapsed`). Save to localStorage and re-render.

```ts
case 'toggleCollapseAll': {
  const allGuildIds = state.groups.map((g) => g.guildId)
  const allCollapsed = allGuildIds.every((id) => collapsed.has(id))
  if (allCollapsed) {
    allGuildIds.forEach((id) => collapsed.delete(id))
  } else {
    allGuildIds.forEach((id) => collapsed.add(id))
  }
  saveJson(COLLAPSED_STORAGE_KEY, [...collapsed])
  render()
  break
}
```

This case also fires in the reorder-mode block (at the top of `handleAction`) — reorder mode should fall through to the default suppression (`return`) for unrecognised actions, so `toggleCollapseAll` is already a no-op there by the existing `default: return`.

### Legend

Add to `buildLegend` channels mode:

```ts
{ icon: `${g.lt}+${g.rt}`, label: 'Collapse all' },
```

Place it after the zoom entry (which already shows `LT/RT` individually).

### Testing

Pure unit test: given a list of group ids and a `collapsed` Set, assert:
- When any group is expanded → toggling sets all ids in `collapsed`
- When all groups collapsed → toggling clears `collapsed`

Extract the toggle logic into a pure helper `toggleCollapseAll(guildIds: string[], collapsed: Set<string>): Set<string>` in a new file `src/renderer/collapse.ts` so it can be tested without DOM.

## Out of scope

- Controller-type-specific chord variants (LT+RT naming differs by controller — show whatever `g.lt`/`g.rt` resolves to, same as zoom entries already do)
- Persisting collapse state on a per-session vs permanent basis (unchanged from current behaviour: persisted to localStorage)
- Any other gamepad bindings or UX changes not listed above
