import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";

const temp = await mkdtemp(join(tmpdir(), "dsh-session-tree-"));
const home = join(temp, "home");
const requests = [];
const model = createServer(async (req, res) => {
  if (req.url === "/v1/files" && req.method === "POST") {
    for await (const _ of req) {
      /* finish reading the upload */
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        id: "file-fixture",
        type: "file",
        filename: "chat-history.txt",
        mime_type: "text/plain",
        size_bytes: 24,
        created_at: "2026-01-01T00:00:00Z",
        downloadable: true,
      }),
    );
    return;
  }
  if (req.url !== "/v1/messages") {
    res.writeHead(404).end();
    return;
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  const input = JSON.parse(body);
  requests.push(input);
  const summary = JSON.stringify(input.system).includes(
    "Summarize the supplied transcript",
  );
  const answer = summary ? "Fixture checkpoint" : "Fixture assistant reply";
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
  });
  res.flushHeaders();
  const emit = (event) =>
    res.write(
      "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n",
    );
  emit({
    type: "message_start",
    message: {
      id: "msg-test",
      type: "message",
      role: "assistant",
      model: input.model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 4, output_tokens: 1 },
    },
  });
  if (summary && body.includes("fixture-slow-summary")) await delay(2_000);
  if (res.destroyed) return;
  emit({
    type: "content_block_start",
    index: 0,
    content_block: { type: "text", text: "" },
  });
  emit({
    type: "content_block_delta",
    index: 0,
    delta: { type: "text_delta", text: answer },
  });
  emit({ type: "content_block_stop", index: 0 });
  emit({
    type: "message_delta",
    delta: { stop_reason: "end_turn", stop_sequence: null },
    usage: { output_tokens: 4 },
  });
  emit({ type: "message_stop" });
  res.end();
});
await new Promise((resolve) => model.listen(0, "127.0.0.1", resolve));

const dshBin =
  process.env.DSH_BIN ||
  (process.platform === "win32"
    ? join(
        dirname(
          execFileSync("where.exe", ["dsh.cmd"], { encoding: "utf8" })
            .trim()
            .split(/\r?\n/)[0],
        ),
        "node_modules/@deepseek-ai/dsh/lib/bin.js",
      )
    : "dsh");
const dshCommand = dshBin.endsWith(".js") ? process.execPath : dshBin;
const dshArgs = dshBin.endsWith(".js") ? [dshBin] : [];
const env = {
  ...process.env,
  DSH_HOME: home,
  DEEPSEEK_API_KEY: "fixture-key",
  DEEPSEEK_BASE_URL: "http://127.0.0.1:" + model.address().port,
  DSH_TELEMETRY_OTLP_URL: "",
  DO_NOT_TRACK: "1",
};
const workspacePath = join(temp, "workspace");
const otherPath = join(temp, "other-workspace");
await Promise.all([mkdir(workspacePath), mkdir(otherPath)]);
const profile = "web";
const run = (...args) =>
  execFileSync(dshCommand, [...dshArgs, ...args], {
    encoding: "utf8",
    env,
    cwd: workspacePath,
    timeout: 60_000,
  });

let app,
  browser,
  output = "";
