/** Return a bounded vertical offset that exposes the node title, or null if not measurable yet. */
export function nodeScrollOffset(
  node: { y: number; height: number },
  viewport: number,
  contentHeight: number,
) {
  if (
    viewport <= 0 ||
    node.height <= 0 ||
    contentHeight <= 0 ||
    node.y + node.height > contentHeight + 1
  )
    return null;
  const y =
    node.height + 16 <= viewport
      ? node.y - (viewport - node.height) / 2
      : node.y - 8;
  return Math.min(Math.max(0, contentHeight - viewport), Math.max(0, y));
}
export type RevealNodeRequest = { agentId: string; sequence: number };
