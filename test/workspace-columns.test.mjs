import { test } from "node:test";
import assert from "node:assert/strict";
import { workspaceColumns } from "../shared/workspace-columns.ts";
test("columns start with current workspace and include each favorite exactly once", () => {
  assert.deepEqual(
    workspaceColumns(
      "current",
      [{ id: "b" }, { id: "current" }, { id: "a" }, { id: "b" }],
      "a",
      true,
    ),
    ["current", "b", "a"],
  );
  assert.deepEqual(workspaceColumns("current", [], "other", true), ["current"]);
});
test("single workspace mode only shows the selected workspace, even without a favorite", () => {
  assert.deepEqual(workspaceColumns("current", [{ id: "b" }], "other", false), [
    "other",
  ]);
});
test("changing current workspace promotes it first while preserving other favorites", () => {
  const favorites = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(workspaceColumns("b", favorites, "c", true), [
    "b",
    "a",
    "c",
  ]);
  assert.deepEqual(
    workspaceColumns(
      "b",
      favorites.filter((w) => w.id !== "a"),
      "c",
      true,
    ),
    ["b", "c"],
  );
});
