import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeScrollOffset } from "../shared/reveal-node.ts";
test("centers a distant current node within the tree viewport", () => {
  assert.equal(nodeScrollOffset({ y: 1200, height: 160 }, 500, 2400), 1030);
  const top = nodeScrollOffset({ y: 1200, height: 160 }, 500, 2400);
  assert.ok(1200 >= top && 1360 <= top + 500);
});
test("clamps near the first and last rows instead of overscrolling", () => {
  assert.equal(nodeScrollOffset({ y: 0, height: 100 }, 500, 2000), 0);
  assert.equal(nodeScrollOffset({ y: 1900, height: 100 }, 500, 2000), 1500);
  assert.equal(nodeScrollOffset({ y: 20, height: 100 }, 500, 200), 0);
});
test("tall replies align their title near the top so the node remains identifiable", () => {
  assert.equal(nodeScrollOffset({ y: 900, height: 800 }, 400, 2200), 892);
});
test("waits for a visible viewport and complete content measurements before consuming reveal", () => {
  assert.equal(nodeScrollOffset({ y: 900, height: 100 }, 0, 2000), null);
  assert.equal(nodeScrollOffset({ y: 900, height: 0 }, 400, 2000), null);
  assert.equal(nodeScrollOffset({ y: 900, height: 100 }, 400, 0), null);
  assert.equal(nodeScrollOffset({ y: 900, height: 100 }, 400, 300), null);
  assert.equal(nodeScrollOffset({ y: 900, height: 100 }, 400, 2000), 750);
});
