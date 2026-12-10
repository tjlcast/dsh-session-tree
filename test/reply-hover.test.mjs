import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
class Element {
  style = {};
  listeners = new Map();
  children = [];
  textContent = "";
  removed = false;
  addEventListener(n, f) {
    const s = this.listeners.get(n) || new Set();
    s.add(f);
    this.listeners.set(n, s);
  }
  removeEventListener(n, f) {
    this.listeners.get(n)?.delete(f);
  }
  fire(n, e = {}) {
    for (const f of this.listeners.get(n) || []) f({ target: this, ...e });
  }
  appendChild(e) {
    this.children.push(e);
  }
  contains(e) {
    return e === this || this.children.includes(e);
  }
  remove() {
    this.removed = true;
  }
  setAttribute() {}
  getBoundingClientRect() {
    return { left: 700, right: 900, top: 550, height: 100 };
  }
}
function setup() {
  const body = new Element(),
    window = new Element(),
    anchor = new Element(),
    exports = {},
    timers = new Map();
  let seq = 0;
  Object.assign(window, {
    innerWidth: 1000,
    innerHeight: 700,
    document: { body, createElement: () => new Element() },
  });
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
    require: () => ({ Platform: { OS: "web" } }),
    setTimeout: (f, ms) => {
      timers.set(++seq, { f, ms });
      return seq;
    },
    clearTimeout: (id) => timers.delete(id),
  });
  return {
    body,
    window,
    anchor,
    attach: exports.attachReplyHover,
    tick: (ms) => {
      for (const [id, t] of [...timers])
        if (t.ms === ms) {
          timers.delete(id);
          t.f();
        }
    },
  };
}
test("hover delays opening, retains full plain text, allows moving into popup and scrolling", () => {
  const s = setup(),
    text = "<script>plain text</script>\n" + "long\n".repeat(500);
  const detach = s.attach(s.anchor, text, {
    surface2: "white",
    foreground: "black",
    border: "gray",
  });
  s.anchor.fire("pointerenter");
  assert.equal(s.body.children.length, 0);
  s.tick(500);
  const popup = s.body.children[0];
  assert.equal(popup.textContent, text);
  assert.equal(popup.style.position, "fixed");
  s.anchor.fire("pointerleave");
  popup.fire("pointerenter");
  s.tick(180);
  assert.equal(popup.removed, false);
  s.window.fire("scroll", { target: popup });
  assert.equal(popup.removed, false);
  popup.fire("pointerleave");
  s.tick(180);
  assert.equal(popup.removed, true);
  detach();
});
test("escape dismisses and unmount cancels delayed hover", () => {
  const s = setup();
  const detach = s.attach(s.anchor, "reply", {
    surface2: "white",
    foreground: "black",
    border: "gray",
  });
  s.anchor.fire("pointerenter");
  s.tick(500);
  s.window.fire("keydown", { key: "Escape" });
  assert.equal(s.body.children[0].removed, true);
  s.anchor.fire("pointerenter");
  detach();
  s.tick(500);
  assert.equal(s.body.children.length, 1);
  assert.equal(
    [...s.window.listeners.values()].reduce((n, v) => n + v.size, 0),
    0,
  );
});
