import test from "node:test";
import assert from "node:assert/strict";
import { createSessionHost } from "../server/dsh.ts";
const scope = { workspaceId: "w", agentId: "a" };
function setup({ flush = async () => true } = {}) {
  const calls = [],
    live = {};
  const host = createSessionHost({
    sessionProjectionCache: {
      write: async (session) => {
        assert.equal(session, live);
        calls.push({ kind: "checkpoint" });
      },
    },
    workspaceRegistry: {
      list: () => [
        { id: "w", title: "work", path: "/work", sessionIds: ["a"] },
      ],
      archivedSessionIds: [],
    },
    sessionController: {
      list: async () => ({
        items: [
          {
            sessionId: "a",
            updatedAt: 1,
            projections: { values: { title: "Original" } },
          },
        ],
      }),
      projections: async () => ({
        values: {
          modelSelection: {
            next: {
              provider: "fixture",
              model: "source-model",
              reasoningEffort: "high",
            },
          },
        },
      }),
      rename: async (request) => {
        calls.push({ kind: "rename", ...request });
      },
    },
    sessions: {
      get: () => live,
      flush: async (session) => {
        assert.equal(session, live);
        calls.push({ kind: "flush" });
        return flush();
      },
    },
    llm: {
      async *stream(options) {
        calls.push({ kind: "model", ...options });
        yield { type: "text-delta", text: "研发>会话导航迁移" };
        yield { type: "finish", reason: { kind: "stop" } };
      },
    },
  });
  return { host, calls };
}
test("native title confirmation awaits the session durability checkpoint", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const { host, calls } = setup({ flush: () => gate });
  let finished = false;
  const result = host.rename(scope, "研发>会话导航迁移").then(() => {
    finished = true;
  });
  for (let i = 0; i < 20; i++) await Promise.resolve();
  assert.deepEqual(
    calls.map((c) => c.kind),
    ["rename", "flush"],
  );
  assert.equal(finished, false);
  release(true);
  await result;
  assert.equal(finished, true);
  assert.deepEqual(
    calls.map((c) => c.kind),
    ["rename", "flush", "checkpoint"],
  );
});
test("missing persistence participation and flush errors do not report a confirmed rename", async () => {
  const missing = setup({ flush: async () => false });
  await assert.rejects(
    () => missing.host.rename(scope, "研发>会话导航迁移"),
    /持久化未确认/,
  );
  const failed = setup({
    flush: async () => {
      throw Error("disk failed");
    },
  });
  await assert.rejects(
    () => failed.host.rename(scope, "研发>会话导航迁移"),
    /disk failed/,
  );
});
test("title generation inherits the source model and effort without tools or source prompts", async () => {
  const { host, calls } = setup();
  assert.equal(
    await host.proposeTitle(
      scope,
      "inert history",
      new AbortController().signal,
    ),
    "研发>会话导航迁移",
  );
  assert.equal(calls.length, 1);
  const request = calls[0];
  assert.equal(request.provider, "fixture");
  assert.equal(request.model, "source-model");
  assert.equal(request.reasoningEffort, "high");
  assert.deepEqual(request.tools, []);
  assert.match(request.system, /inert data/);
});
