import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
function setup(initial) {
  const files = new Map(initial ? [["data", JSON.stringify(initial)]] : []),
    handlers = new Map();
  let fail = false;
  const exports = {};
  const fs = {
    readFile: async () => {
      if (!files.has("data"))
        throw Object.assign(Error("missing"), { code: "ENOENT" });
      return files.get("data");
    },
    writeFile: async (_, data) => {
      if (fail) throw Error("disk full");
      files.set("temp", data);
    },
    rename: async () => files.set("data", files.get("temp")),
  };
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(new URL("../server/workspaces.ts", import.meta.url), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2020,
        },
      },
    ).outputText,
    {
      exports,
      require: (name) =>
        name === "node:fs/promises"
          ? fs
          : { listWorkspaceFavorites: "list", setWorkspaceFavorite: "set" },
    },
  );
  exports.registerWorkspaceFavorites({
    dataPath: () => "data",
    handle: (key, handler) => handlers.set(key, handler),
  });
  return {
    call: (key, input = {}) =>
      handlers.get(key)(input, {
        host: { catalog: async () => ({ workspaces: [a, b] }) },
      }),
    fail: (value) => (fail = value),
    stored: () => JSON.parse(files.get("data")),
  };
}
const a = { id: "a", name: "Workspace A", directory: "/a" },
  b = { id: "b", name: "Workspace B", directory: "/b" };
test("favorites persist, deduplicate and remove independently without deleting workspaces", async () => {
  const s = setup();
  assert.equal((await s.call("list")).favorites.length, 0);
  await Promise.all([
    s.call("set", { workspace: a, favorite: true }),
    s.call("set", { workspace: b, favorite: true }),
  ]);
  assert.equal((await s.call("list")).favorites.length, 2);
  await s.call("set", { workspace: { ...a, name: "Renamed" }, favorite: true });
  assert.equal(s.stored().favorites.length, 2);
  assert.equal(s.stored().favorites.find((w) => w.id === "a").name, "Renamed");
  await s.call("set", { workspace: a, favorite: false });
  assert.deepEqual(s.stored().favorites, [b]);
  const restarted = setup(s.stored());
  assert.equal((await restarted.call("list")).favorites[0].id, "b");
});
test("failed writes preserve favorites and later mutations can recover", async () => {
  const s = setup({ favorites: [a] });
  s.fail(true);
  await assert.rejects(
    () => s.call("set", { workspace: b, favorite: true }),
    /disk full/,
  );
  assert.deepEqual(s.stored().favorites, [a]);
  s.fail(false);
  await s.call("set", { workspace: b, favorite: true });
  assert.equal((await s.call("list")).favorites.length, 2);
});
