import { z } from "zod";
import { defineRpc } from "./rpc";

const session = z.object({
  id: z.string(),
  hostId: z.string(),
  workspaceId: z.string(),
  title: z.string(),
  status: z.enum(["idle", "running", "initializing", "archived"]),
  archivedAt: z.number().optional(),
  lastActivityAt: z.number(),
  parentAgentId: z.string().optional(),
  forkParentId: z.string().optional(),
  lastCompletedTurnAt: z.number().optional(),
  cwd: z.string().optional(),
  background: z.boolean().optional(),
});
const workspace = z.object({
  id: z.string(),
  title: z.string(),
  name: z.string(),
  directory: z.string(),
  projectName: z.string().optional(),
  path: z.string().optional(),
});
export const catalog = defineRpc({
  name: "catalog",
  input: z.object({}),
  output: z.object({
    sessions: z.array(session),
    workspaces: z.array(workspace),
  }),
});
export const sessionDetails = defineRpc({
  name: "sessions.details",
  input: z.object({ workspaceId: z.string(), agentId: z.string() }),
  output: z.object({
    parentId: z.string().optional(),
    forkAtSeq: z.number().int().min(0).optional(),
  }),
});
export const sendMessage = defineRpc({
  name: "sessions.send",
  input: z.object({
    workspaceId: z.string(),
    agentId: z.string(),
    text: z.string().min(1),
  }),
  output: z.object({ ok: z.literal(true) }),
});
export type SessionSummary = z.infer<typeof session>;
export type Workspace = z.infer<typeof workspace>;
