import { defineRpc } from "./rpc";
import { z } from "zod";
export const forkMessage = defineRpc({
  name: "sessions.fork",
  input: z.object({
    workspaceId: z.string(),
    agentId: z.string(),
    text: z.string().min(1),
    requestKey: z.string().min(1),
  }),
  output: z.object({ agentId: z.string() }),
});
export function forkRequestKey() {
  return (
    "fork-" +
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2)
  );
}
