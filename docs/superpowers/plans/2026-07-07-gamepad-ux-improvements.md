# Gamepad UX Improvements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix button-bleed while the window is parked, clarify the volume chord legend hint, and add an LT+RT chord to collapse/expand all server groups at once.

**Architecture:** Three independent changes, one commit each. The visibility gate is a single guard line at the top of `handleAction`. The chord hint is a string change in two places with a test update. The collapse-all adds a pure helper (TDD), wires it into the gamepad loop and keyboard map, handles it in `handleAction`, and adds a legend entry.

**Tech Stack:** TypeScript, Electron renderer, Vitest, Gamepad API, `document.visibilityState`

## Global Constraints

- TypeScript strict mode — no `any`, no unchecked index access on buttons arrays (use `?.` or the existing `pressed()` helper)
- No semicolons, single quotes, 2-space indent (Prettier is enforced)
- Pure functions (no `Date.now()`, `Math.random()`, side effects) belong in dedicated files under `src/renderer/`; side-effecting wrappers live in `main.ts`
- TDD for all new pure logic: failing test → confirm fail → implement → confirm pass → commit
- Test command: `npx vitest run` (full suite) or `npx vitest run src/renderer/<file>.test.ts` for a single file
- The `collapsed` set in `main.ts` is `const` and module-scoped — mutate it in place (`.clear()` + repopulate) rather than reassigning
- Branch: `feat/voice-ui-v1` (already checked out)

---

### Task 1: Visibility gate (bug fix)

**Files:**
- Modify: `src/renderer/main.ts` — add guard at the very top of `handleAction`

**Interfaces:**
- Consumes: `document.visibilityState` (DOM API — `'hidden'` when the window is hidden or minimized in Electron)
- Produces: `handleAction` now no-ops for any action except `toggleVisibility` and `minimize` while the window is parked

No new unit test is possible here: `document.visibilityState` is DOM-bound and the test suite runs without a real document. The spec mandates manual smoke-test only. Run the full suite after the change to confirm nothing regresses.

- [ ] **Step 1: Add the visibility guard at the top of `handleAction`**

  Open `src/renderer/main.ts`. The `handleAction` function starts at line 851. Replace:

  ```ts
  function handleAction(action: InputAction): void {
    // The error drawer is the top modal layer: while open, A submits the report,
    // B/Esc dismisses, and everything else is swallowed.
    if (errorOpen) {
  ```

  with:

  ```ts
  function handleAction(action: InputAction): void {
    // Suppress all actions except the window-summon chords while the window is
    // parked. The rAF loop keeps running (backgroundThrottling: false) so the
    // chord can bring the window back, but every other gamepad button must be
    // ignored — otherwise B in-game disconnects voice while the window is hidden.
    if (
      document.visibilityState === 'hidden' &&
      action.type !== 'toggleVisibility' &&
      action.type !== 'minimize'
    )
      return

    // The error drawer is the top modal layer: while open, A submits the report,
    // B/Esc dismisses, and everything else is swallowed.
    if (errorOpen) {
  ```

- [ ] **Step 2: Run the full test suite to confirm no regressions**

  ```bash
  npx vitest run
  ```

  Expected: all tests pass (the guard is unreachable from unit tests — no test calls `handleAction` with `document.visibilityState === 'hidden'`).

- [ ] **Step 3: Manual smoke test**

  1. `npm run dev`
  2. Join a voice channel.
  3. Hide the window with LB+R3 (or the global hotkey).
  4. Press B on the gamepad — must NOT disconnect from voice.
  5. Bring the window back with LB+R3 — must work.
  6. Press B — must disconnect (window visible).

- [ ] **Step 4: Commit**

  ```bash
  git add src/renderer/main.ts
  git commit -m "fix: suppress gamepad actions while window is hidden"
  ```

---

### Task 2: Volume chord hint — space → plus

**Files:**
- Modify: `src/renderer/controller-profile.test.ts` — update icon assertions for Mic/Discord volume
- Modify: `src/renderer/controller-profile.ts` — change `${g.lb} ◀▶` → `${g.lb}+◀▶` and `${g.rb} ◀▶` → `${g.rb}+◀▶` in `buildLegend`
- Modify: `src/renderer/main.ts` — same change in `renderVolumeBar`

