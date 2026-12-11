import { defineRpc } from "./rpc";
import { z } from "zod";
export const DEFAULT_NAMING_INSTRUCTIONS =
  "类型>会话概要\n类型有： 研发、闲聊、调研等等";
const scope = { workspaceId: z.string().min(1), agentId: z.string().min(1) };
const job = { ...scope, jobId: z.string().min(1) };
export const startNaming = defineRpc({
  name: "naming.start",
  input: z.object({
    ...scope,
    instructions: z.string().max(2000),
    requestKey: z.string().min(1),
  }),
  output: z.object({ jobId: z.string() }),
});
export const readNaming = defineRpc({
  name: "naming.read",
  input: z.object(job),
  output: z.object({
    status: z.enum(["running", "done", "cancelled", "error"]),
    title: z.string().optional(),
    originalTitle: z.string().optional(),
    error: z.string().optional(),
  }),
});
export const resumeNaming = defineRpc({
  name: "naming.resume",
  input: z.object(scope),
  output: z.object({
    job: z
      .object({
        jobId: z.string(),
        requestKey: z.string(),
        instructions: z.string(),
        status: z.enum(["running", "done", "error"]),
        title: z.string().optional(),
        error: z.string().optional(),
      })
      .nullable(),
  }),
});
export const applyNaming = defineRpc({
  name: "naming.apply",
  input: z.object(job),
  output: z.object({ title: z.string() }),
});
export const cancelNaming = defineRpc({
  name: "naming.cancel",
  input: z.object({ ...scope, requestKey: z.string().min(1) }),
  output: z.object({ ok: z.boolean() }),
});
export function validateSessionTitle(raw: string) {
  const text = raw
    .trim()
    .replace(/^```(?:text)?\s*([\s\S]*?)\s*```$/, "$1")
    .trim();
  const legacy = text.match(/^\[([^\[\]\r\n]+)\]([^\r\n]+)$/);
  const match = legacy || text.match(/^([^>＞\[\]\r\n]+)[>＞]([^\r\n]+)$/);
  if (!match) throw new Error("AI 命名格式应为：类型>会话概要，请重新生成");
  const type = match[1].trim(),
    summary = match[2].trim();
  const count = (value: string) =>
    [...new Intl.Segmenter("zh", { granularity: "grapheme" }).segment(value)]
      .length;
  if (
    !type ||
    count(type) > 8 ||
    !summary ||
    count(summary) > 20 ||
    /[\u0000-\u001f\u007f]/.test(type + summary)
  )
    throw new Error("类型需为 1–8 个字，总结需为 1–20 个字，请重新生成");
  return legacy ? `[${type}]${summary}` : `${type}>${summary}`;
}
