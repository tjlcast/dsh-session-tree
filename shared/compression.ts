import { defineRpc } from "./rpc";
import { z } from "zod";
const status = z.enum(["running", "stopping", "cancelled", "done", "error"]);
const scope = { workspaceId: z.string().min(1), agentId: z.string().min(1) };
export const startCompression = defineRpc({
  name: "transcript.compress",
  input: z.object({
    ...scope,
    text: z.string().min(1),
    recentText: z.string(),
    keepPairs: z.number().int().min(0).default(6),
    requestKey: z.string().min(1),
  }),
  output: z.object({ jobId: z.string() }),
});
export const readCompression = defineRpc({
  name: "transcript.compression",
  input: z.object({ ...scope, jobId: z.string().min(1) }),
  output: z.object({
    status: status,
    text: z.string().optional(),
    error: z.string().optional(),
  }),
});

export const cancelCompression = defineRpc({
  name: "transcript.cancel",
  input: z.object({ ...scope, requestKey: z.string().min(1) }),
  output: z.object({ status }),
});