**Interfaces:**
- No new exports — this is a pure string change in the legend/hint copy

- [ ] **Step 1: Write the failing tests**

  In `src/renderer/controller-profile.test.ts`, find the `buildLegend` describe block. Lines 68–69 currently read:

  ```ts
    expect(entries.find((e) => e.label === 'Mic volume')?.icon).toBe('LB ◀▶')
    expect(entries.find((e) => e.label === 'Discord volume')?.icon).toBe('RB ◀▶')
  ```

  Change them to:

  ```ts
    expect(entries.find((e) => e.label === 'Mic volume')?.icon).toBe('LB+◀▶')
    expect(entries.find((e) => e.label === 'Discord volume')?.icon).toBe('RB+◀▶')
  ```

- [ ] **Step 2: Run the test to confirm it fails**

  ```bash
  npx vitest run src/renderer/controller-profile.test.ts
  ```

  Expected: 1 test fails with `expected 'LB ◀▶' to be 'LB+◀▶'`.

- [ ] **Step 3: Fix `buildLegend` in `controller-profile.ts`**

  In `src/renderer/controller-profile.ts`, `buildLegend` currently returns a channels array that includes (lines 101–102):

  ```ts
      { icon: `${g.lb} ◀▶`, label: 'Mic volume' },
      { icon: `${g.rb} ◀▶`, label: 'Discord volume' },
  ```

  Replace both entries:

  ```ts
      { icon: `${g.lb}+◀▶`, label: 'Mic volume' },
      { icon: `${g.rb}+◀▶`, label: 'Discord volume' },
  ```

- [ ] **Step 4: Fix `renderVolumeBar` in `main.ts`**

  In `src/renderer/main.ts`, `renderVolumeBar` (around line 525–526) currently reads:

  ```ts
    bar.appendChild(volumeControl('input', `${g.lb} ◀▶`, state.inputVolume))
    bar.appendChild(volumeControl('output', `${g.rb} ◀▶`, state.outputVolume))
  ```

  Replace:

  ```ts
    bar.appendChild(volumeControl('input', `${g.lb}+◀▶`, state.inputVolume))
    bar.appendChild(volumeControl('output', `${g.rb}+◀▶`, state.outputVolume))
  ```

- [ ] **Step 5: Run the tests to confirm they pass**

  ```bash
  npx vitest run src/renderer/controller-profile.test.ts
  ```

  Expected: all tests pass.

- [ ] **Step 6: Run the full suite**

  ```bash
  npx vitest run
  ```

  Expected: all tests pass.

- [ ] **Step 7: Commit**

  ```bash
  git add src/renderer/controller-profile.ts src/renderer/controller-profile.test.ts src/renderer/main.ts
  git commit -m "fix: clarify volume chord hint with + separator (LB+◀▶ not LB ◀▶)"
  ```

---

### Task 3: Collapse/expand all — LT+RT chord

**Files:**
- Create: `src/renderer/collapse.ts` — pure `toggleCollapseAll` helper
- Create: `src/renderer/collapse.test.ts` — unit tests for the helper
- Modify: `src/renderer/gamepad.ts` — add `toggleCollapseAll` to `InputAction` union, add LT+RT chord detection, add `c` keyboard key
- Modify: `src/renderer/main.ts` — import helper, add `case 'toggleCollapseAll'` in `handleAction`
- Modify: `src/renderer/controller-profile.ts` — add `Collapse all` entry to `buildLegend` channels list
- Modify: `src/renderer/controller-profile.test.ts` — add test for collapse-all legend entry

**Interfaces:**
- Consumes (from Task 1): `handleAction` with the existing visibility gate already at the top (new action is suppressed while hidden — correct)
- Produces: `toggleCollapseAll(guildIds: string[], collapsed: Set<string>): Set<string>` — exported from `src/renderer/collapse.ts`; `{ type: 'toggleCollapseAll' }` added to `InputAction` in `gamepad.ts`

---

#### Pure helper (TDD first)

