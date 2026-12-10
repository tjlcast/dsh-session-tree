import { defineRpc } from "./rpc";
import { z } from "zod";
export const draftSchema = z.object({
  id: z.string(),
  text: z.string(),
  applyAffixes: z.boolean().optional(),
  archiveAfterSend: z.boolean().optional(),
  prefix: z.string().optional(),
  suffix: z.string().optional(),
  revision: z.number(),
  updatedAt: z.string(),
  editedAt: z.string().optional(),
  delivery: z.enum(["draft", "sending", "sent", "uncertain"]).optional(),
  sentAt: z.string().optional(),
  archivedAt: z.string().optional(),
  sendCount: z.number().optional(),
});
export type Draft = z.infer<typeof draftSchema>;
const scope = { workspaceId: z.string().min(1), agentId: z.string().min(1) };
export const listDrafts = defineRpc({
  name: "drafts.list",
  input: z.object(scope),
  output: z.object({
    drafts: z.array(draftSchema),
    settings: z.object({
      prefix: z.string(),
      suffix: z.string(),
      revision: z.number(),
    }),
  }),
});
export const createDraft = defineRpc({
  name: "drafts.create",
  input: z.object(scope),
  output: draftSchema,
});
export const saveDraft = defineRpc({
  name: "drafts.save",
  input: z.object({
    ...scope,
    id: z.string(),
    text: z.string(),
    applyAffixes: z.boolean().optional(),
    archiveAfterSend: z.boolean().optional(),
    prefix: z.string().optional(),
    suffix: z.string().optional(),
    revision: z.number(),
  }),
  output: draftSchema,
});
export const deleteDraft = defineRpc({
  name: "drafts.delete",
  input: z.object({ ...scope, id: z.string(), revision: z.number() }),
  output: z.object({ ok: z.boolean() }),
});
export const clearDrafts = defineRpc({
  name: "drafts.clear",
  input: z.object({
    ...scope,
    archived: z.boolean().optional(),
    expected: z.array(z.object({ id: z.string(), revision: z.number() })),
  }),
  output: z.object({ ok: z.boolean() }),
});

export const sendDraft = defineRpc({
  name: "drafts.send",
  input: z.object({
    ...scope,
    id: z.string(),
    revision: z.number(),
    archive: z.boolean().optional(),
    affixRevision: z.number().optional(),
  }),
  output: draftSchema,
});

export const restoreDraft = defineRpc({
  name: "drafts.restore",
  input: z.object({ ...scope, id: z.string(), revision: z.number() }),
  output: draftSchema,
});

export const saveAffixes = defineRpc({
  name: "drafts.affixes",
  input: z.object({
    ...scope,
    prefix: z.string(),
    suffix: z.string(),
    revision: z.number(),
  }),
  output: z.object({
    prefix: z.string(),
    suffix: z.string(),
    revision: z.number(),
  }),
});
export const archiveDraft = defineRpc({
  name: "drafts.archive",
  input: z.object({ ...scope, id: z.string(), revision: z.number() }),
  output: draftSchema,
});
export const archiveAllDrafts = defineRpc({
  name: "drafts.archive-all",
  input: z.object({
    ...scope,
    expected: z.array(z.object({ id: z.string(), revision: z.number() })),
  }),
  output: z.object({ drafts: z.array(draftSchema) }),
});
