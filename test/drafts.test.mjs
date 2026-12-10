import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require = createRequire(import.meta.url);
function setup({ status = "idle", send = async () => {}, initialData } = {}) {
  const exports = {},
    files = new Map(),
    handlers = new Map();
  const fs = {
    readFile: async (p) => {
      if (!files.has(p))
        throw Object.assign(Error("missing"), { code: "ENOENT" });
      return files.get(p);
    },
    writeFile: async (p, s) => files.set(p, s),
    rename: async (a, b) => {
      files.set(b, files.get(a));
      files.delete(a);
    },
  };
  const source = ts.transpileModule(
    readFileSync(new URL("../server/drafts.ts", import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    },
  ).outputText;
  vm.runInNewContext(source, {
    exports,
    require: (name) =>
      name === "node:fs/promises"
        ? fs
        : name === "node:crypto"
          ? require(name)
          : name === "./deleted-drafts"
            ? {
                localAgentIds: async () => new Set(),
                startDeletedDraftCleanup: () => () => {},
              }
            : {
                listDrafts: "list",
                createDraft: "create",
                saveDraft: "save",
                deleteDraft: "delete",
                clearDrafts: "clear",
                sendDraft: "send",
                restoreDraft: "restore",
                saveAffixes: "affixes",
                archiveDraft: "archive",
                archiveAllDrafts: "archiveAll",
              },
  });
  if (initialData) files.set("drafts.json", JSON.stringify(initialData));
  const host = {
    persistedIds: async () => new Set(),
    session: async ({ agentId }) => {
      if (agentId === "outsider")
        throw Error("workspace mismatch / \u5de5\u4f5c\u7a7a\u95f4");
      return { status };
    },
    send: (_scope, text) => send(text),
  };
  exports.registerDrafts(
    { dataPath: (name) => name, handle: (name, fn) => handlers.set(name, fn) },
    host,
  );
  return async (name, input) => handlers.get(name)(input, { host });
}
test("multiple drafts persist separately, retain long text, and reject stale save/delete", async () => {
  const call = setup(),
    scope = { workspaceId: "w", agentId: "a" };
  const [a, b] = await Promise.all([
    call("create", scope),
    call("create", scope),
  ]);
  assert.notEqual(a.id, b.id);
  const text = "idea\n".repeat(50000);
  const saved = await call("save", {
    ...scope,
    id: a.id,
    revision: a.revision,
    text,
  });
  assert.equal(saved.text, text);
  assert.equal(saved.revision, 2);
  await assert.rejects(
    () => call("save", { ...scope, id: a.id, revision: 1, text: "stale" }),
    /其他窗口/,
  );
  await assert.rejects(
    () => call("delete", { ...scope, id: a.id, revision: 1 }),
    /其他窗口/,
  );
  assert.equal((await call("list", scope)).drafts.length, 2);
  assert.equal(
    (await call("list", { ...scope, agentId: "b" })).drafts.length,
    0,
  );
  await call("delete", { ...scope, id: a.id, revision: 2 });
  assert.equal((await call("list", scope)).drafts[0].id, b.id);
});
test("rejects access outside workspace and does not break later mutations", async () => {
  const call = setup();
  await assert.rejects(
    () => call("create", { workspaceId: "w", agentId: "outsider" }),
    /工作空间/,
  );
  const d = await call("create", { workspaceId: "w", agentId: "a" });
  assert.equal(d.revision, 1);
});

test("clear is atomic, scoped to one conversation, and refuses unseen changes", async () => {
  const call = setup(),
    scope = { workspaceId: "w", agentId: "a" },
    other = { workspaceId: "w", agentId: "b" };
  const a = await call("create", scope),
    b = await call("create", scope);
  await call("create", other);
  const expected = [a, b].map((d) => ({ id: d.id, revision: d.revision }));
  await call("save", { ...scope, id: a.id, revision: 1, text: "new idea" });
  await assert.rejects(() => call("clear", { ...scope, expected }), /其他窗口/);
  assert.equal((await call("list", scope)).drafts.length, 2);
  await call("clear", {
    ...scope,
    expected: (await call("list", scope)).drafts.map((d) => ({
      id: d.id,
      revision: d.revision,
    })),
  });
  assert.equal((await call("list", scope)).drafts.length, 0);
  assert.equal((await call("list", other)).drafts.length, 1);
});

test("send persists status and permits explicit repeat delivery", async () => {
  const texts = [],
    call = setup({ send: async (text) => texts.push(text) }),
    scope = { workspaceId: "w", agentId: "a" };
  const d = await call("create", scope);
  const saved = await call("save", {
    ...scope,
    id: d.id,
    revision: 1,
    text: "idea to send",
  });
  const sent = await call("send", {
    ...scope,
    id: d.id,
    revision: saved.revision,
  });
  assert.equal(sent.delivery, "sent");
  assert.ok(sent.sentAt);
  assert.deepEqual(texts, ["idea to send"]);
  const again = await call("send", {
    ...scope,
    id: d.id,
    revision: sent.revision,
  });
  assert.equal(texts.length, 2);
  assert.equal(again.sendCount, 2);
  const edited = await call("save", {
    ...scope,
    id: d.id,
    revision: again.revision,
    text: "updated idea",
  });
  assert.equal(edited.delivery, "draft");
});
test("busy session leaves draft unsent; uncertain delivery cannot automatically repeat", async () => {
  const scope = { workspaceId: "w", agentId: "a" },
    busy = setup({ status: "running" });
  const d = await busy("create", scope);
  await assert.rejects(
    () => busy("send", { ...scope, id: d.id, revision: 1 }),
    /正在运行/,
  );
  assert.equal((await busy("list", scope)).drafts[0].revision, 1);
  let attempts = 0;
  const call = setup({
    send: async () => {
      attempts++;
      throw Error("connection lost");
    },
  });
  const a = await call("create", scope);
  const saved = await call("save", {
    ...scope,
    id: a.id,
    revision: 1,
    text: "idea",
  });
  await assert.rejects(
    () => call("send", { ...scope, id: a.id, revision: saved.revision }),
    /未确认/,
  );
  const uncertain = (await call("list", scope)).drafts[0];
  assert.equal(uncertain.delivery, "uncertain");
  await assert.rejects(
    () => call("send", { ...scope, id: a.id, revision: uncertain.revision }),
    /待核对/,
  );
  assert.equal(attempts, 1);
});

test("send-and-archive retains text, can restore, and clearing inbox preserves archive", async () => {
  const call = setup(),
    scope = { workspaceId: "w", agentId: "a" };
  const a = await call("create", scope),
    b = await call("create", scope);
  const saved = await call("save", {
    ...scope,
    id: a.id,
    revision: 1,
    text: "archived idea",
  });
  const archived = await call("send", {
    ...scope,
    id: a.id,
    revision: saved.revision,
    archive: true,
  });
  assert.ok(archived.archivedAt);
  assert.equal(archived.text, "archived idea");
  await call("clear", {
    ...scope,
    expected: [{ id: b.id, revision: b.revision }],
  });
  const remaining = (await call("list", scope)).drafts;
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, a.id);
  const restored = await call("restore", {
    ...scope,
    id: a.id,
    revision: archived.revision,
  });
  assert.equal(restored.archivedAt, undefined);
  assert.equal(restored.delivery, "sent");
});
test("failed send-and-archive keeps draft out of archive", async () => {
  const call = setup({
      send: async () => {
        throw Error("offline");
      },
    }),
    scope = { workspaceId: "w", agentId: "a" },
    a = await call("create", scope);
  const saved = await call("save", {
    ...scope,
    id: a.id,
    revision: 1,
    text: "keep this",
  });
  await assert.rejects(
    () =>
      call("send", {
        ...scope,
        id: a.id,
        revision: saved.revision,
        archive: true,
      }),
    /未确认/,
  );
  assert.equal((await call("list", scope)).drafts[0].archivedAt, undefined);
});

