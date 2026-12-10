export type Edge = {
  child: string;
  parent: string;
  source?: "auto" | "manual";
};
export type Node = { id: string; title: string; status: string };

export function flatten(
  nodes: Node[],
  edges: Edge[],
  order: string[],
  query = "",
) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parents = new Map(edges.map((edge) => [edge.child, edge.parent]));
  const rank = new Map(order.map((id, index) => [id, index]));
  const needle = query.toLowerCase().trim();
  const visible = new Set<string>();
  for (const node of nodes) {
    if (needle && !`${node.title} ${node.id}`.toLowerCase().includes(needle))
      continue;
    for (
      let id: string | undefined = node.id;
      id && byId.has(id) && !visible.has(id);
      id = parents.get(id)
    ) {
      visible.add(id);
    }
  }
  const sorted = [...nodes].sort(
    (a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity),
  );
  const children = new Map<string, Node[]>();
  for (const node of sorted) {
    const parent = parents.get(node.id);
    if (!parent) continue;
    const siblings = children.get(parent) ?? [];
    siblings.push(node);
    children.set(parent, siblings);
  }
  const rows: { node: Node; depth: number; parent: string | null }[] = [];
  const seen = new Set<string>();
  function walk(start: Node) {
    const stack = [{ node: start, depth: 0 }];
    while (stack.length) {
      const { node, depth } = stack.pop()!;
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      if (visible.has(node.id))
        rows.push({ node, depth, parent: parents.get(node.id) ?? null });
      const descendants = children.get(node.id) ?? [];
      for (let index = descendants.length - 1; index >= 0; index--) {
        stack.push({ node: descendants[index], depth: depth + 1 });
      }
    }
  }
  for (const node of sorted) {
    if (!byId.has(parents.get(node.id) ?? "")) walk(node);
  }
  for (const node of sorted) if (!seen.has(node.id)) walk(node);
  return rows;
}

export function hasLineageCycle(
  nodes: readonly Node[],
  edges: readonly Edge[],
) {
  const members = new Set(nodes.map((node) => node.id));
  const parents = new Map(edges.map((edge) => [edge.child, edge.parent]));
  const visited = new Set<string>();
  for (const node of nodes) {
    const path = new Set<string>();
    for (
      let id: string | undefined = node.id;
      id && members.has(id) && !visited.has(id);
      id = parents.get(id)
    ) {
      if (path.has(id)) return true;
      path.add(id);
    }
    for (const id of path) visited.add(id);
  }
  return false;
}

export function rootAncestor(child: string, edges: readonly Edge[]) {
  const parents = new Map(edges.map((edge) => [edge.child, edge.parent]));
  const seen = new Set([child]);
  let root: string | undefined;
  for (let id = parents.get(child); id; id = parents.get(id)) {
    if (seen.has(id)) return undefined;
    seen.add(id);
    root = id;
  }
  return root;
}

export function assertParent(
  child: string,
  parent: string | null,
  edges: Edge[],
) {
  const parents = new Map(edges.map((edge) => [edge.child, edge.parent]));
  const seen = new Set<string>();
  for (let id = parent; id; id = parents.get(id) ?? null) {
    if (id === child || seen.has(id))
      throw new Error("不能将会话拖到自身或其子会话下");
    seen.add(id);
  }
}

export function reorder(order: string[], child: string, before: string | null) {
  const next = order.filter((id) => id !== child);
  const index = before ? next.indexOf(before) : -1;
  next.splice(index < 0 ? next.length : index, 0, child);
  return next;
}
