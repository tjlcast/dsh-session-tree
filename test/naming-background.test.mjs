import { DEFAULT_NAMING_INSTRUCTIONS } from "../shared/naming.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
function harness({ resumeJob = null } = {}) {
  const slots = [],
    effects = [],
    timers = new Map(),
    calls = { start: 0, cancel: 0, apply: 0, toasts: [] };
  let at = 0,
    dirty = false,
    view,
    timerId = 0,
    jobStatus = "running",
    resuming = resumeJob;
  const rpc = {
    start: async () => {
      calls.start++;
      return { jobId: "job" };
    },
    read: async () =>
      jobStatus === "running"
        ? { status: "running" }
        : { status: "done", title: "[功能]后台命名" },
    resume: async () => ({ job: resuming }),
    cancel: async () => {
      calls.cancel++;
      return { ok: true };
    },
    apply: async () => {
      calls.apply++;
      return { title: "[功能]后台命名" };
    },
  };
  const react = {
    useState: (initial) => {
      const i = at++;
      if (!(i in slots)) slots[i] = initial;
      return [
        slots[i],
        (value) => {
          const next = typeof value === "function" ? value(slots[i]) : value;
          if (!Object.is(next, slots[i])) {
            slots[i] = next;
            dirty = true;
          }
        },
      ];
    },
    useRef: (initial) => {
      const i = at++;
      if (!(i in slots)) slots[i] = { current: initial };
      return slots[i];
    },
    useEffect: (fn, deps) => {
      const i = at++,
        previous = slots[i];
      if (!previous || deps.some((d, j) => !Object.is(d, previous.deps[j]))) {
        effects.push(() => {
          previous?.cleanup?.();
          slots[i] = { deps, cleanup: fn() };
        });
      }
    },
  };
  const element = (type, props) => ({ type, props });
  const Modal = "Modal";
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(
        new URL("../client/session-rename.tsx", import.meta.url),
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
      setTimeout: (fn) => {
        const id = ++timerId;
        timers.set(id, fn);
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
      require: (name) => {
        if (name === "react") return react;
        if (name === "react/jsx-runtime")
          return { jsx: element, jsxs: element };
        if (name === "@tanstack/react-query")
          return {
            useQueryClient: () => ({ invalidateQueries: async () => {} }),
          };
        if (name === "./host") return { useRpc: (key) => rpc[key] };
        if (name === "./ui")
          return {
            View: "View",
            Text: "Text",
            Pressable: "Pressable",
            ActivityIndicator: "ActivityIndicator",
            Icon: "Icon",
            Modal,
            TextInput: "TextInput",
            useToast: () => ({
              show: (text, options) => calls.toasts.push({ text, ...options }),
            }),
          };
        if (name.includes("copy-action")) return { IconAction: "IconAction" };
        return {
          startNaming: "start",
          readNaming: "read",
          resumeNaming: "resume",
          applyNaming: "apply",
          cancelNaming: "cancel",
          DEFAULT_NAMING_INSTRUCTIONS,
        };
      },
    },
  );
  function render() {
    dirty = false;
    at = 0;
    view = exports.useSessionRename({
      agentId: "a",
      workspaceId: "w",
      title: "Original",
      colors: {},
    });
    while (effects.length) effects.shift()();
  }
  async function flush() {
    for (let i = 0; i < 50; i++) {
      await Promise.resolve();
      if (dirty) render();
    }
  }
  const nodes = (root) => {
    if (root === undefined || root === null) return [];
    if (Array.isArray(root)) return root.flatMap(nodes);
    if (typeof root !== "object") return [];
    return [root, ...nodes(root.props?.children)];
  };
  const text = (node) =>
    nodes(node)
      .filter((n) => n.type === "Text")
      .map((n) =>
        typeof n.props.children === "string" ? n.props.children : "",
      )
      .join(" ");
  function click(label, root = view.dialog) {
    const button = nodes(root).find(
      (n) =>
        (n.type === "Pressable" || n.type === "IconAction") &&
        (n.props.accessibilityLabel === label ||
          n.props.label === label ||
          text(n) === label),
    );
    assert.ok(button, `missing button ${label}`);
    assert.ok(!button.props.disabled);
    return button.props.onPress();
  }
  render();
  return {
    calls,
    flush,
    click,
    get view() {
      return view;
    },
    finish() {
      jobStatus = "done";
      for (const [id, fn] of [...timers]) {
        timers.delete(id);
        fn();
      }
    },
    unmount() {
      for (const slot of slots) slot?.cleanup?.();
    },
    nodes,
  };
}
test("closing dialog and unmounting never stop background naming; explicit stop does", async () => {
  const h = harness();
  await h.flush();
  h.view.dialog.props.onOpenChange(true);
  await h.flush();
  h.click("生成命名建议");
  await h.flush();
  assert.equal(h.calls.start, 1);
  h.view.dialog.props.onOpenChange(false);
  await h.flush();
  assert.equal(h.view.dialog.props.open, false);
  assert.equal(h.calls.cancel, 0);
  h.click("查看后台命名任务", h.view.proposal);
  await h.flush();
  assert.equal(h.view.dialog.props.open, true);
  h.click("停止 AI 命名处理");
  await h.flush();
  assert.equal(h.calls.cancel, 1);
  assert.equal(h.calls.apply, 0);
  const second = harness();
  await second.flush();
  second.click("生成命名建议");
  await second.flush();
  second.unmount();
  assert.equal(second.calls.cancel, 0);
});
test("hidden dialog still receives suggestion without renaming and retains confirmation controls", async () => {
  const h = harness();
  await h.flush();
  h.click("生成命名建议");
  await h.flush();
  h.view.dialog.props.onOpenChange(false);
  await h.flush();
  h.finish();
  await h.flush();
  assert.equal(h.view.dialog.props.open, false);
  assert.equal(h.calls.cancel, 0);
  assert.equal(h.calls.apply, 0);
  assert.ok(
    h.nodes(h.view.proposal).some((n) => n.props.children === "[功能]后台命名"),
  );
  h.click("确认使用新会话名称", h.view.proposal);
  await h.flush();
  assert.equal(h.calls.apply, 1);
});
test("remounted panel restores existing background work instead of creating a new model task", async () => {
  const h = harness({
    resumeJob: {
      jobId: "job",
      requestKey: "existing",
      instructions: "preserved input",
      status: "running",
    },
  });
  await h.flush();
  assert.ok(h.view.proposal);
  assert.equal(h.calls.start, 0);
  h.finish();
  await h.flush();
  assert.ok(
    h.nodes(h.view.proposal).some((n) => n.props.children === "[功能]后台命名"),
  );
  assert.equal(h.calls.start, 0);
  assert.equal(h.calls.apply, 0);
});

test("new naming dialogs contain the exact editable default requirements", async () => {
  const h = harness();
  await h.flush();
  const input = h
    .nodes(h.view.dialog)
    .find((node) => node.type === "TextInput");
  assert.equal(input.props.value, DEFAULT_NAMING_INSTRUCTIONS);
});
