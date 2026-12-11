import type { PluginAgentPanelProps } from "./host";
import { useRpc } from "./host";
import { Icon, Modal, ScrollView, copyText } from "./ui";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "./ui";
import { transcript } from "../shared/transcript";
import {
  startCompression,
  readCompression,
  cancelCompression,
} from "../shared/compression";
import {
  selectOlderRounds,
  partitionTranscript,
  type TranscriptMessage,
} from "../shared/transcript-parts";
import { CopyAction } from "./copy-action";
type Snapshot = {
  messages: TranscriptMessage[];
  text: string;
  count: number;
  pairs: number;
  olderText: string;
  recentText: string;
  olderRounds: string[];
};
type Phase = "choice" | "working" | "stopping" | "cancelled" | "done" | "error";
export function TranscriptCopy({
  workspaceId,
  agentId,
  colors: c,
  onStatus,
}: {
  workspaceId: string;
  agentId: string;
  colors: PluginAgentPanelProps["theme"]["colors"];
  onStatus: (text: string) => void;
}) {
  const read = useRpc(transcript),
    start = useRpc(startCompression),
    status = useRpc(readCompression),
    cancel = useRpc(cancelCompression);
  const [open, setOpen] = useState(false),
    [reading, setReading] = useState(false),
    [copying, setCopying] = useState(false),
    [raw, setRaw] = useState<Snapshot | null>(null),
    [phase, setPhase] = useState<Phase>("choice"),
    [jobId, setJobId] = useState(""),
    [summary, setSummary] = useState(""),
    [error, setError] = useState(""),
    [copied, setCopied] = useState(false),
    [retryPoll, setRetryPoll] = useState(false),
    [keep, setKeep] = useState("6"),
    [maximum, setMaximum] = useState(""),
    [stopping, setStopping] = useState(false);
  const requestKey = useRef(""),
    mounted = useRef(true),
    stopRequested = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const scope = { workspaceId, agentId };
  const validKeep =
    /^\d+$/.test(keep) &&
    Number.isSafeInteger(Number(keep)) &&
    Number(keep) >= 0 &&
    Number(keep) <= (raw?.pairs || 0);
  const parts =
      raw && validKeep ? partitionTranscript(raw.messages, Number(keep)) : null,
    available = parts?.olderRounds.length || 0;
  const copiedNotice =
    Number(keep) > 0
      ? `已复制压缩摘要及最近 ${Number(keep)} 对问答原文`
      : "已复制 AI 压缩摘要";
  function changeKeep(value: string) {
    setKeep(value);
    requestKey.current = "";
    setJobId("");
    if (
      raw &&
      /^\d+$/.test(value) &&
      Number.isSafeInteger(Number(value)) &&
      Number(value) >= 0 &&
      Number(value) <= raw.pairs
    ) {
      const next = partitionTranscript(raw.messages, Number(value)).olderRounds
        .length;
      setMaximum(
        String(
          maximum === "0"
            ? 0
            : maximum === String(available)
              ? next
              : Math.min(Number(maximum) || next, next),
        ),
      );
    }
  }
  const validMaximum =
    /^\d+$/.test(maximum) &&
    Number.isSafeInteger(Number(maximum)) &&
    Number(maximum) >= 0 &&
    Number(maximum) <= available;
  const selected =
    parts && validMaximum
      ? selectOlderRounds(parts.olderRounds, Number(maximum))
      : null;
  const processing = phase === "working" || phase === "stopping";
  async function copyOriginal(snapshot = raw) {
    if (!snapshot || copying) return;
    setCopying(true);
    try {
      await copyText(snapshot.text);
      if (mounted.current) {
        onStatus(`已原样复制 ${snapshot.count} 条文本消息`);
        setOpen(false);
      }
    } catch (e) {
      if (mounted.current) {
        setError(`复制失败：${e instanceof Error ? e.message : String(e)}`);
        onStatus("复制失败，请重试");
      }
    } finally {
      if (mounted.current) setCopying(false);
    }
  }
  async function begin() {
    if (reading || copying) return;
    if (processing && raw) {
      setOpen(true);
      return;
    }
    setReading(true);
    onStatus("");
    setError("");
    setSummary("");
    setCopied(false);
    setJobId("");
    requestKey.current = "";
    stopRequested.current = false;
    setPhase("choice");
    try {
      const result = await read(scope);
      if (!mounted.current) return;
      if (!result.count) {
        onStatus("暂无可复制的对话文本");
        return;
      }
      setRaw(result);
      setKeep(String(Math.min(6, result.pairs)));
      setMaximum(String(result.olderRounds.length));
      if (result.pairs > 6) setOpen(true);
      else await copyOriginal(result);
    } catch (e) {
      if (mounted.current)
        onStatus(`复制失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (mounted.current) setReading(false);
    }
  }
  async function compress(newAttempt = false) {
    if (!raw || !parts || !selected) return;
    if (selected.pairs === 0) {
      if (!parts.recentText.trim()) {
        setError("两项数量均为 0，没有可复制内容；请增加原样保留对数。");
        return;
      }
      setCopying(true);
      setError("");
      try {
        await copyText(parts.recentText);
        if (mounted.current) {
          onStatus(`已复制最近 ${Number(keep)} 对问答原文，未调用 AI`);
          setOpen(false);
        }
      } catch (e) {
        if (mounted.current)
          setError(`复制失败：${e instanceof Error ? e.message : String(e)}`);
      } finally {
        if (mounted.current) setCopying(false);
      }
      return;
    }
    if (newAttempt) requestKey.current = "";
    if (!requestKey.current)
      requestKey.current = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    stopRequested.current = false;
    setError("");
    setCopied(false);
    setRetryPoll(false);
    setPhase("working");
    setJobId("");
    try {
      const result = await start({
        ...scope,
        text: selected.text,
        recentText: parts.recentText,
        keepPairs: Number(keep),
        requestKey: requestKey.current,
      });
      if (mounted.current) setJobId(result.jobId);
    } catch (e) {
      if (mounted.current && !stopRequested.current) {
        setError(
          `压缩请求未确认：${e instanceof Error ? e.message : String(e)}`,
        );
        setPhase("error");
      }
    }
  }
  async function stop() {
    if (!requestKey.current || stopping || copying) return;
    stopRequested.current = true;
    setStopping(true);
    setPhase("stopping");
    setError("");
    try {
      const result = await cancel({ ...scope, requestKey: requestKey.current });
      if (!mounted.current) return;
      if (result.status === "cancelled") {
        setPhase("cancelled");
        onStatus("AI 处理已停止，未复制不完整结果");
      } else if (result.status === "done") {
        setPhase("working");
        onStatus("AI 已完成，结果不会自动复制");
      } else if (result.status === "error") {
        setPhase("error");
        setError("任务已结束，可原样复制或重新压缩");
      }
    } catch (e) {
      if (mounted.current)
        setError(
          `停止未确认，可重试停止：${e instanceof Error ? e.message : String(e)}`,
        );
    } finally {
      if (mounted.current) setStopping(false);
    }
  }
  useEffect(() => {
    if (!open || !jobId || !processing) return;
    let active = true,
      timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const result = await status({ workspaceId, agentId, jobId });
        if (!active) return;
        if (result.status === "running" || result.status === "stopping") {
          if (result.error) setError(result.error);
          timer = setTimeout(() => void poll(), 1500);
          return;
        }
        if (result.status === "cancelled") {
          setPhase("cancelled");
          setError("");
          onStatus("AI 处理已停止，未复制不完整结果");
          return;
        }
        if (result.status === "error") {
          setError(result.error || "AI 压缩失败");
          setRetryPoll(false);
          setPhase("error");
          return;
        }
        if (!result.text?.trim()) {
          setError("AI 未返回有效文本");
          setPhase("error");
          return;
        }
        setSummary(result.text);
        if (!stopRequested.current) {
          setCopying(true);
          try {
            await copyText(result.text);
            if (active) {
              setCopied(true);
              onStatus(copiedNotice);
            }
          } catch (e) {
            if (active)
              setError(
                `摘要已生成，但复制失败：${e instanceof Error ? e.message : String(e)}`,
              );
          } finally {
            if (mounted.current) setCopying(false);
          }
        }
        if (active) setPhase("done");
      } catch (e) {
        if (active) {
          setError(
            `暂时无法获取压缩结果：${e instanceof Error ? e.message : String(e)}`,
          );
          setRetryPoll(true);
          setPhase(stopRequested.current ? "stopping" : "error");
          if (stopRequested.current)
            timer = setTimeout(() => void poll(), 1500);
        }
      }
    }
    void poll();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [
    open,
    jobId,
    phase,
    processing,
    workspaceId,
    agentId,
    status,
    copiedNotice,
  ]);
  async function copySummary() {
    if (!summary || copying) return;
    setCopying(true);
    try {
      await copyText(summary);
      setCopied(true);
      setError("");
      onStatus(copiedNotice);
    } catch (e) {
      setError(`复制失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCopying(false);
    }
  }
  const button = (
    label: string,
    icon: string,
    action: () => void,
    primary = false,
    disabled = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: copying || disabled }}
      disabled={copying || disabled}
      onPress={action}
      style={({ pressed }) => ({
        paddingHorizontal: 13,
        paddingVertical: 10,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: primary ? c.accent : c.border,
        backgroundColor: primary ? c.accent : c.surface2,
        flexDirection: "row",
        alignItems: "center",
        gap: 7,
        opacity: copying || disabled ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      <Icon
        name={icon}
        size={15}
        color={primary ? c.accentForeground : c.foreground}
      />
      <Text
        style={{
          color: primary ? c.accentForeground : c.foreground,
          fontSize: 12,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
  function close() {
    setOpen(false);
    if (processing)
      onStatus(
        phase === "stopping"
          ? "AI 正在停止，点击复制图标可继续查看"
          : "AI 正在后台压缩，点击复制图标可继续查看",
      );
  }
  return (
    <>
      <CopyAction
        busy={reading || copying || (open && processing)}
        colors={c}
        onPress={() => void begin()}
      />
      <Modal
        title="复制对话文本"
        icon={<Icon name="Copy" size={18} color={c.accent} />}
        open={open}
        onOpenChange={(value) => {
          if (copying) return;
          if (value) setOpen(true);
          else close();
        }}
      >
        <Modal.Content contentContainerStyle={{ padding: 18, gap: 14 }}>
          <View style={{ gap: 5 }}>
            <Text
              style={{ color: c.foreground, fontWeight: "600", fontSize: 15 }}
            >
              {phase === "choice"
                ? "这段对话较长，要先用 AI 压缩吗？"
                : phase === "working"
                  ? "正在整理对话要点"
                  : phase === "stopping"
                    ? "正在停止 AI 处理"
                    : phase === "cancelled"
                      ? "AI 处理已停止"
                      : phase === "done"
                        ? copied
                          ? "压缩完成，已复制"
                          : "压缩完成"
                        : "压缩暂未完成"}
            </Text>
            <Text
              style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 19 }}
            >
              共 {raw?.pairs || 0} 对完整问答 · {raw?.count || 0} 条文本消息 ·{" "}
              {(raw?.text.length || 0).toLocaleString()} 字符
            </Text>
          </View>
          {phase === "choice" || phase === "cancelled" ? (
            <View
              style={{
                padding: 12,
                borderRadius: 9,
                backgroundColor: c.surface2,
                gap: 10,
              }}
            >
              <Text
                style={{ color: c.foreground, fontSize: 12, fontWeight: "600" }}
              >
                原样保留最近问答对数
              </Text>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <TextInput
                  accessibilityLabel="原样保留最近问答对数"
                  keyboardType="number-pad"
                  value={keep}
                  onChangeText={changeKeep}
                  style={{
                    width: 84,
                    padding: 9,
                    borderWidth: 1,
                    borderColor: validKeep ? c.border : c.statusDanger,
                    borderRadius: 7,
                    backgroundColor: c.surface0,
                    color: c.foreground,
                    fontSize: 14,
                  }}
                />
                <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                  对 · 可选 0–{raw?.pairs || 0} 对
                </Text>
                {button("默认 6 对", "RotateCcw", () =>
                  changeKeep(String(Math.min(6, raw?.pairs || 0))),
                )}
              </View>
              <Text
                style={{
                  color: validKeep ? c.foregroundMuted : c.statusDanger,
                  fontSize: 11,
                  lineHeight: 18,
                }}
              >
                {validKeep
                  ? "设为 0 不保留最近原文；与 AI 数量同时为 0 时没有可复制内容。"
                  : `请输入 0–${raw?.pairs || 0} 之间的整数。`}
              </Text>
              <View style={{ height: 1, backgroundColor: c.border }} />
              <Text
                style={{ color: c.foreground, fontSize: 12, fontWeight: "600" }}
              >
                AI 最多处理的较早问答对数
              </Text>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <TextInput
                  accessibilityLabel="AI 最多处理的较早问答对数"
                  keyboardType="number-pad"
                  value={maximum}
                  editable={validKeep}
                  onChangeText={(value) => {
                    setMaximum(value);
                    requestKey.current = "";
                    setJobId("");
                  }}
                  style={{
                    width: 84,
                    padding: 9,
                    borderWidth: 1,
                    borderColor:
                      validMaximum || (validKeep && available === 0)
                        ? c.border
                        : c.statusDanger,
                    borderRadius: 7,
                    backgroundColor: c.surface0,
                    color: c.foreground,
                    fontSize: 14,
                  }}
                />
                <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                  {available > 0
                    ? `对 · 可选 0–${available} 对`
                    : "对 · 仅可选 0，无需 AI"}
                </Text>
                {button(
                  "全部",
                  "List",
                  () => {
                    setMaximum(String(available));
                    requestKey.current = "";
                    setJobId("");
                  },
                  false,
                  !validKeep || available === 0,
                )}
              </View>
              <Text
                style={{
                  color:
                    validMaximum || (validKeep && available === 0)
                      ? c.foregroundMuted
                      : c.statusDanger,
                  fontSize: 11,
                  lineHeight: 18,
                }}
              >
                {selected
                  ? selected.pairs === 0
                    ? Number(keep) > 0
                      ? `不调用 AI，仅复制最近 ${Number(keep)} 对问答原文。`
                      : "两项数量均为 0，没有可复制内容。"
                    : `AI 处理 ${selected.pairs} 对较早问答 + 原样保留最近 ${Number(keep)} 对。`
                  : validKeep && available === 0
                    ? "全部问答已选择原样保留，无需调用 AI。"
                    : `请输入 0–${available} 之间的整数。`}
              </Text>
              {selected && selected.pairs > 0 && selected.omittedPairs > 0 ? (
                <Text
                  style={{
                    color: c.statusWarning,
                    fontSize: 11,
                    lineHeight: 18,
                  }}
                >
                  仅选取较早部分中较近的 {selected.pairs} 对；再往前的{" "}
                  {selected.omittedPairs}{" "}
                  对不纳入本次压缩复制结果。“原样复制”仍复制全部对话。
                </Text>
              ) : null}
              <Text
                style={{
                  color: c.foregroundMuted,
                  fontSize: 11,
                  lineHeight: 18,
                }}
              >
                原样保留的问答不计入 AI
                数量上限；每轮仅保留助手最终回复，不含进度说明。使用来源会话的模型，不向原会话发送消息。
              </Text>
            </View>
          ) : null}
          {processing ? (
            <View
              style={{
                padding: 16,
                borderWidth: 1,
                borderColor: c.border,
                borderRadius: 9,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              }}
            >
              <ActivityIndicator size="small" color={c.accent} />
              <Text
                style={{
                  flex: 1,
                  color: c.foregroundMuted,
                  fontSize: 12,
                  lineHeight: 19,
                }}
              >
                {phase === "stopping"
                  ? "正在关闭本次 AI 后台任务，不会复制不完整结果。"
                  : `AI 处理 ${selected?.pairs || 0} 对较早问答，完成后${Number(keep) > 0 ? `拼接最近 ${Number(keep)} 对原文并` : ""}自动复制摘要。关闭窗口后可再次点击复制图标查看。`}
              </Text>
            </View>
          ) : null}
          {phase === "done" ? (
            <View style={{ gap: 7 }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>
                合并后 {summary.length.toLocaleString()} 字符 ·{" "}
                {Number(keep) > 0
                  ? `含最近 ${Number(keep)} 对问答原文`
                  : "仅含 AI 压缩摘要"}
              </Text>
              <ScrollView
                style={{
                  maxHeight: 320,
                  borderWidth: 1,
                  borderColor: c.border,
                  borderRadius: 8,
                }}
                contentContainerStyle={{ padding: 12 }}
              >
                <Text
                  selectable
                  style={{ color: c.foreground, fontSize: 12, lineHeight: 20 }}
                >
                  {summary}
                </Text>
              </ScrollView>
            </View>
          ) : null}
          {error ? (
            <Text
              selectable
              style={{ color: c.statusDanger, fontSize: 12, lineHeight: 19 }}
            >
              {error}
            </Text>
          ) : null}
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {phase === "choice" || phase === "cancelled"
              ? button(
                  selected?.pairs === 0
                    ? "仅复制最近原文"
                    : phase === "cancelled"
                      ? "重新开始压缩"
                      : "AI 压缩后复制",
                  selected?.pairs === 0 ? "Copy" : "Sparkles",
                  () => void compress(phase === "cancelled"),
                  true,
                  !validKeep ||
                    !validMaximum ||
                    (selected?.pairs === 0 && !parts?.recentText.trim()),
                )
              : null}
            {processing
              ? button(
                  stopping || (phase === "stopping" && !error)
                    ? "停止中…"
                    : "停止 AI 处理",
                  "Square",
                  () => void stop(),
                  false,
                  stopping || (phase === "stopping" && !error),
                )
              : null}
            {phase === "done"
              ? button(
                  copied ? "再次复制摘要" : "复制压缩摘要",
                  "Copy",
                  () => void copySummary(),
                  true,
                )
              : null}
            {phase === "error"
              ? button(
                  retryPoll
                    ? "继续获取结果"
                    : jobId
                      ? "重新压缩"
                      : "重试压缩请求",
                  "RotateCcw",
                  () => {
                    if (retryPoll) setPhase("working");
                    else void compress(!!jobId);
                  },
                  true,
                  !validKeep || !validMaximum,
                )
              : null}
            {phase === "error" && (retryPoll || !jobId) && requestKey.current
              ? button(
                  "停止 AI 处理",
                  "Square",
                  () => void stop(),
                  false,
                  stopping,
                )
              : null}
            {button("原样复制全部对话", "Copy", () => void copyOriginal())}
            {button(processing ? "稍后查看" : "关闭", "X", close)}
          </View>
        </Modal.Content>
      </Modal>
    </>
  );
}