test("shared affixes apply to all drafts by default; individual opt-out sends only body", async () => {
  const texts = [],
    call = setup({ send: async (text) => texts.push(text) }),
    scope = { workspaceId: "w", agentId: "a" };
  const a = await call("create", scope),
    b = await call("create", scope);
  const config = await call("affixes", {
    ...scope,
    prefix: "before",
    suffix: "after",
    revision: 0,
  });
  assert.equal((await call("list", scope)).settings.prefix, "before");
  let first = await call("save", {
    ...scope,
    id: a.id,
    revision: 1,
    text: "one",
  });
  let second = await call("save", {
    ...scope,
    id: b.id,
    revision: 1,
    text: "two",
  });
  assert.equal(first.applyAffixes, true);
  first = await call("send", {
    ...scope,
    id: a.id,
    revision: first.revision,
    affixRevision: config.revision,
  });
  second = await call("send", {
    ...scope,
    id: b.id,
    revision: second.revision,
    affixRevision: config.revision,
  });
  assert.deepEqual(texts, ["before\n\none\n\nafter", "before\n\ntwo\n\nafter"]);
  second = await call("save", {
    ...scope,
    id: b.id,
    revision: second.revision,
    text: "two",
    applyAffixes: false,
  });
  await call("send", {
    ...scope,
    id: b.id,
    revision: second.revision,
    affixRevision: config.revision,
  });
  assert.equal(texts[2], "two");
  const other = (await call("list", { workspaceId: "w", agentId: "b" }))
    .settings;
  assert.equal(other.prefix, "");
  await assert.rejects(
    () =>
      call("affixes", { ...scope, prefix: "stale", suffix: "", revision: 0 }),
    /其他窗口/,
  );
  await assert.rejects(
    () =>
      call("send", {
        ...scope,
        id: a.id,
        revision: first.revision,
        affixRevision: 0,
      }),
    /已改变/,
  );
  assert.equal(texts.length, 3);
});

