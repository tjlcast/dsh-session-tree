import { test } from "node:test";
import assert from "node:assert/strict";
import { orderedDrafts } from "../shared/draft-order.ts";
const draft = (id, editedAt, extra = {}) => ({
  id,
  text: "",
  revision: 1,
  updatedAt: editedAt,
  editedAt,
  ...extra,
});
test("inbox orders by edit time, not latest send/restore time, including pending edits", () => {
  const list = [
    draft("old", "2026-01-01", { updatedAt: "2026-12-01" }),
    draft("new", "2026-02-01"),
  ];
  assert.deepEqual(
    orderedDrafts(list, false).map((d) => d.id),
    ["new", "old"],
  );
  assert.deepEqual(
    orderedDrafts(list, false, { old: { editedAt: "2026-03-01" } }).map(
      (d) => d.id,
    ),
    ["old", "new"],
  );
  assert.equal(list[0].id, "old");
});
test("archive orders by archive time even when old archive was recently resent", () => {
  const list = [
    draft("old", "2026-12-01", { archivedAt: "2026-01-01" }),
    draft("new", "2026-01-01", { archivedAt: "2026-02-01" }),
    draft("inbox", "2026-12-01"),
  ];
  assert.deepEqual(
    orderedDrafts(list, true).map((d) => d.id),
    ["new", "old"],
  );
});
