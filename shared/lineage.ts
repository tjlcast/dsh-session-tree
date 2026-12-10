import { defineRpc } from "./rpc";
import { z } from "zod";
const edge = z.object({
  child: z.string().min(1),
  parent: z.string().min(1),
  source: z.enum(["manual", "auto"]).optional(),
});
const output = z.object({
  edges: z.array(edge),
  order: z.array(z.string()).default([]),
});
export const readLinks = defineRpc({
  name: "lineage.read",
  input: z.object({ workspaceId: z.string().min(1) }),
  output,
});
export const writeLink = defineRpc({
  name: "lineage.write",
  input: z.object({
    workspaceId: z.string().min(1),
    child: z.string().min(1),
    parent: z.string().nullable(),
  }),
  output,
});
export const moveNode = defineRpc({
  name: "lineage.move",
  input: z.object({
    workspaceId: z.string().min(1),
    child: z.string().min(1),
    parent: z.string().nullable(),
    before: z.string().nullable(),
    siblings: z.array(z.string()),
  }),
  output,
});
