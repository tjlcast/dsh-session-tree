import type { Server, HandlerContext, SessionHost } from "./contracts";
import { readFile, writeFile, rename } from "node:fs/promises";
import { startDeletedDraftCleanup } from "./deleted-drafts";
import { randomUUID } from "node:crypto";
import {
  listDrafts,
  createDraft,
  saveDraft,
  deleteDraft,
  clearDrafts,
  sendDraft,
  restoreDraft,
  saveAffixes,
  archiveDraft,
  archiveAllDrafts,
  type Draft,
} from "../shared/drafts";
export function composeDraft(
  draft: { text: string; applyAffixes?: boolean },
  settings: { prefix: string; suffix: string },
) {
  if (draft.applyAffixes === false) return draft.text;
  return [settings.prefix, draft.text, settings.suffix]
    .filter((part) => part.trim().length > 0)
    .join("\n\n");
}
export function checkRevision(drafts: Draft[], id: string, revision: number) {
  const draft = drafts.find((d) => d.id === id);
  if (!draft) throw new Error("草稿已删除，请刷新列表");
  if (draft.revision !== revision)
    throw new Error("草稿已在其他窗口修改，请保留本地文字并重新打开草稿");
  return draft;
}
export function registerDrafts(server: Server, host: SessionHost) {
  const path = server.dataPath("drafts.json");
  const localAgentIds = () => host.persistedIds();
  let serial = Promise.resolve();
  const inFlight = new Set<string>();
  type Settings = { prefix: string; suffix: string; revision: number };
  type Bucket = { drafts: Draft[]; settings: Settings };
  const empty = (): Bucket => ({
    drafts: [],
    settings: { prefix: "", suffix: "", revision: 0 },
  });
  async function load(): Promise<Record<string, Bucket>> {
    try {
      const data = JSON.parse(await readFile(path, "utf8"));
      for (const key of Object.keys(data)) {
        if (Array.isArray(data[key])) {
          const drafts = data[key] as Draft[];
          const previous = [...drafts]
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .find((d) => d.prefix || d.suffix);
          data[key] = {
            drafts,
            settings: {
              prefix: previous?.prefix || "",
              suffix: previous?.suffix || "",
              revision: 0,
            },
          };
        }
      }
      for (const bucket of Object.values(data) as Bucket[])
        for (const d of bucket.drafts) {
          d.editedAt ??= d.updatedAt;
          if (d.delivery === "sending" && !inFlight.has(d.id)) {
            d.delivery = "uncertain";
            d.revision++;
          }
        }
      return data;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw e;
    }
  }

  const stopCleanup = startDeletedDraftCleanup(localAgentIds, async (ids) => {
    const task = serial.then(async () => {
      const live = await localAgentIds(),
        data = await load();
      let changed = false;
      for (const [key, bucket] of Object.entries(data)) {
        const [, id] = JSON.parse(key) as [string, string];
        if (ids.has(id) && !live.has(id) && bucket.drafts.length) {
          bucket.drafts = [];
          changed = true;
        }
      }
      if (changed) {
        await writeFile(path + ".tmp", JSON.stringify(data), { mode: 0o600 });
        await rename(path + ".tmp", path);
      }
    });
    serial = task.catch(() => {});
    await task;
  });
  async function validate(
    input: { workspaceId: string; agentId: string },
    context: HandlerContext,
  ) {
    await context.host.session(input);
  }
  function mutate<T>(
    input: { workspaceId: string; agentId: string },
    context: HandlerContext,
    change: (drafts: Draft[], settings: Settings) => T,
  ): Promise<T> {
    let result: T;
    const task = serial.then(async () => {
      await validate(input, context);
      const data = await load(),
        key = JSON.stringify([input.workspaceId, input.agentId]),
        bucket = data[key] || empty();
      result = change(bucket.drafts, bucket.settings);
      data[key] = bucket;
      await writeFile(path + ".tmp", JSON.stringify(data), { mode: 0o600 });
      await rename(path + ".tmp", path);
    });
    serial = task.catch(() => {});
    return task.then(() => result!);
  }
  server.handle(listDrafts, async (input, context) => {
    await validate(input, context);
    await serial;
    return (
      (await load())[JSON.stringify([input.workspaceId, input.agentId])] ||
      empty()
    );
  });
  server.handle(saveAffixes, (input, context) =>
    mutate(input, context, (_drafts, settings) => {
      if (input.revision !== settings.revision)
        throw new Error("会话前后缀已在其他窗口修改，请重新打开后设置");
      settings.prefix = input.prefix;
      settings.suffix = input.suffix;
      settings.revision++;
      return { ...settings };
    }),
  );
  server.handle(createDraft, (input, context) =>
    mutate(input, context, (drafts) => {
      const now = new Date().toISOString();
      const d = {
        id: randomUUID(),
        text: "",
        applyAffixes: true,
        archiveAfterSend: true,
        revision: 1,
        updatedAt: now,
        editedAt: now,
      };
      drafts.unshift(d);
      return d;
    }),
  );
  server.handle(saveDraft, (input, context) =>
    mutate(input, context, (drafts) => {
      const d = checkRevision(drafts, input.id, input.revision);
      if (d.delivery === "sending") throw new Error("草稿正在发送，请稍后操作");
      d.delivery = "draft";
      delete d.sentAt;
      d.text = input.text;
      if (input.applyAffixes !== undefined) d.applyAffixes = input.applyAffixes;
      if (input.archiveAfterSend !== undefined)
        d.archiveAfterSend = input.archiveAfterSend;
      d.revision++;
      d.updatedAt = new Date().toISOString();
      d.editedAt = d.updatedAt;
      return d;
    }),
  );
  server.handle(sendDraft, async (input, context) => {
    const session = await context.host.session(input);
    if (
      session.archivedAt ||
      session.status === "running" ||
      session.status === "initializing"
    )
      throw new Error("会话已归档或正在运行");
    let registered = false;
    try {
      const pending = await mutate(input, context, (drafts, settings) => {
        if (
          input.affixRevision !== undefined &&
          input.affixRevision !== settings.revision
        )
          throw new Error("会话前后缀已改变，请重新打开后发送");
        const d = checkRevision(drafts, input.id, input.revision);
        if (d.delivery === "sending" || d.delivery === "uncertain")
          throw new Error("发送结果待核对，请先查看目标会话");
        if (!d.text.trim()) throw new Error("草稿内容不能为空");
        inFlight.add(d.id);
        registered = true;
        d.delivery = "sending";
        d.revision++;
        return { ...d, settings: { ...settings } };
      });
      try {
        await context.host.send(input, composeDraft(pending, pending.settings));
      } catch {
        await mutate(input, context, (drafts) => {
          const d = checkRevision(drafts, input.id, pending.revision);
          d.delivery = "uncertain";
          d.revision++;
          return d;
        });
        throw new Error("发送结果未确认，请先查看目标会话，避免重复发送");
      }
      return await mutate(input, context, (drafts) => {
        const d = checkRevision(drafts, input.id, pending.revision);
        d.delivery = "sent";
        d.sentAt = new Date().toISOString();
        d.updatedAt = d.sentAt;
        d.sendCount = (d.sendCount || 0) + 1;
        if (input.archive ?? pending.archiveAfterSend ?? true)
          d.archivedAt = d.sentAt;
        d.revision++;
        return d;
      });
    } finally {
      if (registered) inFlight.delete(input.id);
    }
  });
  server.handle(archiveDraft, (input, context) =>
    mutate(input, context, (drafts) => {
      const d = checkRevision(drafts, input.id, input.revision);
      if (d.delivery === "sending") throw new Error("草稿正在发送，请稍后归档");
      if (!d.archivedAt) {
        d.archivedAt = new Date().toISOString();
        d.updatedAt = d.archivedAt;
        d.revision++;
      }
      return d;
    }),
  );
  server.handle(archiveAllDrafts, (input, context) =>
    mutate(input, context, (drafts) => {
      const target = drafts.filter((d) => !d.archivedAt);
      if (
        target.length !== input.expected.length ||
        new Set(input.expected.map((d) => d.id)).size !== target.length
      )
        throw new Error("草稿箱已变化，请重新确认归档");
      for (const e of input.expected) {
        const d = checkRevision(target, e.id, e.revision);
        if (d.delivery === "sending")
          throw new Error("有草稿正在发送，请稍后归档");
      }
      const now = new Date().toISOString();
      for (const d of target) {
        d.archivedAt = now;
        d.updatedAt = now;
        d.revision++;
      }
      return { drafts };
    }),
  );
  server.handle(restoreDraft, (input, context) =>
    mutate(input, context, (drafts) => {
      const d = checkRevision(drafts, input.id, input.revision);
      if (d.delivery === "sending") throw new Error("正在发送，请稍后恢复");
      delete d.archivedAt;
      d.revision++;
      d.updatedAt = new Date().toISOString();
      return d;
    }),
  );
  server.handle(clearDrafts, (input, context) =>
    mutate(input, context, (drafts) => {
      const target = drafts.filter((d) => !!d.archivedAt === !!input.archived);
      if (
        target.length !== input.expected.length ||
        new Set(input.expected.map((d) => d.id)).size !== target.length
      )
        throw new Error("草稿列表已变化，请重新打开后确认清空");
      for (const d of input.expected) {
        const found = checkRevision(target, d.id, d.revision);
        if (found.delivery === "sending")
          throw new Error("有草稿正在发送，请稍后清空");
      }
      const ids = new Set(target.map((d) => d.id));
      for (let i = drafts.length - 1; i >= 0; i--)
        if (ids.has(drafts[i].id)) drafts.splice(i, 1);
      return { ok: true };
    }),
  );
  server.handle(deleteDraft, (input, context) =>
    mutate(input, context, (drafts) => {
      if (
        checkRevision(drafts, input.id, input.revision).delivery === "sending"
      )
        throw new Error("草稿正在发送，请稍后删除");
      drafts.splice(
        drafts.findIndex((d) => d.id === input.id),
        1,
      );
      return { ok: true };
    }),
  );
  return stopCleanup;
}
