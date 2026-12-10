import type { Server } from "./contracts";
import { readFile, writeFile, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
import { latestReply, readReply } from "../shared/replies";
export function lastText(
  items: ReadonlyArray<{ type: string; text?: string; messageId?: string }>,
) {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.type === "assistant_message" && item.text?.trim()) {
      const text = item.text.trim();
      return {
        text,
        version: createHash("sha256")
          .update((item.messageId || "") + "\0" + text)
          .digest("hex"),
      };
    }
  }
  return { text: "", version: "" };
}
export function registerReplies(server: Server) {
  const path = server.dataPath("reply-read-state.json");
  let serial = Promise.resolve();
  async function load(): Promise<Record<string, string>> {
    try {
      return JSON.parse(await readFile(path, "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw e;
    }
  }
  async function mutate(work: (state: Record<string, string>) => void) {
    const p = serial.then(async () => {
      const state = await load(),
        before = JSON.stringify(state);
      work(state);
      if (JSON.stringify(state) === before) return;
      await writeFile(path + ".tmp", JSON.stringify(state), { mode: 0o600 });
      await rename(path + ".tmp", path);
    });
    serial = p.catch(() => {});
    return p;
  }
  server.handle(latestReply, async ({ workspaceId, agentId }, context) => {
    const { items, activeTurnId } = await context.host.history({
      workspaceId,
      agentId,
    });
    const reply = lastText(
      items.filter((item) => !activeTurnId || item.turnId !== activeTurnId),
    );
    const key = JSON.stringify([workspaceId, agentId]);
    // Existing replies form the initial read baseline; later versions are unread.
    await mutate((state) => {
      if (state[key] === undefined) state[key] = reply.version;
    });
    const state = await load();
    return {
      ...reply,
      unread: !!reply.version && state[key] !== reply.version,
    };
  });
  server.handle(
    readReply,
    async ({ workspaceId, agentId, version }, context) => {
      await context.host.session({ workspaceId, agentId });
      await mutate((state) => {
        state[JSON.stringify([workspaceId, agentId])] = version;
      });
      return { ok: true };
    },
  );
}
