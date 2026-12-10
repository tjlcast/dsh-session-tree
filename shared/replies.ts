import { defineRpc } from "./rpc";
import { z } from "zod";
export const latestReply = defineRpc({
  name: "replies.latest",
  input: z.object({ workspaceId: z.string(), agentId: z.string() }),
  output: z.object({
    text: z.string(),
    version: z.string(),
    unread: z.boolean(),
  }),
});
export const readReply = defineRpc({
  name: "replies.read",
  input: z.object({
    workspaceId: z.string(),
    agentId: z.string(),
    version: z.string(),
  }),
  output: z.object({ ok: z.boolean() }),
});
