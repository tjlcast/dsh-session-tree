import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { catalog, sendMessage, sessionDetails } from "./shared/catalog";
import { RPC_PREFIX } from "./shared/rpc";
import { createSessionHost, type DshServices } from "./server/dsh";
import type { Server } from "./server/contracts";
import { registerCompression } from "./server/compression";
import { registerNaming } from "./server/naming";
import { registerDrafts } from "./server/drafts";
import { registerFork } from "./server/fork";
import { forkRequests } from "./server/fork-requests";
import { registerLineage } from "./server/lineage";
import { registerReplies } from "./server/replies";
import { registerTranscript } from "./server/transcript";
import { registerWorkspaceFavorites } from "./server/workspaces";

type Result =
  | { ok: true; value: unknown }
  | { ok: false; error: { code: string; message: string; details: object } };
type Context = DshServices & {
  profileContext?: { home: string };
  effect(setup: () => () => void | Promise<void>, label: string): void;
  connection: {
    fetch: {
      register(route: {
        path: string;
        methods: ["POST"];
        requestBody: "buffered";
        fetch(request: Request): Promise<Response>;
      }): () => Promise<void>;
    };
  };
};

export const name = "dsh-session-tree";
export const inject = [
  "connection",
  "sessionController",
  "workspaceRegistry",
  "sessionPersistence",
  "sessions",
  "sessionProjectionCache",
  "agents",
  "fileUploads",
  "llm",
  "agentDefaultModel",
];

export async function apply(ctx: Context) {
  const root = join(
    ctx.profileContext?.home ??
      resolve(process.env.DSH_HOME || join(homedir(), ".dsh")),
    "session-tree",
  );
  await mkdir(root, { recursive: true, mode: 0o700 });
  const host = createSessionHost(
    ctx,
    forkRequests(join(root, "fork-requests")),
  );
  const handlers = new Map<string, (input: unknown) => Promise<unknown>>();
  const server: Server = {
    dataPath: (name) => join(root, name),
    handle(rpc, handler) {
      handlers.set(RPC_PREFIX + rpc.name, async (input) =>
        rpc.output.parse(await handler(rpc.input.parse(input), { host })),
      );
    },
  };
  server.handle(catalog, () => host.catalog());
  server.handle(sessionDetails, (input) => host.details(input));
  server.handle(sendMessage, async (input) => {
    await host.send(input, input.text);
    return { ok: true as const };
  });
  registerWorkspaceFavorites(server);
  registerLineage(server);
  registerReplies(server);
  registerTranscript(server);
  registerFork(server);
  ctx.effect(() => registerDrafts(server, host), name + ".drafts");
  ctx.effect(() => registerCompression(server), name + ".compression");
  ctx.effect(() => registerNaming(server), name + ".naming");
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: "/api/session-tree.rpc",
        methods: ["POST"],
        requestBody: "buffered",
        async fetch(request) {
          if (
            request.headers.get("content-type")?.split(";")[0] !==
            "application/json"
          ) {
            return new Response(null, { status: 415 });
          }
          let body: {
            type?: string;
            rpcId?: string;
            method?: string;
            payload?: { endpoint?: string; input?: unknown };
          };
          try {
            body = await request.json();
          } catch {
            return new Response(null, { status: 400 });
          }
          if (
            !body ||
            body.type !== "client-request" ||
            body.method !== "session-tree.rpc" ||
            typeof body.rpcId !== "string" ||
            typeof body.payload?.endpoint !== "string"
          ) {
            return new Response(null, { status: 400 });
          }
          let result: Result;
          try {
            const handler = handlers.get(body.payload.endpoint);
            if (!handler) throw new Error("Unknown session navigator endpoint");
            result = { ok: true, value: await handler(body.payload.input) };
          } catch (error) {
            result = {
              ok: false,
              error: {
                code: "session-tree/request-failed",
                message: error instanceof Error ? error.message : String(error),
                details: {},
              },
            };
          }
          return Response.json(
            { type: "server-response", rpcId: body.rpcId, result },
            {
              headers: { "cache-control": "no-store" },
            },
          );
        },
      }),
    name + ".rpc",
  );
}
