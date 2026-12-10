import { defineRpc } from "./rpc";
import { z } from "zod";
export const transcript = defineRpc({
  name: "transcript.read",
  input: z.object({ workspaceId: z.string(), agentId: z.string() }),
  output: z.object({
    messages: z.array(
      z.object({ role: z.enum(["user", "assistant"]), text: z.string() }),
    ),
    text: z.string(),
    count: z.number(),
    pairs: z.number(),
    olderRounds: z.array(z.string()),
    olderText: z.string(),
    recentText: z.string(),
  }),
});
