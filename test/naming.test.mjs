import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { registerNaming } from "../server/naming.ts";
import {
  startNaming,
  readNaming,
  resumeNaming,
  applyNaming,
  cancelNaming,
  validateSessionTitle,
  DEFAULT_NAMING_INSTRUCTIONS,
} from "../shared/naming.ts";

const scope = { workspaceId: "w", agentId: "a" };
const input = { ...scope, instructions: "突出草稿归档", requestKey: "first" };
function setup({
  answer = "研发>草稿归档交互优化",
  gate,
  renameGate,
  renameFailsOnce = false,
} = {}) {
  const handlers = new Map(),
    calls = { model: [], rename: [] };
  let title = "Original",
    owner = "w",
    archivedAt;
  const host = {
    async session(value) {
      if (value.workspaceId !== owner) throw Error("会话不在当前工作空间");
      return { id: "a", title, status: "running", archivedAt };
    },
    async history() {
      return {
        activeTurnId: "active",
        items: [
          { type: "user_message", text: "草稿归档问题", turnId: "done" },
          {
            type: "assistant_message",
            text: "进度说明",
            turnId: "done",
            messageId: "progress",
          },
          { type: "tool_call", turnId: "done" },
          {
            type: "assistant_message",
            text: "已完成归档优化",
            turnId: "done",
            messageId: "final",
          },
          { type: "user_message", text: "继续", turnId: "active" },
          { type: "assistant_message", text: "未完成回复", turnId: "active" },
        ],
      };
    },
    async proposeTitle(scope, prompt, signal) {
      calls.model.push({ scope, prompt, signal });
      if (gate) await gate;
      return answer;
    },
    async rename(scope, next) {
      calls.rename.push({ scope, next });
      if (renameGate) await renameGate;
      title = next;
      if (renameFailsOnce) {
        renameFailsOnce = false;
        throw Error("checkpoint failed");
      }
    },
  };
  const dispose = registerNaming({
    handle: (rpc, handler) => handlers.set(rpc, handler),
  });
  const call = (rpc, payload = scope) => handlers.get(rpc)(payload, { host });
  const read = (jobId) => call(readNaming, { ...scope, jobId });
  const finish = async (jobId) => {
    for (let i = 0; i < 50; i++) {
      const result = read(jobId);
      if (result.status !== "running") return result;
      await delay(0);
    }
    throw Error("job never finished");
  };
  return {
    call,
    read,
    finish,
    calls,
    dispose,
    title: () => title,
    changeTitle: (next) => {
      title = next;
    },
    move: () => {
      owner = "other";
    },
    archive: () => {
      archivedAt = 1;
    },
  };
}
test("validates both title formats, graphemes and exact default instructions", () => {
  assert.equal(
    DEFAULT_NAMING_INSTRUCTIONS,
    "类型>会话概要\n类型有： 研发、闲聊、调研等等",
  );
  assert.equal(validateSessionTitle("调研＞会话管理方案"), "调研>会话管理方案");
  assert.equal(
    validateSessionTitle("```text\n[修复]会话定位滚动\n```"),
    "[修复]会话定位滚动",
  );
  assert.equal(
    validateSessionTitle("研发>" + "👨‍👩‍👧‍👦".repeat(20)),
    "研发>" + "👨‍👩‍👧‍👦".repeat(20),
  );
  for (const bad of [
    "missing format",
    "研发>" + "字".repeat(21),
    "[]summary",
    "[研发]",
    "研发>一\n研发>二",
    "研发>bad\tname",
  ])
    assert.throws(() => validateSessionTitle(bad));
});

