import { defineRpc } from "./rpc";
import { z } from "zod";
const favorite = z.object({
  id: z.string().min(1),
  name: z.string(),
  directory: z.string(),
});
export const listWorkspaceFavorites = defineRpc({
  name: "workspaces.favorites",
  input: z.object({}),
  output: z.object({ favorites: z.array(favorite) }),
});
export const setWorkspaceFavorite = defineRpc({
  name: "workspaces.favorite",
  input: z.object({ workspace: favorite, favorite: z.boolean() }),
  output: z.object({ favorites: z.array(favorite) }),
});
export type WorkspaceFavorite = z.infer<typeof favorite>;