- [ ] **Step 1: Write the failing test for the pure helper**

  Create `src/renderer/collapse.test.ts`:

  ```ts
  import { describe, it, expect } from 'vitest'
  import { toggleCollapseAll } from './collapse'

  describe('toggleCollapseAll', () => {
    it('collapses all groups when any group is expanded', () => {
      const ids = ['a', 'b', 'c']
      // 'b' is collapsed, 'a' and 'c' are expanded — not all collapsed
      const collapsed = new Set(['b'])
      const result = toggleCollapseAll(ids, collapsed)
      expect([...result].sort()).toEqual(['a', 'b', 'c'])
    })

    it('collapses all when none are collapsed', () => {
      const ids = ['a', 'b', 'c']
      const collapsed = new Set<string>()
      const result = toggleCollapseAll(ids, collapsed)
      expect([...result].sort()).toEqual(['a', 'b', 'c'])
    })

    it('expands all (clears) when all groups are already collapsed', () => {
      const ids = ['a', 'b', 'c']
      const collapsed = new Set(['a', 'b', 'c'])
      const result = toggleCollapseAll(ids, collapsed)
      expect(result.size).toBe(0)
    })

    it('does not mutate the input set', () => {
      const ids = ['a', 'b']
      const collapsed = new Set(['a'])
      toggleCollapseAll(ids, collapsed)
      // original unchanged
      expect(collapsed.size).toBe(1)
    })

    it('handles an empty guild list (no-op)', () => {
      // every() on empty array is vacuously true → allCollapsed = true → delete
      // all guildIds (none) from result → result is unchanged copy of input
      const result = toggleCollapseAll([], new Set(['orphan']))
      expect([...result]).toEqual(['orphan'])
    })
  })
  ```

- [ ] **Step 2: Run the test to confirm it fails**

  ```bash
  npx vitest run src/renderer/collapse.test.ts
  ```

  Expected: FAIL — `Cannot find module './collapse'`.

- [ ] **Step 3: Write the pure helper**

  Create `src/renderer/collapse.ts`:

  ```ts
  /**
   * Toggle collapse-all state for a list of guild ids.
   * If all guilds are collapsed, returns an empty set (expand all).
   * Otherwise returns a set with all guild ids (collapse all).
   * Does not mutate the input set.
   */
  export function toggleCollapseAll(guildIds: string[], collapsed: Set<string>): Set<string> {
    const result = new Set(collapsed)
    const allCollapsed = guildIds.every((id) => result.has(id))
    if (allCollapsed) {
      guildIds.forEach((id) => result.delete(id))
    } else {
      guildIds.forEach((id) => result.add(id))
    }
    return result
  }
  ```

- [ ] **Step 4: Run the test to confirm it passes**

  ```bash
  npx vitest run src/renderer/collapse.test.ts
  ```

  Expected: 5 tests pass.

---

#### Wire up the action, chord, and handler

- [ ] **Step 5: Write failing legend test**

  In `src/renderer/controller-profile.test.ts`, add a new `it` block inside the `describe('buildLegend', ...)` block, after the existing `it('maps show/hide to the LB+R3 chord...')` test:

  ```ts
    it('shows the LT+RT collapse-all chord in channels mode', () => {
      const entries = buildLegend('xbox', 'channels')
      const labels = entries.map((e) => e.label)
      expect(labels).toContain('Collapse all')
      expect(entries.find((e) => e.label === 'Collapse all')?.icon).toBe('LT+RT')
      // PlayStation uses L2+R2 naming
      expect(
        buildLegend('playstation', 'channels').find((e) => e.label === 'Collapse all')?.icon
      ).toBe('L2+R2')
    })
  ```

- [ ] **Step 6: Run tests to confirm the new test fails**

  ```bash
  npx vitest run src/renderer/controller-profile.test.ts
  ```

  Expected: 1 new test fails — `expected undefined to be 'LT+RT'`.

