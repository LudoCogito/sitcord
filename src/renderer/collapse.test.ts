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