test("an accepted title with a failed checkpoint can be confirmed again without generating a new suggestion", async () => {
  const s = setup({ renameFailsOnce: true }),
    job = s.call(startNaming, input);
  await s.finish(job.jobId);
  await assert.rejects(
    () => s.call(applyNaming, { ...scope, jobId: job.jobId }),
    /checkpoint failed/,
  );
  assert.equal(s.call(resumeNaming).job.jobId, job.jobId);
  await s.call(applyNaming, { ...scope, jobId: job.jobId });
  assert.equal(s.call(resumeNaming).job, null);
  assert.equal(s.calls.model.length, 1);
  s.dispose();
});
test("background naming uses final dialogue and editable requirements without renaming", async () => {
  const s = setup(),
    job = s.call(startNaming, input);
  assert.equal((await s.finish(job.jobId)).title, "研发>草稿归档交互优化");
  assert.equal(s.title(), "Original");
  assert.equal(s.calls.rename.length, 0);
  const { prompt, signal } = s.calls.model[0];
  assert.match(prompt, /突出草稿归档/);
  assert.match(prompt, /已完成归档优化/);
  assert.doesNotMatch(prompt, /进度说明|未完成回复/);
  assert.equal(signal.aborted, false);
  assert.equal(s.call(resumeNaming).job.jobId, job.jobId);
  await Promise.all([
    s.call(applyNaming, { ...scope, jobId: job.jobId }),
    s.call(applyNaming, { ...scope, jobId: job.jobId }),
  ]);
  assert.equal(s.calls.rename.length, 1);
  assert.equal(s.title(), "研发>草稿归档交互优化");
  assert.equal(s.call(resumeNaming).job, null);
  s.dispose();
});
test("replayed requests share a worker and changed requirements require a fresh key", async () => {
  const s = setup(),
    job = s.call(startNaming, input);
  assert.deepEqual(s.call(startNaming, input), job);
  assert.throws(
    () => s.call(startNaming, { ...input, instructions: "different" }),
    /已改变/,
  );
  await s.finish(job.jobId);
  assert.equal(s.calls.model.length, 1);
  s.dispose();
});
test("cancel-before-start, running cancellation and service shutdown discard late output", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const s = setup({ gate });
  await s.call(cancelNaming, input);
  const before = s.call(startNaming, input);
  assert.equal(s.read(before.jobId).status, "cancelled");
  assert.equal(s.calls.model.length, 0);
  const next = s.call(startNaming, { ...input, requestKey: "next" });
  await delay(0);
  await s.call(cancelNaming, { ...input, requestKey: "next" });
  assert.equal(s.calls.model[0].signal.aborted, true);
  release();
  assert.equal((await s.finish(next.jobId)).status, "cancelled");
  assert.equal(s.read(next.jobId).title, undefined);
  await assert.rejects(
    () => s.call(applyNaming, { ...scope, jobId: next.jobId }),
    /尚无/,
  );
  assert.equal(s.call(resumeNaming).job, null);
  s.dispose();
  const stopped = setup({ gate: new Promise(() => {}) });
  stopped.call(startNaming, input);
  await delay(0);
  stopped.dispose();
  assert.equal(stopped.calls.model[0].signal.aborted, true);
  assert.throws(() => stopped.call(startNaming, input), /已停止/);
});
test("invalid output, changed titles, archived or moved sessions cannot be applied", async () => {
  const bad = setup({ answer: "研发>" + "字".repeat(21) }),
    job = bad.call(startNaming, input);
  assert.equal((await bad.finish(job.jobId)).status, "error");
  await assert.rejects(
    () => bad.call(applyNaming, { ...scope, jobId: job.jobId }),
    /尚无/,
  );
  bad.dispose();
  for (const mutate of [
    (s) => s.changeTitle("Changed elsewhere"),
    (s) => s.archive(),
    (s) => s.move(),
  ]) {
    const s = setup(),
      current = s.call(startNaming, input);
    await s.finish(current.jobId);
    mutate(s);
    await assert.rejects(() =>
      s.call(applyNaming, { ...scope, jobId: current.jobId }),
    );
    assert.equal(s.calls.rename.length, 0);
    s.dispose();
  }
});
test("scope checks and latest-job recovery prevent stale suggestions resurfacing", async () => {
  const s = setup(),
    first = s.call(startNaming, input);
  await s.finish(first.jobId);
  assert.throws(
    () =>
      s.call(readNaming, {
        ...scope,
        workspaceId: "other",
        jobId: first.jobId,
      }),
    /过期/,
  );
  assert.equal(
    s.call(resumeNaming, { ...scope, workspaceId: "other" }).job,
    null,
  );
  const next = s.call(startNaming, {
    ...input,
    requestKey: "latest",
    instructions: "",
  });
  await s.finish(next.jobId);
  assert.ok(
    s.calls.model[1].prompt.includes(
      JSON.stringify(DEFAULT_NAMING_INSTRUCTIONS),
    ),
  );
  await s.call(applyNaming, { ...scope, jobId: next.jobId });
  assert.equal(s.call(resumeNaming).job, null);
  s.dispose();
});
