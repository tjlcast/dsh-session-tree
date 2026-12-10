/** Current workspace always leads; a favorite of the current workspace never duplicates it. */
export function workspaceColumns(
  currentId: string,
  favorites: readonly { id: string }[],
  selectedId: string,
  columns: boolean,
): string[] {
  if (!columns) return [selectedId];
  return [...new Set([currentId, ...favorites.map((w) => w.id)])];
}
