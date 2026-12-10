import { test } from "node:test";
import assert from "node:assert/strict";
import { flatten, assertParent, reorder } from "../shared/tree.ts";
const nodes = ["a", "b", "c", "d"].map((id) => ({
  id,
  title: id,
  status: "idle",
}));
const edges = [
  { child: "b", parent: "a" },
  { child: "c", parent: "a" },
  { child: "d", parent: "b" },
];
test("tree keeps descendants with their parent when siblings are reordered", () => {
  const rows = flatten(nodes, edges, ["a", "c", "b", "d"]);
  assert.deepEqual(
    rows.map((r) => [r.node.id, r.depth]),
    [
      ["a", 0],
      ["c", 1],
      ["b", 1],
      ["d", 2],
    ],
  );
});
test("search retains ancestor path", () => {
  assert.deepEqual(
    flatten(nodes, edges, [], "d").map((r) => r.node.id),
    ["a", "b", "d"],
  );
});
test("rejects dropping onto self or descendant, permits sibling and root", () => {
  assert.throws(() => assertParent("a", "d", edges));
  assert.throws(() => assertParent("a", "a", edges));
  assert.doesNotThrow(() => assertParent("b", "c", edges));
  assert.doesNotThrow(() => assertParent("b", null, edges));
});
test("same-level before, after and append positions", () => {
  assert.deepEqual(reorder(["a", "b", "c"], "c", "b"), ["a", "c", "b"]);
  assert.deepEqual(reorder(["a", "b", "c"], "b", null), ["a", "c", "b"]);
});
test("cross-parent change changes tree nesting", () => {
  const changed = [
    ...edges.filter((e) => e.child !== "c"),
    { child: "c", parent: "b" },
  ];
  assert.equal(
    flatten(nodes, changed, []).find((r) => r.node.id === "c").depth,
    2,
  );
});
