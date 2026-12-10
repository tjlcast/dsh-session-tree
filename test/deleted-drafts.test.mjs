import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require = createRequire(import.meta.url),
  exports = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(
      new URL("../server/deleted-drafts.ts", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    },
  ).outputText,
  { exports, require, process, console: { error() {} }, clearInterval() {} },
);
const flush = () => new Promise((resolve) => setImmediate(resolve));
test("only previously observed removed records trigger cleanup; archive/close keeps records", async () => {
  let live = new Set(["a", "b"]),
    tick;
  const purged = [];
  const stop = exports.startDeletedDraftCleanup(
    async () => live,
    async (ids) => purged.push([...ids]),
    (fn) => {
      tick = fn;
      return { unref() {} };
    },
  );
  await flush();
  tick();
  await flush();
  assert.equal(purged.length, 0);
  live = new Set(["b"]);
  tick();
  await flush();
  assert.deepEqual(purged, [["a"]]);
  tick();
  await flush();
  assert.equal(purged.length, 1);
  stop();
  live = new Set();
  tick();
  await flush();
  assert.equal(purged.length, 1);
});
test("scan errors preserve data and failed cleanup retries", async () => {
  let failScan = false,
    failPurge = true,
    live = new Set(["a"]),
    tick,
    attempts = 0;
  const purged = [];
  const stop = exports.startDeletedDraftCleanup(
    async () => {
      if (failScan) throw Error("unavailable");
      return live;
    },
    async (ids) => {
      attempts++;
      if (failPurge) throw Error("write failed");
      purged.push([...ids]);
    },
    (fn) => {
      tick = fn;
      return { unref() {} };
    },
  );
  await flush();
  failScan = true;
  live = new Set();
  tick();
  await flush();
  assert.equal(attempts, 0);
  failScan = false;
  tick();
  await flush();
  assert.equal(attempts, 1);
  failPurge = false;
  tick();
  await flush();
  assert.equal(attempts, 2);
  assert.deepEqual(purged, [["a"]]);
  stop();
});
