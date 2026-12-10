import test from "node:test";
import assert from "node:assert/strict";
import { createSessionHost, readEvents } from "../server/dsh.ts";
import { formatTranscript } from "../server/transcript.ts";

const ws = "w";
const source = "source";
const user = (id, text) => ({
  type: "user/message",
  data: { id, source: { kind: "user" }, content: [{ type: "text", text }] },
});
const assistant = (id, text, extra = {}) => ({
  type: "assistant/message",
  data: {
    turn: 1,
    message: { id, content: [{ type: "text", text }] },
    ...extra,
  },
});
const events = [
  { type: "turn/start", data: { turn: 1 } },
  user("u", "question"),
  assistant("p", "progress"),
  { type: "tool/call", data: { turn: 1 } },
  assistant("a", "answer"),
  { type: "turn/end", data: { turn: 1 } },
  { type: "turn/start", data: { turn: 2 } },
  user("pending", "currently open"),
  assistant("active", "still running", { turn: 2 }),
];
test("DSH history excludes tool content and unfinished turns from final-only exports", () => {
  const { items, activeTurnId } = readEvents(events);
  assert.equal(
    formatTranscript(items, { activeTurnId }).text,
    "User:\nquestion\n\nAssistant:\nanswer\n\nUser:\ncurrently open",
  );
  assert.match(
    formatTranscript(items, { assistantText: "all" }).text,
    /progress[\s\S]*still running/,
  );
});

test("fork attaches complete visible history, preserves source configuration, and submits one prompt across retries", async () => {
  const sessions = new Map(),
    prompts = [],
    uploads = [],
    attached = [source],
    creation = [];
  const workspace = {
    id: ws,
    title: "workspace",
    path: "/path",
    sessionIds: attached,
    async attachSession(id) {
      attached.push(id);
    },
  };
  const host = createSessionHost({
    workspaceRegistry: {
      list: () => [workspace],
      get: (id) => (id === ws ? workspace : undefined),
      archivedSessionIds: [],
    },
    sessionController: {
      list: async () => ({
        items: [
          { sessionId: source, cwd: "/path", running: true, updatedAt: 1 },
        ],
      }),
      inspect: async (id) =>
        id === source
          ? {
              meta: { id: source, agentPreset: "preset", cwd: "/path" },
              events,
            }
          : { meta: sessions.get(id).header, events: [] },
      projections: async () => ({
        values: {
          modelSelection: {
            next: {
              provider: "test",
              model: "fixture",
              reasoningEffort: "high",
            },
          },
        },
      }),
      prompt: async (request) => {
        prompts.push(request);
        return { accepted: true };
      },
    },
    sessions: {
      get: () => undefined,
      prepare(id, { meta }) {
        const session = {
          header: { id, ...meta },
          append: (...args) => creation.push(args),
          snapshotEvents: () => creation,
        };
        sessions.set(id, session);
        return session;
      },
    },
    sessionPersistence: {
      stat: async () => undefined,
      create: async () => ({
        append: async () => {},
        flush: async () => {},
        close: async () => {},
      }),
    },
    fileUploads: {
      async uploadStream(request) {
        const parts = [];
        for await (const bytes of request.data) parts.push(bytes);
        uploads.push({
          ...request,
          text: Buffer.concat(parts).toString("utf8"),
        });
        return { receiptId: "file" };
      },
    },
  });
  const payload = {
    workspaceId: ws,
    agentId: source,
    text: "new prompt",
    requestKey: "idempotent",
  };
  const [id, retried] = await Promise.all([
    host.fork(payload),
    host.fork(payload),
  ]);
  assert.equal(id, retried);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].content[0].text, payload.text);
  assert.deepEqual(prompts[0].content[1], { type: "file", receiptId: "file" });
  assert.equal(uploads[0].name, "chat-history.txt");
  assert.match(
    uploads[0].text,
    /question[\s\S]*progress[\s\S]*answer[\s\S]*currently open/,
  );
  assert.deepEqual(sessions.get(id).header, {
    id,
    cwd: "/path",
    agentPreset: "preset",
    parentSession: source,
  });
  assert.deepEqual(creation[0], [
    "model/selection",
    { provider: "test", model: "fixture", reasoningEffort: "high" },
  ]);
  assert.deepEqual(attached, [source, id]);
  await assert.rejects(
    () => host.fork({ ...payload, workspaceId: "another" }),
    /工作空间/,
  );
  await assert.rejects(
    () => host.fork({ ...payload, text: "different" }),
    /另一条/,
  );
  assert.equal(sessions.size, 1);
});
