import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  stat,
  rm,
} from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createDraftStorage } from "../server/draft-storage.ts";
import { registerDrafts } from "../server/drafts.ts";
import { listDrafts, createDraft } from "../shared/drafts.ts";

test("fresh draft storage creates missing user-data directories and reopens atomic saves", async () => {
  const root = await mkdtemp(join(tmpdir(), "dsh-draft-storage-"));
  try {
    const path = join(root, "user data", "session-tree", "drafts.json");
    const store = createDraftStorage(path);
    assert.equal(await store.read(), "{}");
    await store.write('{"drafts":["idea"]}');
    assert.equal(await createDraftStorage(path).read(), '{"drafts":["idea"]}');
    await assert.rejects(stat(path + ".tmp"), { code: "ENOENT" });
    await store.write('{"drafts":["updated"]}');
    assert.equal(await readFile(path, "utf8"), '{"drafts":["updated"]}');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("existing DSH drafts stay in their original file and separate homes remain independent", async () => {
  const root = await mkdtemp(join(tmpdir(), "dsh-draft-homes-"));
  try {
    const first = join(root, "Alice", "session-tree", "drafts.json");
    const second = join(root, "Bob", "session-tree", "drafts.json");
    await mkdir(join(root, "Alice", "session-tree"), { recursive: true });
    await writeFile(first, '{"existing":"retained"}');
    assert.equal(
      await createDraftStorage(first).read(),
      '{"existing":"retained"}',
    );
    assert.equal(await createDraftStorage(second).read(), "{}");
    await createDraftStorage(second).write('{"other":"independent"}');
    assert.equal(await readFile(first, "utf8"), '{"existing":"retained"}');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("access errors are surfaced instead of treating unreadable drafts as an empty file", async () => {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(
        new URL("../server/draft-storage.ts", import.meta.url),
        "utf8",
      ),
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
          ? {
              readFile: async () => {
                throw Object.assign(Error("access denied"), { code: "EACCES" });
              },
            }
          : { dirname: () => "unused" },
    },
  );
  await assert.rejects(exports.createDraftStorage("drafts.json").read(), {
    code: "EACCES",
  });
});

test("draft RPC refuses to overwrite a corrupt existing file", async () => {
  const root = await mkdtemp(join(tmpdir(), "dsh-draft-corrupt-"));
  let dispose;
  try {
    const path = join(root, "drafts.json"),
      data = "{broken-json";
    await writeFile(path, data);
    const handlers = new Map(),
      host = {
        session: async () => ({ status: "idle" }),
        persistedIds: async () => new Set(),
      };
    dispose = registerDrafts(
      { dataPath: () => path, handle: (rpc, fn) => handlers.set(rpc, fn) },
      host,
    );
    const scope = { workspaceId: "w", agentId: "a" };
    await assert.rejects(
      () => handlers.get(listDrafts)(scope, { host }),
      SyntaxError,
    );
    await assert.rejects(
      () => handlers.get(createDraft)(scope, { host }),
      SyntaxError,
    );
    assert.equal(await readFile(path, "utf8"), data);
  } finally {
    dispose?.();
    await rm(root, { recursive: true, force: true });
  }
});