- [ ] **Step 7: Add `toggleCollapseAll` to the `InputAction` union in `gamepad.ts`**

  In `src/renderer/gamepad.ts`, the `InputAction` type ends at line 18. Replace the last line of the union (`| { type: 'adjustVolume'; target: VolumeTarget; direction: 'up' | 'down' }`) with:

  ```ts
  export type InputAction =
    | { type: 'nav'; action: NavAction }
    | { type: 'join' }
    | { type: 'pickup' }
    | { type: 'disconnect' }
    | { type: 'toggleMute' }
    | { type: 'toggleDeafen' }
    | { type: 'toggleFavorite' }
    | { type: 'toggleVisibility' }
    | { type: 'minimize' }
    | { type: 'toggleHelp' }
    | { type: 'zoom'; direction: 'in' | 'out' | 'reset' }
    | { type: 'adjustVolume'; target: VolumeTarget; direction: 'up' | 'down' }
    | { type: 'toggleCollapseAll' }
  ```

- [ ] **Step 8: Add the LT+RT chord detection in `gamepad.ts`**

  In `src/renderer/gamepad.ts`, in the `poll()` function body, find these two consecutive lines (currently around line 194–195):

  ```ts
          fireOnPress(gamepad, BUTTON_LEFT_TRIGGER, { type: 'zoom', direction: 'out' })
          fireOnPress(gamepad, BUTTON_RIGHT_TRIGGER, { type: 'zoom', direction: 'in' })
  ```

  Replace with:

  ```ts
          // LT+RT simultaneously = collapse/expand all server groups. Checked first
          // so the chord consumes both triggers — the individual zoom actions do not
          // fire on a chord frame.
          const collapseChord =
            pressed(gamepad, BUTTON_LEFT_TRIGGER) && pressed(gamepad, BUTTON_RIGHT_TRIGGER)
          const collapseChordKey = `${gamepad.index}:collapseChord`
          if (collapseChord && !wasPressed.get(collapseChordKey))
            onAction({ type: 'toggleCollapseAll' })
          wasPressed.set(collapseChordKey, collapseChord)
          if (!collapseChord) {
            fireOnPress(gamepad, BUTTON_LEFT_TRIGGER, { type: 'zoom', direction: 'out' })
            fireOnPress(gamepad, BUTTON_RIGHT_TRIGGER, { type: 'zoom', direction: 'in' })
          }
  ```

- [ ] **Step 9: Add `c` keyboard shortcut in `gamepad.ts`**

  In `src/renderer/gamepad.ts`, the `KEY_ACTIONS` map ends around line 263 (the `"'"` entry). Add the `c` entry after `h`:

  ```ts
  const KEY_ACTIONS: Record<string, InputAction> = {
    ArrowUp: { type: 'nav', action: 'UP' },
    ArrowDown: { type: 'nav', action: 'DOWN' },
    ArrowLeft: { type: 'nav', action: 'GROUP_PREV' },
    ArrowRight: { type: 'nav', action: 'GROUP_NEXT' },
    Enter: { type: 'join' },
    a: { type: 'join' },
    g: { type: 'pickup' },
    Escape: { type: 'disconnect' },
    b: { type: 'disconnect' },
    x: { type: 'toggleMute' },
    y: { type: 'toggleDeafen' },
    f: { type: 'toggleFavorite' },
    h: { type: 'toggleHelp' },
    c: { type: 'toggleCollapseAll' },
    Tab: { type: 'toggleVisibility' },
    '-': { type: 'zoom', direction: 'out' },
    '=': { type: 'zoom', direction: 'in' },
    '+': { type: 'zoom', direction: 'in' },
    '0': { type: 'zoom', direction: 'reset' },
    '[': { type: 'adjustVolume', target: 'input', direction: 'down' },
    ']': { type: 'adjustVolume', target: 'input', direction: 'up' },
    ';': { type: 'adjustVolume', target: 'output', direction: 'down' },
    "'": { type: 'adjustVolume', target: 'output', direction: 'up' }
  }
  ```

