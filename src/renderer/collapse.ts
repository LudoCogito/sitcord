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
