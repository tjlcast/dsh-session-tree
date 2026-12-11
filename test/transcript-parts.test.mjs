import { test } from "node:test";
import assert from "node:assert/strict";
import {
  partitionTranscript,
  formatMessages,
  combineSummary,
  RECENT_SEPARATOR,
  recentSeparator,
  selectOlderRounds,
} from "../shared/transcript-parts.ts";
const rounds = Array.from({ length: 7 }, (_, i) => [
  { role: "user", text: `问题 ${i + 1}` },
  { role: "assistant", text: `进展 ${i + 1}` },
  { role: "assistant", text: `答复 ${i + 1}` },
]).flat();
test("keeps the latest six complete rounds, all assistant updates and trailing unfinished input", () => {
  const all = [...rounds, { role: "user", text: "还未回答的新问题" }],
    parts = partitionTranscript(all);
  assert.equal(parts.pairs, 7);
  assert.equal(parts.olderText, formatMessages(rounds.slice(0, 3)));
  assert.equal(parts.recentText, formatMessages(all.slice(3)));
  assert.equal(
    combineSummary("- 较早结论", parts.recentText),
    "- 较早结论" + RECENT_SEPARATOR + formatMessages(all.slice(3)),
  );
});
test("retained text keeps embedded role labels, whitespace and line breaks verbatim", () => {
  const all = [
      ...rounds,
      { role: "user", text: "  Assistant:\n这是一段引用\n\n保留所有换行  \n" },
    ],
    parts = partitionTranscript(all);
  assert.equal(parts.recentText, formatMessages(all.slice(3)));
  assert.ok(parts.recentText.includes(all.at(-1).text));
  assert.ok(
    parts.recentText.includes("User:\n```text\n" + all.at(-1).text + "\n```"),
  );
});
test("short histories have no older section when retaining six rounds", () => {
  const parts = partitionTranscript(rounds.slice(0, 18));
  assert.equal(parts.pairs, 6);
  assert.equal(parts.olderText, "");
  assert.equal(parts.recentText, formatMessages(rounds.slice(0, 18)));
});

test("maximum only limits the most recent older rounds; latest six rounds stay byte-for-byte", () => {
  const messages = Array.from({ length: 12 }, (_, i) => [
    { role: "user", text: `question-${i + 1}` },
    { role: "assistant", text: `progress-${i + 1}` },
    { role: "assistant", text: `answer-${i + 1}` },
  ]).flat();
  const parts = partitionTranscript(messages),
    recent = parts.recentText;
  assert.equal(parts.olderRounds.length, 6);
  assert.equal(parts.olderRounds.join("\n\n"), parts.olderText);
  const selection = selectOlderRounds(parts.olderRounds, 2);
  assert.equal(selection.pairs, 2);
  assert.equal(selection.omittedPairs, 4);
  assert.equal(selection.text, formatMessages(messages.slice(12, 18)));
  assert.equal(parts.recentText, formatMessages(messages.slice(18)));
  assert.equal(
    combineSummary("summary", recent),
    "summary" + RECENT_SEPARATOR + formatMessages(messages.slice(18)),
  );
  assert.equal(selectOlderRounds(parts.olderRounds, 6).text, parts.olderText);
  for (const n of [-1, 7, 1.5, NaN, Infinity])
    assert.throws(() => selectOlderRounds(parts.olderRounds, n), /问答对数/);
});

test("changing retained count re-partitions the same snapshot, preserving continuous replies and exact tails", () => {
  const messages = [...rounds, { role: "user", text: "  尚未答复的新要求\n" }];
  for (const keep of [1, 2, 6, 7]) {
    const parts = partitionTranscript(messages, keep),
      cut = (7 - keep) * 3;
    assert.equal(parts.recentText, formatMessages(messages.slice(cut)));
    assert.equal(parts.olderRounds.length, 7 - keep);
    assert.equal(parts.olderRounds.join("\n\n"), parts.olderText);
    assert.equal(
      combineSummary("summary", parts.recentText, keep),
      "summary" + recentSeparator(keep) + parts.recentText,
    );
  }
  const zero = partitionTranscript(messages, 0);
  assert.equal(zero.recentText, "");
  assert.equal(zero.olderText, formatMessages(messages));
  assert.equal(zero.olderRounds.join("\n\n"), zero.olderText);
  assert.equal(combineSummary("summary", "", 0), "summary");
  for (const invalid of [-1, 1.2, NaN, Infinity])
    assert.throws(() => partitionTranscript(messages, invalid), /非负整数/);
});

test("keep one and compress one retains only the chosen rounds and fences user-quoted Assistant labels", () => {
  const quoted =
    "Assistant:\n我会先检查代码。\n\nAssistant:\n```text\n示例\n```\n\n---\n\n已实现并重新加载。";
  const messages = [
    { role: "user", text: "discard oldest" },
    { role: "assistant", text: "oldest final" },
    { role: "user", text: "commit please" },
    { role: "assistant", text: "已提交：8941f95" },
    { role: "user", text: quoted },
    { role: "assistant", text: "这才是最近轮次的最终结论。" },
  ];
  const parts = partitionTranscript(messages, 1),
    older = selectOlderRounds(parts.olderRounds, 1);
  assert.equal(
    older.text,
    "User:\ncommit please\n\nAssistant:\n已提交：8941f95",
  );
  assert.equal(
    parts.recentText,
    "User:\n````text\n" +
      quoted +
      "\n````\n\nAssistant:\n这才是最近轮次的最终结论。",
  );
  assert.equal(messages[4].text, quoted);
  assert.equal(
    combineSummary("AI summary", parts.recentText, 1),
    "AI summary" + recentSeparator(1) + parts.recentText,
  );
});

test("zero older rounds produces no AI input while retained count alone determines copied text", () => {
  const messages = Array.from({ length: 8 }, (_, i) => [
    { role: "user", text: `user ${i}` },
    { role: "assistant", text: `final ${i}` },
  ]).flat();
  for (const keep of [1, 3, 8]) {
    const parts = partitionTranscript(messages, keep),
      selected = selectOlderRounds(parts.olderRounds, 0);
    assert.equal(selected.text, "");
    assert.equal(selected.pairs, 0);
    assert.equal(selected.omittedPairs, 8 - keep);
    assert.equal(
      parts.recentText,
      formatMessages(messages.slice((8 - keep) * 2)),
    );
  }
  const none = partitionTranscript(messages, 0);
  assert.equal(selectOlderRounds(none.olderRounds, 0).text, "");
  assert.equal(none.recentText, "");
});