- [ ] **Step 10: Import the helper and add the handler case in `main.ts`**

  In `src/renderer/main.ts`, add the import after the existing imports (around line 18). Add:

  ```ts
  import { toggleCollapseAll } from './collapse'
  ```

  Then, in `handleAction`, in the main `switch (action.type)` block at the bottom of the function (after the `case 'adjustVolume'` case, before the closing `}`), add:

  ```ts
      case 'toggleCollapseAll': {
        const allGuildIds = state.groups.map((g) => g.guildId)
        const next = toggleCollapseAll(allGuildIds, collapsed)
        collapsed.clear()
        for (const id of next) collapsed.add(id)
        saveJson(COLLAPSED_STORAGE_KEY, [...collapsed])
        render()
        break
      }
  ```

  The full switch block (around line 936–998) after this addition looks like:

  ```ts
    switch (action.type) {
      case 'nav': {
        const rows = buildView(orderedState(), selectionIndex, collapsed)
        selectionIndex = navigate({ rows, selectionIndex }, action.action).selectionIndex
        moveSelection()
        break
      }
      case 'join': {
        const row = selectedRow()
        if (row?.kind === 'header') {
          toggleCollapse(row.guildId)
          render()
        } else if (row?.kind === 'channel') {
          void window.api.join(row.channelId).catch(() => {})
        }
        break
      }
      case 'disconnect':
        void window.api.disconnect().catch(() => {})
        break
      case 'toggleMute':
        void window.api.setMute(!state.muted).catch(() => {})
        break
      case 'toggleDeafen':
        void window.api.setDeafen(!state.deafened).catch(() => {})
        break
      case 'pickup': {
        const row = selectedRow()
        if (row?.kind === 'header') {
          reorderingGuildId = row.guildId
          render()
        } else if (row?.kind === 'channel') {
          void window.api.join(row.channelId).catch(() => {})
        }
        break
      }
      case 'toggleFavorite': {
        const row = selectedRow()
        if (row?.kind === 'channel') void window.api.toggleFavorite(row.channelId).catch(() => {})
        break
      }
      case 'toggleVisibility':
        void window.api.toggleVisibility().catch(() => {})
        break
      case 'minimize':
        void window.api.minimize().catch(() => {})
        break
      case 'zoom':
        scale = adjustScale(scale, action.direction)
        applyScale()
        break
      case 'adjustVolume': {
        const current = action.target === 'input' ? state.inputVolume : state.outputVolume
        const next = stepVolume(current, action.direction, action.target)
        if (action.target === 'input') void window.api.setInputVolume(next).catch(() => {})
        else void window.api.setOutputVolume(next).catch(() => {})
        break
      }
      case 'toggleCollapseAll': {
        const allGuildIds = state.groups.map((g) => g.guildId)
        const next = toggleCollapseAll(allGuildIds, collapsed)
        collapsed.clear()
        for (const id of next) collapsed.add(id)
        saveJson(COLLAPSED_STORAGE_KEY, [...collapsed])
        render()
        break
      }
    }
  ```

- [ ] **Step 11: Add the `Collapse all` legend entry in `controller-profile.ts`**

  In `src/renderer/controller-profile.ts`, replace the entire channels-mode `return` array in `buildLegend` so the new entry sits after `zoom` and before `showHide`:

  ```ts
    return [
      { icon: g.a, label: 'Join' },
      { icon: g.b, label: 'Disconnect' },
      { icon: g.x, label: 'Mute' },
      { icon: g.y, label: 'Deafen' },
      { icon: `${g.lb}+◀▶`, label: 'Mic volume' },
      { icon: `${g.rb}+◀▶`, label: 'Discord volume' },
      { icon: g.a, label: 'Hold: reorder server' },
      { icon: g.start, label: 'Favorite' },
      zoom,
      { icon: `${g.lt}+${g.rt}`, label: 'Collapse all' },
      showHide
    ]
  ```

- [ ] **Step 12: Run all tests to confirm they pass**

  ```bash
  npx vitest run
  ```

  Expected: all tests pass, including the new collapse-all unit tests and the updated legend test.

- [ ] **Step 13: Commit**

  ```bash
  git add src/renderer/collapse.ts src/renderer/collapse.test.ts src/renderer/gamepad.ts src/renderer/main.ts src/renderer/controller-profile.ts src/renderer/controller-profile.test.ts
  git commit -m "feat: LT+RT chord and keyboard 'c' to collapse/expand all server groups"
  ```