const clean = (s) => s.replace(/(https?:\/\/\S+)\?[^\s]+/g, "$1?[redacted]");
async function startHost() {
  output = "";
  app = spawn(dshCommand, [...dshArgs, profile, "--no-open", "--port", "0"], {
    env,
    cwd: workspacePath,
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [app.stdout, app.stderr])
    stream.on("data", (data) => {
      output += data;
    });
  let url;
  for (let tries = 0; tries < 150 && !url; tries++) {
    if (app.exitCode !== null) break;
    url = output.match(/dsh web:\s+(http[^\s]+)/)?.[1];
    if (!url) await delay(200);
  }
  assert.ok(url, "DSH did not start");
  return url;
}
async function stopHost() {
  if (!app || app.exitCode !== null || app.signalCode !== null) return;
  const ended = new Promise((resolve) => app.once("exit", resolve));
  app.kill();
  await Promise.race([ended, delay(3000)]);
  assert.ok(
    app.exitCode !== null || app.signalCode !== null,
    "DSH did not stop",
  );
}
try {
  run(profile, "--dump-default-config");
  await writeFile(
    join(home, "profiles", profile, "cordis.patch.yml"),
    "- id: session-telemetry-otel\n  disabled: true\n",
  );
  run(
    "plugin",
    "--profile",
    profile,
    "add",
    resolve("dsh-session-tree-1.0.0.tgz"),
  );
  const url = await startHost();
  const opts =
    process.platform === "win32" && !process.env.PLAYWRIGHT_CHROMIUM
      ? { channel: "msedge" }
      : {};
  browser = await chromium.launch(opts);
  const context = await browser.newContext({
    locale: "en-US",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const errors = [];
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning")
      errors.push(message.text().slice(0, 800));
  });
  await page.goto(url);
  await page.waitForLoadState("domcontentloaded");
  const rpc = (channel, method, payload) =>
    page.evaluate(
      async ({ channel, method, payload }) => {
        const response = await fetch(channel + "/" + method, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            type: "client-request",
            rpcId: crypto.randomUUID(),
            method,
            payload,
          }),
        });
        if (!response.ok) throw new Error(method + " HTTP " + response.status);
        const wire = await response.json();
        if (!wire.result.ok)
          throw new Error(method + ": " + wire.result.error.message);
        return wire.result.value;
      },
      { channel, method, payload },
    );
  const plugin = (method, payload = {}) =>
    rpc("api", "session-tree.rpc", {
      endpoint: "session-tree." + method,
      input: payload,
    });
  const native = (method, args) =>
    rpc("api", method.replace(".", "/"), { args });
  assert.deepEqual((await plugin("catalog")).sessions, []);
  console.log("DSH package installed and authenticated catalog reachable");
  const workspace = await native("workspace.create", {
    request: { path: workspacePath, title: "Fixture Workspace" },
  });
  const workspaceId = workspace.workspace.workspaceId;
  const other = await native("workspace.create", {
    request: { path: otherPath },
  });
  const otherId = other.workspace.workspaceId;
  const { sessionId } = await native("session.create", {
    request: { workspaceId: workspaceId },
  });
  assert.ok(sessionId);
  const renamed = await native("session.rename", {
    request: { sessionId, title: "Fixture Source" },
  });
  assert.equal(renamed.title, "Fixture Source");
  const sibling = await native("session.create", { request: { workspaceId } });
  await native("session.rename", {
    request: { sessionId: sibling.sessionId, title: "Fixture Sibling" },
  });
  const row = (await plugin("catalog")).sessions.find(
    (row) => row.id === sessionId,
  );
  assert.ok(row);
  console.log("DSH session created through native API");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.reload();

  assert.equal(row.workspaceId, workspaceId);
  const navButton = page
    .getByRole("button", { name: "\u4f1a\u8bdd\u5bfc\u822a", exact: true })
    .first();
  await navButton.click();
  await page
    .getByRole("textbox", { name: "\u641c\u7d22\u4f1a\u8bdd" })
    .waitFor();
  console.log("Native right sidebar and composer entry rendered");
  const scope = { workspaceId, agentId: sessionId };
  await plugin("replies.latest", scope);
  await plugin("sessions.send", { ...scope, text: "Fixture question one" });
  async function eventually(read, accept) {
    for (let i = 0; i < 100; i++) {
      const value = await read();
      if (accept(value)) return value;
      await delay(120);
    }
    throw new Error("Timed out waiting for DSH state");
  }
  const history = await eventually(
    () => plugin("transcript.read", scope),
    (value) => value.pairs === 1,
  );
  assert.match(
    history.text,
    /Fixture question one[\s\S]*Fixture assistant reply/,
  );
  console.log("Native model replied and transcript exported", requests.length);
  const fork = await plugin("sessions.fork", {
    ...scope,
    text: "Fixture fork question",
    requestKey: "fork-once",
  });
  console.log("Fork created", !!fork.agentId);
  assert.deepEqual(
    await plugin("sessions.fork", {
      ...scope,
      text: "Fixture fork question",
      requestKey: "fork-once",
    }),
    fork,
  );
  assert.equal(
    (await plugin("catalog")).sessions.find((x) => x.id === fork.agentId)
      .forkParentId,
    sessionId,
  );
  const links = await plugin("lineage.read", { workspaceId });
  assert.deepEqual(
    links.edges.find((edge) => edge.child === fork.agentId),
    { child: fork.agentId, parent: sessionId, source: "auto" },
  );
  await assert.rejects(
    () =>
      plugin("lineage.write", {
        workspaceId,
        child: sessionId,
        parent: fork.agentId,
      }),
    /自身或其子会话/,
  );
  await assert.rejects(
    () => plugin("drafts.list", { workspaceId: otherId, agentId: sessionId }),
    /工作空间/,
  );
  assert.equal((await plugin("replies.latest", scope)).unread, true);

  await page.getByRole("button", { name: "搜索和收藏 workspace" }).click();
  await page.getByRole("textbox", { name: "搜索 workspace" }).fill("workspace");
  await page
    .getByRole("button", { name: "收藏 workspace：workspace", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "收藏 workspace：other-workspace",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "查看 workspace：workspace", exact: true })
    .click();
  const selectSource = page.getByRole("button", {
    name: "Fixture Source",
    exact: true,
  });
  await expect(selectSource).toBeVisible();
  await expect(
    page.getByRole("button", { name: "新回复，点击标为已读" }).first(),
  ).toBeVisible();
  await selectSource.click();
  await expect(page.getByRole("textbox", { name: "消息内容" })).toBeVisible();
  await eventually(
    () => plugin("replies.latest", scope),
    (result) => !result.unread,
  );

  const drag = page.getByRole("button", { name: "长按拖动 Fixture Sibling" });
  const sourceRow = page.getByTestId("navigator-session-" + sessionId);
  const origin = await drag.boundingBox();
  await page.mouse.move(origin.x + 10, origin.y + origin.height / 2);
  await page.mouse.down();
  await delay(420);
  const destination = await sourceRow.boundingBox();
  await page.mouse.move(
    destination.x + 10,
    destination.y + destination.height / 2,
    { steps: 4 },
  );
  await page.mouse.up();
  await eventually(
    () => plugin("lineage.read", { workspaceId }),
    (value) =>
      value.edges.some(
        (edge) =>
          edge.child === sibling.sessionId &&
          edge.parent === sessionId &&
          edge.source === "manual",
      ),
  );
  await page.getByRole("button", { name: "折叠子会话 Fixture Source" }).click();
  await expect(
    page.getByRole("button", { name: "Fixture Sibling", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("textbox", { name: "搜索会话" }).fill("Fixture Sibling");
  await expect(
    page.getByRole("button", { name: "Fixture Sibling", exact: true }),
  ).toBeVisible();
  await expect(selectSource).toBeVisible();
  await page.getByRole("button", { name: "清除会话搜索" }).click();
  await page.getByRole("button", { name: "展开子会话 Fixture Source" }).click();

  await sourceRow.getByRole("button", { name: /^草稿箱，/ }).click();
  const draftDialog = page.getByRole("dialog", { name: "会话草稿" });
  await draftDialog.getByRole("button", { name: /新建草稿/ }).click();
  const draftInput = draftDialog.getByRole("textbox", { name: "草稿内容" });
  await draftInput.fill("Draft with fixture content");
  await draftInput.press("Control+s");
  await eventually(
    () => plugin("drafts.list", scope),
    (value) =>
      value.drafts.some((d) => d.text === "Draft with fixture content"),
  );
  await draftDialog.getByRole("button", { name: /会话共用前缀与后缀/ }).click();
  await draftDialog
    .getByRole("textbox", { name: "草稿自定义前缀" })
    .fill("PREFIX");
  await draftDialog
    .getByRole("textbox", { name: "草稿自定义后缀" })
    .fill("SUFFIX");
  await draftDialog.getByRole("button", { name: "保存会话前后缀" }).click();
  await draftDialog.getByRole("button", { name: "发送", exact: true }).click();
  await eventually(
    () => plugin("drafts.list", scope),
    (value) =>
      value.drafts[0]?.delivery === "sent" && value.drafts[0]?.archivedAt,
  );
  const withDraft = await eventually(
    () => plugin("transcript.read", scope),
    (value) => value.pairs === 2,
  );
  assert.match(
    withDraft.text,
    /PREFIX\n\nDraft with fixture content\n\nSUFFIX/,
  );
  await draftDialog.getByRole("button", { name: "已归档 (1)" }).click();
  await draftDialog.getByRole("button", { name: "恢复", exact: true }).click();
  await expect(draftInput).toBeEditable();
  await draftDialog.getByRole("button", { name: "归档所有草稿" }).click();
  await draftDialog.getByRole("button", { name: "确认归档全部" }).click();
  await draftDialog.getByRole("button", { name: "已归档 (1)" }).click();
  await draftDialog.getByRole("button", { name: "清空当前列表" }).click();
  await draftDialog.getByRole("button", { name: "确认清空" }).click();
  await expect(draftDialog.getByText("暂无已归档草稿。")).toBeVisible();
  await draftDialog.getByRole("button", { name: "关闭", exact: true }).click();
  await sourceRow.getByRole("button", { name: "复制对话文本" }).click();
  await eventually(
    () => page.evaluate(() => navigator.clipboard.readText()),
    (text) => text.includes("Draft with fixture content"),
  );

  for (let count = 3; count <= 8; count++) {
    await plugin("sessions.send", {
      ...scope,
      text: count === 5 ? "fixture-slow-summary" : "Fixture question " + count,
    });
    await eventually(
      () => plugin("transcript.read", scope),
      (value) => value.pairs === count,
    );
  }
  const snapshot = await plugin("transcript.read", scope);
  assert.equal(snapshot.pairs, 8);
  await sourceRow.getByRole("button", { name: "复制对话文本" }).click();
  const copyDialog = page.getByRole("dialog", { name: "复制对话文本" });
  await copyDialog
    .getByRole("textbox", { name: "原样保留最近问答对数", exact: true })
    .fill("3");
  await copyDialog
    .getByRole("textbox", { name: "AI 最多处理的较早问答对数", exact: true })
    .fill("1");
  await copyDialog
    .getByRole("button", { name: "AI 压缩后复制", exact: true })
    .click();
  await eventually(
    async () =>
      requests.some((value) =>
        JSON.stringify(value.system).includes(
          "Summarize the supplied transcript",
        ),
      ),
    Boolean,
  );
  await copyDialog
    .getByRole("button", { name: "停止 AI 处理", exact: true })
    .click();
  await expect(
    copyDialog.getByText("AI 处理已停止", { exact: true }),
  ).toBeVisible();
  assert.doesNotMatch(
    await page.evaluate(() => navigator.clipboard.readText()),
    /Fixture checkpoint/,
  );
  await copyDialog
    .getByRole("textbox", { name: "原样保留最近问答对数", exact: true })
    .fill("4");
  await copyDialog
    .getByRole("textbox", { name: "AI 最多处理的较早问答对数", exact: true })
    .fill("1");
  await copyDialog
    .getByRole("button", { name: "重新开始压缩", exact: true })
    .click();
  await expect(
    copyDialog.getByText("压缩完成，已复制", { exact: true }),
  ).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(
    copied,
    /Fixture checkpoint[\s\S]*最近 4 次[\s\S]*Fixture question 8/,
  );
  assert.doesNotMatch(copied, /Fixture question 4|Fixture question one/);
  const compressionRequests = requests.filter((value) =>
    JSON.stringify(value.system).includes("Summarize the supplied transcript"),
  );
  assert.equal(compressionRequests.length, 2);
  assert.match(
    JSON.stringify(compressionRequests[1].messages),
    /Fixture question 4/,
  );
  assert.doesNotMatch(
    JSON.stringify(compressionRequests[1].messages),
    /Fixture question 8/,
  );
  assert.ok(compressionRequests.every((value) => !value.tools?.length));
  await copyDialog
    .getByRole("button", { name: "关闭", exact: true })
    .last()
    .click();

  await page
    .getByRole("checkbox", { name: "分栏显示所有收藏（含当前）" })
    .click();
  await expect(
    page.getByRole("button", { name: "折叠 workspace：other-workspace" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "折叠 workspace：other-workspace" })
    .click();
  await expect(
    page.getByRole("button", { name: "展开 workspace：other-workspace" }),
  ).toBeVisible();
  await page.reload();
  await navButton.click();
  await expect(
    page.getByRole("button", { name: /查看收藏 workspace：other-workspace/ }),
  ).toBeVisible();
  assert.equal(
    (await plugin("lineage.read", { workspaceId })).edges.find(
      (edge) => edge.child === sibling.sessionId,
    ).source,
    "manual",
  );
  await page.goto("about:blank");
  await stopHost();
  await page.goto(await startHost());
  const persistedFavorites = await plugin("workspaces.favorites");
  assert.ok(persistedFavorites.favorites.some((w) => w.id === otherId));
  const restored = await plugin("drafts.list", scope);
  assert.equal(restored.settings.prefix, "PREFIX");
  assert.equal(restored.settings.suffix, "SUFFIX");
  assert.equal(restored.drafts.length, 0);
  assert.equal(
    (await plugin("lineage.read", { workspaceId })).edges.find(
      (e) => e.child === sibling.sessionId,
    ).source,
    "manual",
  );
  assert.deepEqual(
    await plugin("sessions.fork", {
      ...scope,
      text: "Fixture fork question",
      requestKey: "fork-once",
    }),
    fork,
  );
  await assert.rejects(
    () =>
      plugin("sessions.fork", {
        ...scope,
        text: "Changed prompt",
        requestKey: "fork-once",
      }),
    /另一条消息/,
  );
  assert.equal((await plugin("transcript.read", scope)).pairs, 8);
  console.log(
    "DSH restart preserved drafts settings, favorites, lineage and fork idempotency",
  );
  const nativeFork = await native("session.fork", { request: { sessionId } });
  const detail = await eventually(
    () =>
      plugin("sessions.details", {
        workspaceId,
        agentId: nativeFork.sessionId,
      }).catch(() => null),
    (result) => Number.isInteger(result?.forkAtSeq),
  );
  assert.equal(detail.parentId, sessionId);
  console.log("Native DSH fork marker was exposed by the session details");
  assert.deepEqual(pageErrors, []);
  console.log(
    "Browser verified workspace favorites, columns, drag, search, unread replies, drafts, clipboard and compression",
  );
  if (errors.length) console.log("Browser diagnostics:", errors);
} catch (error) {
  if (browser) {
    for (const context of browser.contexts())
      for (const page of context.pages()) {
        console.error(
          (
            await page
              .locator("body")
              .innerText({ timeout: 1000 })
              .catch(() => "")
          ).slice(0, 1300),
        );
      }
  }
  console.error(clean(output).slice(-8500));
  throw error;
} finally {
  await browser?.close();
  await stopHost();
  await new Promise((resolve) => {
    model.close(resolve);
    model.closeAllConnections();
  });
  await rm(temp, { recursive: true, force: true, maxRetries: 6 });
}
