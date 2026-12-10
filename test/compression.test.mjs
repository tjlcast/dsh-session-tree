import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { registerCompression } from "../server/compression.ts";
import {
  startCompression,
  readCompression,
  cancelCompression,
} from "../shared/compression.ts";

const scope = { workspaceId: "w", agentId: "a" };
const input = {
  ...scope,
  requestKey: "key",
  text: "early text",
  recentText: "literal recent",
  keepPairs: 3,
};
function setup(summarize) {
  const methods = new Map();
  const dispose = registerCompression({
    handle: (rpc, fn) => methods.set(rpc, fn),
  });
  const call = (rpc, payload) =>
    methods.get(rpc)(payload, { host: { summarize } });
  const read = () =>
    call(readCompression, { ...scope, jobId: input.requestKey });
  return { call, read, dispose };
}

test("only sends older text to the model and preserves recent dialogue and configured keep count", async () => {
  const calls = [];
  const fixture = setup(async (scope, prompt, signal) => {
    calls.push({ scope, prompt, signal });
    return "checkpoint";
  });
  fixture.call(startCompression, input);
  fixture.call(startCompression, { ...input, text: "replacement" });
  await delay(0);
  assert.equal(calls.length, 1);
  assert.match(calls[0].prompt, /early text/);
  assert.doesNotMatch(calls[0].prompt, /replacement|literal recent/);
  assert.match(
    fixture.read().text,
    /^checkpoint[\s\S]*最近 3 次[\s\S]*literal recent$/,
  );
  assert.throws(
    () =>
      fixture.call(readCompression, {
        workspaceId: "other",
        agentId: "a",
        jobId: "key",
      }),
    /失效/,
  );
  fixture.dispose();
});

test("stopping a running or not yet created job discards late results and blocks replay", async () => {
  let release,
    signal,
    calls = 0;
  const fixture = setup(async (_scope, _prompt, aborted) => {
    signal = aborted;
    calls++;
    return new Promise((resolve) => {
      release = resolve;
    });
  });
  fixture.call(cancelCompression, { ...scope, requestKey: "pending" });
  fixture.call(startCompression, { ...input, requestKey: "pending" });
  assert.equal(calls, 0);
  fixture.call(startCompression, input);
  assert.equal(calls, 1);
  assert.equal(fixture.call(cancelCompression, input).status, "stopping");
  assert.equal(signal.aborted, true);
  release("late model result");
  await delay(0);
  assert.equal(fixture.read().status, "cancelled");
  assert.equal(fixture.read().text, undefined);
  fixture.dispose();
});

test("model failures return errors, and keeping zero returns only the summary", async () => {
  let failed = true;
  const fixture = setup(async () => {
    if (failed) throw new Error("model unavailable");
    return "only summary";
  });
  fixture.call(startCompression, input);
  await delay(0);
  assert.equal(fixture.read().status, "error");
  assert.match(fixture.read().error, /model unavailable/);
  failed = false;
  fixture.call(startCompression, {
    ...input,
    requestKey: "retry",
    keepPairs: 0,
    recentText: "",
  });
  await delay(0);
  assert.equal(
    fixture.call(readCompression, { ...scope, jobId: "retry" }).text,
    "only summary",
  );
  fixture.dispose();
});