test("legacy per-draft affixes migrate to latest configured session values without changing body", async () => {
  const call = setup({
    initialData: {
      [JSON.stringify(["w", "a"])]: [
        {
          id: "old",
          text: "keep body",
          prefix: "older",
          revision: 1,
          updatedAt: "2026-01-01",
        },
        {
          id: "new",
          text: "keep second",
          prefix: "latest",
          suffix: "end",
          revision: 2,
          updatedAt: "2026-02-01",
        },
      ],
    },
  });
  const result = await call("list", { workspaceId: "w", agentId: "a" });
  assert.equal(result.settings.prefix, "latest");
  assert.equal(result.settings.suffix, "end");
  assert.equal(result.drafts[0].text, "keep body");
  await call("create", { workspaceId: "w", agentId: "a" });
  assert.equal(
    (await call("list", { workspaceId: "w", agentId: "a" })).settings.prefix,
    "latest",
  );
});

test("manual archive preserves contents without sending; bulk archive only changes inbox", async () => {
  let sends = 0;
  const call = setup({ send: async () => sends++ }),
    scope = { workspaceId: "w", agentId: "a" };
  const a = await call("create", scope),
    b = await call("create", scope);
  const saved = await call("save", {
    ...scope,
    id: a.id,
    revision: 1,
    text: "preserve idea",
  });
  const archived = await call("archive", {
    ...scope,
    id: a.id,
    revision: saved.revision,
  });
  assert.ok(archived.archivedAt);
  assert.equal(archived.text, "preserve idea");
  const previousTime = archived.archivedAt,
    revision = archived.revision;
  await assert.rejects(
    () => call("archiveAll", { ...scope, expected: [] }),
    /已变化/,
  );
  assert.equal(
    (await call("list", scope)).drafts.find((d) => d.id === b.id).archivedAt,
    undefined,
  );
  const result = await call("archiveAll", {
    ...scope,
    expected: [{ id: b.id, revision: b.revision }],
  });
  assert.equal(result.drafts.length, 2);
  assert.ok(result.drafts.every((d) => d.archivedAt));
  assert.equal(
    result.drafts.find((d) => d.id === a.id).archivedAt,
    previousTime,
  );
  assert.equal(result.drafts.find((d) => d.id === a.id).revision, revision);
  assert.equal(sends, 0);
  const restored = await call("restore", { ...scope, id: a.id, revision });
  assert.equal(restored.text, "preserve idea");
  assert.equal(restored.archivedAt, undefined);
});

test("archive-after-send preference defaults on and is independently saved per draft", async () => {
  const call = setup(),
    scope = { workspaceId: "w", agentId: "a" };
  const a = await call("create", scope),
    b = await call("create", scope);
  assert.equal(a.archiveAfterSend, true);
  assert.equal(b.archiveAfterSend, true);
  const first = await call("save", {
    ...scope,
    id: a.id,
    revision: a.revision,
    text: "keep in inbox",
    archiveAfterSend: false,
  });
  const second = await call("save", {
    ...scope,
    id: b.id,
    revision: b.revision,
    text: "archive on send",
  });
  const list = (await call("list", scope)).drafts;
  assert.equal(list.find((d) => d.id === a.id).archiveAfterSend, false);
  assert.equal(list.find((d) => d.id === b.id).archiveAfterSend, true);
  const sentA = await call("send", {
    ...scope,
    id: a.id,
    revision: first.revision,
  });
  const sentB = await call("send", {
    ...scope,
    id: b.id,
    revision: second.revision,
  });
  assert.equal(sentA.archivedAt, undefined);
  assert.ok(sentB.archivedAt);
});

test("a delivery left pending by a previous host cannot silently resend or archive", async () => {
  const scope = { workspaceId: "w", agentId: "a" };
  const call = setup({
    initialData: {
      [JSON.stringify(["w", "a"])]: {
        settings: { prefix: "", suffix: "", revision: 0 },
        drafts: [
          {
            id: "pending",
            text: "old launch",
            revision: 2,
            delivery: "sending",
            updatedAt: "2026-01-01",
          },
        ],
      },
    },
    send: async () => assert.fail("must not resend"),
  });
  const {
    drafts: [pending],
  } = await call("list", scope);
  assert.equal(pending.delivery, "uncertain");
  assert.equal(pending.revision, 3);
  await assert.rejects(
    () => call("send", { ...scope, id: pending.id, revision: 3 }),
    /待核对/,
  );
  const edited = await call("save", {
    ...scope,
    id: pending.id,
    revision: 3,
    text: "verified and edited",
  });
  assert.equal(edited.delivery, "draft");
});
