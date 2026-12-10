import type { Draft } from "./drafts";
export function orderedDrafts(
  drafts: Draft[],
  archived: boolean,
  pending: Record<string, { editedAt?: string }> = {},
) {
  const time = (draft: Draft) =>
    Date.parse(
      archived
        ? draft.archivedAt || ""
        : pending[draft.id]?.editedAt || draft.editedAt || draft.updatedAt,
    ) || 0;
  return drafts
    .filter((d) => !!d.archivedAt === archived)
    .sort((a, b) => time(b) - time(a));
}
