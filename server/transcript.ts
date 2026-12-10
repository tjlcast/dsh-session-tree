import type { Server } from "./contracts";
import { transcript } from "../shared/transcript";
import {
  partitionTranscript,
  formatMessages,
  type TranscriptMessage,
} from "../shared/transcript-parts";
export type Item = {
  type: string;
  text?: string;
  messageId?: string;
  turnId?: string;
  provider?: string;
};
type Options = {
  assistantText?: "final" | "all";
  status?: string;
  activeTurnId?: string;
};
type Candidate = {
  index: number;
  text: string;
  messageId?: string;
  provider?: string;
  earlierAssistant: boolean;
};
/** Public timeline items have no final/commentary channel; use turn and message boundaries. */
export function finalMessages(
  items: readonly Item[],
  options: Options = {},
): TranscriptMessage[] {
  const users: Array<{ index: number; message: TranscriptMessage }> = [],
    turns = new Map<
      string,
      { candidate?: Candidate; seenAssistant: boolean }
    >();
  let legacy = 0,
    legacyHasActivity = false,
    lastKey = "";
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    if (!item.turnId && item.type === "user_message" && legacyHasActivity) {
      legacy++;
      legacyHasActivity = false;
    }
    const key = item.turnId ? `turn:${item.turnId}` : `legacy:${legacy}`;
    let turn = turns.get(key);
    if (!turn) {
      turn = { seenAssistant: false };
      turns.set(key, turn);
    }
    if (item.type === "user_message") {
      lastKey = key;
      if (item.text?.trim())
        users.push({ index, message: { role: "user", text: item.text } });
    } else if (item.type === "assistant_message" && item.text?.trim()) {
      lastKey = key;
      legacyHasActivity = true;
      const previous = turn.candidate;
      if (previous && item.messageId && previous.messageId === item.messageId) {
        previous.text += item.text;
        previous.index = index;
      } else
        turn.candidate = {
          index,
          text: item.text,
          messageId: item.messageId,
          provider: item.provider,
          earlierAssistant: turn.seenAssistant,
        };
      turn.seenAssistant = true;
    } else if (item.type === "tool_call" || item.type === "error") {
      // A progress message followed by a tool call is not a final answer.
      lastKey = key;
      legacyHasActivity = true;
      turn.candidate = undefined;
    }
  }
  const busy =
    options.status === "running" || options.status === "initializing";
  const finals: Array<{ index: number; message: TranscriptMessage }> = [];
  for (const [key, turn] of turns) {
    const candidate = turn.candidate;
    if (!candidate) continue;
    if (
      (options.activeTurnId && key === `turn:${options.activeTurnId}`) ||
      (busy &&
        key === lastKey &&
        (!options.activeTurnId || key.startsWith("legacy:")))
    )
      continue;
    // Codex injects this prefix at a new assistant message boundary, independently of its content.
    const text =
      candidate.provider === "codex" &&
      candidate.earlierAssistant &&
      candidate.text.startsWith("\n\n---\n\n")
        ? candidate.text.slice(7)
        : candidate.text;
    if (text.trim())
      finals.push({
        index: candidate.index,
        message: { role: "assistant", text },
      });
  }
  return [...users, ...finals]
    .sort((a, b) => a.index - b.index)
    .map((row) => row.message);
}
export function formatTranscript(
  items: readonly Item[],
  options: Options = {},
) {
  const messages: TranscriptMessage[] =
    options.assistantText === "all"
      ? items
          .filter(
            (i) =>
              (i.type === "user_message" || i.type === "assistant_message") &&
              i.text?.trim(),
          )
          .map((i) => ({
            role: i.type === "user_message" ? "user" : "assistant",
            text: i.text!,
          }))
      : finalMessages(items, options);
  return {
    messages,
    text: formatMessages(messages),
    count: messages.length,
    ...partitionTranscript(messages),
  };
}
export type TranscriptHistory = { items: Item[]; activeTurnId?: string };

export function registerTranscript(server: Server) {
  server.handle(transcript, async (scope, { host }) => {
    const { items, activeTurnId } = await host.history(scope);
    return formatTranscript(items, { activeTurnId });
  });
}
