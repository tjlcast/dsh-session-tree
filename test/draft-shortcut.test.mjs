import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
test("save shortcut applies only to focused editor, blocks browser save, supports command key and cleans up", () => {
  const exports = {},
    listeners = new Set(),
    input = {},
    window = {
      document: { activeElement: input },
      addEventListener: (name, f) => listeners.add(f),
      removeEventListener: (name, f) => listeners.delete(f),
    };
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(new URL("../client/web.ts", import.meta.url), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2020,
        },
      },
    ).outputText,
    { exports, window, require: () => ({ Platform: { OS: "web" } }) },
  );
  let saved = 0,
    prevented = 0,
    editor = null;
  const detach = exports.attachDraftSaveShortcut(
    () => editor,
    () => saved++,
  );
  function fire(extra = {}) {
    for (const f of listeners)
      f({
        key: "s",
        ctrlKey: true,
        preventDefault() {
          prevented++;
        },
        stopPropagation() {},
        ...extra,
      });
  }
  fire();
  assert.equal(saved, 0);
  editor = { contains: (node) => node === input };
  fire();
  fire({ ctrlKey: false, metaKey: true, key: "S" });
  assert.equal(saved, 2);
  fire({ repeat: true });
  assert.equal(saved, 2);
  assert.equal(prevented, 3);
  window.document.activeElement = {};
  fire();
  assert.equal(saved, 2);
  window.document.activeElement = input;
  fire({ isComposing: true });
  fire({ shiftKey: true });
  assert.equal(prevented, 3);
  detach();
  assert.equal(listeners.size, 0);
});
