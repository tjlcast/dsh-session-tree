import { readFile, writeFile, rename } from "node:fs/promises";
import { readLinks, writeLink, moveNode } from "../shared/lineage";
import { assertParent, reorder, type Edge } from "../shared/tree";
import type { Server, SessionHost } from "./contracts";

type State = {
  links: { child: string; parent: string | null }[];
  order: string[];
};
const empty = (): State => ({ links: [], order: [] });

export function registerLineage(server: Server) {
  const path = server.dataPath("lineage.json");
  let serial = Promise.resolve();
  async function read(): Promise<Record<string, State>> {
    try {
      return JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        return Object.create(null);
      throw error;
    }
  }
  async function merge(host: SessionHost, workspaceId: string, state: State) {
    const { sessions } = await host.catalog();
    const members = sessions.filter(
      (session) => session.workspaceId === workspaceId,
    );
    const manual = new Map(
      state.links.map((link) => [link.child, link.parent]),
    );
    const edges: Edge[] = [];
    for (const session of members) {
      const child = session.id;
      const parent = manual.has(child)
        ? manual.get(child)
        : session.forkParentId;
      if (parent)
        edges.push({
          child,
          parent,
          source: manual.has(child) ? "manual" : "auto",
        });
    }
    return { edges, order: state.order };
  }
  server.handle(readLinks, async ({ workspaceId }, { host }) => {
    await serial;
    return merge(host, workspaceId, (await read())[workspaceId] ?? empty());
  });
  async function save(
    input: {
      workspaceId: string;
      child: string;
      parent: string | null;
      before?: string | null;
      siblings?: string[];
    },
    { host }: { host: SessionHost },
  ) {
    const task = serial.then(async () => {
      const { workspaceId, child, parent, siblings, before } = input;
      const { sessions } = await host.catalog();
      const members = new Set(
        sessions
          .filter((row) => row.workspaceId === workspaceId)
          .map((row) => row.id),
      );
      if (
        [child, ...(parent ? [parent] : []), ...(siblings ?? [])].some(
          (id) => !members.has(id),
        )
      ) {
        throw new Error("会话不可用或不在当前工作空间");
      }
      const data = await read();
      const state = data[workspaceId] ?? empty();
      const { edges } = await merge(host, workspaceId, state);
      assertParent(child, parent, edges);
      const parentOf = (id: string) =>
        edges.find((edge) => edge.child === id)?.parent ?? null;
      if (before && !siblings?.includes(before))
        throw new Error("排序目标已改变，请重试");
      if (siblings?.some((id) => parentOf(id) !== parent))
        throw new Error("列表关系已改变，请刷新后重试");
      if (!siblings || parentOf(child) !== parent) {
        state.links = state.links.filter((link) => link.child !== child);
        state.links.push({ child, parent });
      }
      if (siblings)
        state.order = reorder(
          [...new Set([...state.order, ...siblings, child])],
          child,
          before ?? null,
        );
      Object.defineProperty(data, workspaceId, {
        value: state,
        enumerable: true,
        configurable: true,
        writable: true,
      });
      await writeFile(path + ".tmp", JSON.stringify(data), { mode: 0o600 });
      await rename(path + ".tmp", path);
      return merge(host, workspaceId, state);
    });
    serial = task.then(
      () => {},
      () => {},
    );
    return task;
  }
  server.handle(writeLink, save);
  server.handle(moveNode, save);
}
