import type { z } from "zod";

export const RPC_PREFIX = "session-tree.";
export function defineRpc<
  I extends z.ZodType,
  O extends z.ZodType,
>(definition: { name: string; input: I; output: O }) {
  return definition;
}
export type Rpc<I, O> = {
  name: string;
  input: z.ZodType<I>;
  output: z.ZodType<O>;
};
