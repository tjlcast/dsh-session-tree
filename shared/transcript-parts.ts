export type TranscriptMessage = { role: "user" | "assistant"; text: string };
export function recentSeparator(keep = 6) {
  return `\n\n 下面是最近 ${keep} 次对话的消息 \n\n`;
}
export const RECENT_SEPARATOR = recentSeparator();
/** Fence role-like quotations so pasted Assistant: text cannot masquerade as exported replies. */
function messageBody(message: TranscriptMessage) {
  if (
    message.role !== "user" ||
    !/^\s*(?:User|Assistant):\s*$/m.test(message.text)
  )
    return message.text;
  const longest = Math.max(
    0,
    ...[...message.text.matchAll(/`+/g)].map((match) => match[0].length),
  );
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${message.text}\n${fence}`;
}
export function formatMessages(messages: readonly TranscriptMessage[]) {
  return messages
    .map(
      (m) => `${m.role === "user" ? "User" : "Assistant"}:\n${messageBody(m)}`,
    )
    .join("\n\n");
}
/** Consecutive assistant updates belong to a single user-assistant round. */
export function completedRoundStarts(messages: readonly TranscriptMessage[]) {
  const starts: number[] = [];
  let pending: number | null = null;
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].role === "user") {
      if (pending === null) pending = i;
    } else if (pending !== null) {
      starts.push(pending);
      pending = null;
    }
  }
  return starts;
}
export function partitionTranscript(
  messages: readonly TranscriptMessage[],
  keep = 6,
) {
  if (!Number.isSafeInteger(keep) || keep < 0)
    throw new Error("原样保留对数必须为非负整数");
  const starts = completedRoundStarts(messages);
  const cut =
    keep === 0
      ? messages.length
      : starts.length > keep
        ? starts[starts.length - keep]
        : 0;
  const olderPairs = Math.max(0, starts.length - keep);
  const olderRounds = Array.from({ length: olderPairs }, (_, i) =>
    formatMessages(messages.slice(i === 0 ? 0 : starts[i], starts[i + 1])),
  );
  return {
    olderRounds,
    olderText: formatMessages(messages.slice(0, cut)),
    recentText: formatMessages(messages.slice(cut)),
    pairs: starts.length,
  };
}
export function combineSummary(summary: string, recentText: string, keep = 6) {
  return recentText ? summary + recentSeparator(keep) + recentText : summary;
}

/** Select the most recent older rounds; the preserved recent rounds are separate. */
export function selectOlderRounds(rounds: readonly string[], maximum: number) {
  if (!Number.isSafeInteger(maximum) || maximum < 0 || maximum > rounds.length)
    throw new Error("请输入范围内的问答对数");
  return {
    text: maximum === 0 ? "" : rounds.slice(-maximum).join("\n\n"),
    pairs: maximum,
    omittedPairs: rounds.length - maximum,
  };
}
