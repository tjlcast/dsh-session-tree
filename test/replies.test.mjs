import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require = createRequire(import.meta.url),
  exports = {};
const source = ts.transpileModule(
  readFileSync(new URL("../server/replies.ts", import.meta.url), "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  },
).outputText;
vm.runInNewContext(source, {
  exports,
  require: (name) => (name.startsWith("node:") ? require(name) : {}),
});
const lastText = exports.lastText;
test("preview uses last nonempty assistant text, excluding user and tools", () => {
  const result = lastText([
    { type: "assistant_message", text: "earlier" },
    { type: "assistant_message", text: " final ", messageId: "m1" },
    { type: "tool_call", text: "tool" },
    { type: "user_message", text: "question" },
    { type: "assistant_message", text: " " },
  ]);
  assert.equal(result.text, "final");
});
test("read version stays stable for same reply and changes for new replies or text", () => {
  const a = lastText([
    { type: "assistant_message", text: "reply", messageId: "1" },
  ]);
  assert.equal(
    a.version,
    lastText([{ type: "assistant_message", text: "reply", messageId: "1" }])
      .version,
  );
  assert.notEqual(
    a.version,
    lastText([{ type: "assistant_message", text: "reply", messageId: "2" }])
      .version,
  );
  assert.notEqual(
    a.version,
    lastText([{ type: "assistant_message", text: "new", messageId: "1" }])
      .version,
  );
});
test("full long reply is preserved and no reply has no unread version", () => {
  const text = "long reply\n".repeat(10000).trim();
  assert.equal(lastText([{ type: "assistant_message", text }]).text, text);
  assert.equal(lastText([{ type: "tool_call" }]).version, "");
});
