import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
class Target {
  listeners = new Map();
  style = {};
  captures = [];
  addEventListener(name, fn) {
    const list = this.listeners.get(name) || new Set();
    list.add(fn);
    this.listeners.set(name, list);
  }
  removeEventListener(name, fn) {
    this.listeners.get(name)?.delete(fn);
  }
  setPointerCapture(id) {
    this.captures.push(id);
  }
  releasePointerCapture() {}
  fire(name, props = {}) {
    for (const fn of this.listeners.get(name) || [])
      fn({
        pointerId: 1,
        button: 0,
        clientX: 10,
        clientY: 20,
        preventDefault() {},
        ...props,
      });
  }
}
function setup() {
  const window = new Target(),
    exports = {};
  const source = ts.transpileModule(
    readFileSync(new URL("../client/web.ts", import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    },
  ).outputText;
  vm.runInNewContext(source, {
    exports,
    window,
    require: () => ({ Platform: { OS: "web" }, Linking: {} }),
  });
  return {
    attach: exports.attachDesktopDrag,
    outside: exports.attachOutsidePress,
    window,
  };
}
test("desktop gesture continues outside handle, uses viewport coordinates, ends once", () => {
  const { attach, window } = setup(),
    handle = new Target(),
    calls = [];
  const detach = attach(handle, {
    start: (x, y) => calls.push(["start", x, y]),
    move: (x, y) => calls.push(["move", x, y]),
    end: () => calls.push(["end"]),
    cancel: () => calls.push(["cancel"]),
  });
  handle.fire("pointerdown");
  window.fire("pointermove", { pointerId: 2 });
  window.fire("pointermove", { clientX: 300, clientY: 500 });
  window.fire("pointerup", { clientX: 300, clientY: 500 });
  window.fire("pointerup");
  assert.deepEqual(calls, [
    ["start", 10, 20],
    ["move", 300, 500],
    ["move", 300, 500],
    ["end"],
  ]);
  assert.deepEqual(handle.captures, [1]);
  detach();
  assert.equal(
    [...window.listeners.values()].reduce((n, s) => n + s.size, 0),
    0,
  );
});
test("pointer cancellation and unmount cancel active drag", () => {
  const { attach, window } = setup(),
    handle = new Target();
  let cancelled = 0;
  const detach = attach(handle, {
    start() {},
    move() {},
    end() {},
    cancel() {
      cancelled++;
    },
  });
  handle.fire("pointerdown");
  window.fire("pointercancel");
  assert.equal(cancelled, 1);
  handle.fire("pointerdown");
  detach();
  assert.equal(cancelled, 2);
});

test("outside press ignores group content and removes listener on cleanup", () => {
  const { outside, window } = setup();
  const input = {};
  let collapsed = 0;
  const detach = outside(
    { contains: (target) => target === input },
    () => collapsed++,
  );
  window.fire("pointerdown", { target: input });
  assert.equal(collapsed, 0);
  window.fire("pointerdown", { target: {} });
  assert.equal(collapsed, 1);
  detach();
  window.fire("pointerdown", { target: {} });
  assert.equal(collapsed, 1);
});

test("selected title text bypasses outside collapse while another title still collapses details", () => {
  const { outside, window } = setup();
  let collapsed = 0;
  const text = (id) => ({
    closest: (selector) =>
      selector === "[data-testid]" ? { getAttribute: () => id } : null,
  });
  const detach = outside(
    { contains: () => false },
    () => collapsed++,
    "selected-title",
  );
  window.fire("pointerdown", { target: text("selected-title") });
  assert.equal(collapsed, 0);
  window.fire("pointerdown", { target: text("other-title") });
  assert.equal(collapsed, 1);
  window.fire("pointerdown", { target: null });
  assert.equal(collapsed, 2);
  detach();
  window.fire("pointerdown", { target: text("other-title") });
  assert.equal(collapsed, 2);
});
