import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
function setup({ reduced = false } = {}) {
  const pending = [],
    cleanup = [],
    toasts = [],
    elements = [];
  const react = {
    useRef: (value) => ({ current: value }),
    useState: (value) => [value, () => {}],
    useEffect: (fn) => cleanup.push(fn()),
  };
  function element(x, y, width, height) {
    const node = {
      style: {},
      dataset: {},
      removed: false,
      setAttribute() {},
      append() {},
      remove() {
        this.removed = true;
      },
      getBoundingClientRect: () => ({
        left: x,
        top: y,
        right: x + width,
        bottom: y + height,
        width,
        height,
      }),
      animate() {
        let resolve, reject;
        const finished = new Promise((yes, no) => {
          resolve = yes;
          reject = no;
        });
        const animation = {
          finished,
          cancel: () => reject(Error("cancelled")),
          complete: resolve,
        };
        pending.push(animation);
        return animation;
      },
    };
    elements.push(node);
    return node;
  }
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(
        new URL("../client/archive-motion.tsx", import.meta.url),
        "utf8",
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
          target: ts.ScriptTarget.ES2020,
        },
      },
    ).outputText,
    {
      exports,
      console,
      setTimeout,
      clearTimeout,
      window: { matchMedia: () => ({ matches: reduced }) },
      document: { createElement: () => element(0, 0, 0, 0) },
      require: (name) =>
        name === "react"
          ? react
          : { useToast: () => ({ show: (...args) => toasts.push(args) }) },
    },
  );
  const motion = exports.useArchiveMotion({});
  motion.stageRef.current = element(10, 20, 500, 800);
  motion.listRef.current = element(10, 150, 400, 80);
  const card = element(30, 150, 172, 70);
  card.parentElement = element(30, 150, 172, 70);
  motion.cardRefs.current.set("draft", card);
  motion.archiveTabRef.current = element(130, 100, 110, 40);
  return {
    motion,
    pending,
    toasts,
    elements,
    unmount: () => cleanup.forEach((fn) => fn?.()),
  };
}
async function until(predicate) {
  for (let i = 0; i < 50; i++) {
    if (predicate()) return;
    await Promise.resolve();
  }
  throw Error("condition never occurred");
}
test("archive transfer waits for arrival before committing and then bounces the archive tab", async () => {
  const s = setup();
  let commits = 0;
  const done = s.motion.archive(
    [{ id: "draft", label: "idea" }],
    () => commits++,
  );
  assert.equal(s.pending.length, 2);
  assert.equal(commits, 0);
  for (const animation of s.pending.splice(0)) animation.complete();
  await until(() => s.pending.length === 1);
  assert.equal(commits, 1);
  assert.equal(s.toasts[0][1].variant, "success");
  s.pending.shift().complete();
  await done;
  s.unmount();
});
test("unmount cancels visual work while caching the confirmed archive exactly once", async () => {
  const s = setup();
  let commits = 0;
  const done = s.motion.archive(
    [{ id: "draft", label: "idea" }],
    () => commits++,
  );
  s.unmount();
  await done;
  assert.equal(commits, 1);
  assert.equal(s.toasts.length, 0);
  assert.ok(s.elements.at(-1).removed);
});
test("reduced motion skips animation and keeps batch feedback", async () => {
  const s = setup({ reduced: true });
  let commits = 0;
  await s.motion.archive(
    [
      { id: "draft", label: "one" },
      { id: "two", label: "two" },
    ],
    () => commits++,
  );
  assert.equal(commits, 1);
  assert.equal(s.pending.length, 0);
  assert.match(s.toasts[0][0], /2/);
  s.unmount();
});
