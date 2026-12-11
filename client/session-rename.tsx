import type { PluginAgentPanelProps } from "./host";
import { useRpc } from "./host";
import { Icon, Modal, TextInput, useToast } from "./ui";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "./ui";
import {
  startNaming,
  readNaming,
  resumeNaming,
  applyNaming,
  cancelNaming,
  DEFAULT_NAMING_INSTRUCTIONS,
} from "../shared/naming";
import { IconAction } from "./copy-action";
import { useQueryClient } from "@tanstack/react-query";
export function useSessionRename({
  agentId,
  workspaceId,
  title,
  colors: c,
}: {
  agentId: string;
  workspaceId: string;
  title: string;
  colors: PluginAgentPanelProps["theme"]["colors"];
}) {
  const cache = useQueryClient();
  const start = useRpc(startNaming),
    read = useRpc(readNaming),
    resume = useRpc(resumeNaming),
    apply = useRpc(applyNaming),
    cancel = useRpc(cancelNaming),
    toast = useToast();
  const [open, setOpen] = useState(false),
    [instructions, setInstructions] = useState(DEFAULT_NAMING_INSTRUCTIONS),
    [phase, setPhase] = useState<"idle" | "working" | "ready" | "error">(
      "idle",
    ),
    [jobId, setJobId] = useState(""),
    [candidate, setCandidate] = useState(""),
    [error, setError] = useState(""),
    [applying, setApplying] = useState(false),
    [discarding, setDiscarding] = useState(false),
    [retryRead, setRetryRead] = useState(false);
  const scope = { workspaceId, agentId },
    alive = useRef(true),
    ignoreResult = useRef(false),
    pending = useRef(false),
    attempt = useRef<{ key: string; instructions: string } | null>(null);
  useEffect(() => {
    alive.current = true;
    let active = true;
    void resume(scope)
      .then(({ job }) => {
        if (!active || attempt.current || !job) return;
        attempt.current = {
          key: job.requestKey,
          instructions: job.instructions,
        };
        pending.current = job.status === "running";
        setInstructions(job.instructions);
        setJobId(job.jobId);
        setCandidate(job.title || "");
        setError(job.error || "");
        setPhase(
          job.status === "running"
            ? "working"
            : job.status === "done"
              ? "ready"
              : "error",
        );
      })
      .catch(() => {});
    // Closing a panel must not cancel its server-owned naming job.
    return () => {
      active = false;
      alive.current = false;
    };
  }, [workspaceId, agentId, resume]);
  function close() {
    if (applying || discarding) return;
    setOpen(false);
    if (pending.current)
      toast.show("AI 命名将在后台继续，可点击魔杖查看或停止", {
        variant: "info",
        durationMs: 2600,
      });
  }

  async function generate() {
    if (phase === "working" || applying || discarding) return;
    ignoreResult.current = false;
    setError("");
    setRetryRead(false);
    setCandidate("");
    setPhase("working");
    setJobId("");
    pending.current = true;
    try {
      if (
        attempt.current &&
        (attempt.current.instructions !== instructions ||
          phase === "ready" ||
          (phase === "error" && jobId && !retryRead))
      ) {
        await cancel({ ...scope, requestKey: attempt.current.key });
        attempt.current = null;
      }
      if (ignoreResult.current) return;
      if (!attempt.current)
        attempt.current = {
          key: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
          instructions,
        };
      const result = await start({
        ...scope,
        instructions,
        requestKey: attempt.current.key,
      });
      if (alive.current && !ignoreResult.current) setJobId(result.jobId);
    } catch (e) {
      if (alive.current && !ignoreResult.current) {
        setError(e instanceof Error ? e.message : String(e));
        setPhase("error");
      }
    }
  }
  useEffect(() => {
    if (phase !== "working" || !jobId) return;
    let active = true,
      timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const result = await read({ ...scope, jobId });
        if (!active || ignoreResult.current) return;
        if (result.status === "running") {
          setError("");
          setRetryRead(false);
          timer = setTimeout(() => void poll(), 1200);
          return;
        }
        pending.current = false;
        if (result.status === "done" && result.title) {
          setCandidate(result.title);
          setPhase("ready");
          setOpen(false);
          setError("");
          setRetryRead(false);
          if (!open)
            toast.show("AI 命名建议已生成，等待你确认", { variant: "info" });
        } else {
          setError(result.error || "命名任务已取消");
          setPhase("error");
          if (!open)
            toast.show("AI 命名未完成，点击魔杖查看", { variant: "warning" });
        }
      } catch (e) {
        if (active && !ignoreResult.current) {
          setRetryRead(true);
          setError(
            `获取命名建议失败：${e instanceof Error ? e.message : String(e)}`,
          );
          timer = setTimeout(() => void poll(), 2500);
        }
      }
    }
    void poll();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [phase, jobId, workspaceId, agentId, read, open]);
  async function discard(keepDialog = false) {
    if (applying || discarding) return;
    ignoreResult.current = true;
    setDiscarding(true);
    try {
      if (attempt.current)
        await cancel({ ...scope, requestKey: attempt.current.key });
      if (alive.current) {
        pending.current = false;
        attempt.current = null;
        setCandidate("");
        setJobId("");
        setPhase("idle");
        setError("");
        setOpen(keepDialog && open);
        if (keepDialog) toast.show("AI 命名已停止", { variant: "info" });
      }
    } catch (e) {
      if (alive.current) {
        setError(`取消未确认：${e instanceof Error ? e.message : String(e)}`);
        setOpen(true);
      }
    } finally {
      if (alive.current) setDiscarding(false);
    }
  }
  async function confirm() {
    if (!candidate || applying || discarding) return;
    setApplying(true);
    setError("");
    try {
      await apply({ ...scope, jobId });
      void cache.invalidateQueries({ queryKey: ["dsh-catalog"] });
      if (alive.current) {
        setCandidate("");
        setJobId("");
        setPhase("idle");
        attempt.current = null;
        toast.show("会话名称已更新", { variant: "success" });
      }
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (alive.current) setApplying(false);
    }
  }
  const action = (
    <View style={{ position: "relative" }}>
      <IconAction
        icon="WandSparkles"
        label={
          phase === "working"
            ? "AI 命名生成中，点击查看"
            : phase === "error"
              ? "AI 命名未完成，点击查看"
              : "AI 重新命名"
        }
        colors={c}
        disabled={applying || discarding}
        onPress={() => setOpen(true)}
      />
      {phase === "working" ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            right: -2,
            top: -2,
            backgroundColor: c.surface0,
            borderRadius: 6,
            padding: 1,
          }}
        >
          <ActivityIndicator size={9} color={c.accent} />
        </View>
      ) : null}
    </View>
  );
  const proposal =
    phase === "working" ? (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 8,
          paddingVertical: 6,
          borderRadius: 7,
          backgroundColor: c.surface2,
        }}
      >
        <ActivityIndicator size="small" color={c.accent} />
        <Text style={{ flex: 1, color: c.foregroundMuted, fontSize: 11 }}>
          AI 命名正在后台生成
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="查看后台命名任务"
          onPress={() => setOpen(true)}
          style={{ padding: 5 }}
        >
          <Text style={{ color: c.accent, fontSize: 11 }}>查看</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="停止后台命名任务"
          disabled={discarding}
          onPress={() => void discard(true)}
          style={{ padding: 5 }}
        >
          <Icon name="Square" size={13} color={c.statusDanger} />
        </Pressable>
      </View>
    ) : phase === "error" && !candidate ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="查看命名失败原因"
        onPress={() => setOpen(true)}
        style={{ padding: 7, borderRadius: 7, backgroundColor: c.surface2 }}
      >
        <Text style={{ color: c.statusDanger, fontSize: 11 }}>
          AI 命名未完成 · 点击查看
        </Text>
      </Pressable>
    ) : candidate ? (
      <View
        style={{
          padding: 8,
          borderWidth: 1,
          borderColor: c.accent,
          borderRadius: 7,
          backgroundColor: c.surface2,
          gap: 5,
        }}
      >
        <Text style={{ color: c.foregroundMuted, fontSize: 10 }}>
          建议名称 · 确认后生效
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Text
            selectable
            style={{
              flex: 1,
              color: c.foreground,
              fontSize: 12,
              fontWeight: "600",
            }}
          >
            {candidate}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="确认使用新会话名称"
            disabled={applying || discarding}
            onPress={() => void confirm()}
            style={{ padding: 6 }}
          >
            {applying ? (
              <ActivityIndicator size="small" color={c.accent} />
            ) : (
              <Icon name="Check" size={17} color={c.statusSuccess} />
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="放弃本次命名建议"
            disabled={applying || discarding}
            onPress={() => void discard()}
            style={{ padding: 6 }}
          >
            <Icon name="X" size={17} color={c.statusDanger} />
          </Pressable>
        </View>
        {error ? (
          <Text style={{ color: c.statusDanger, fontSize: 11 }}>{error}</Text>
        ) : null}
      </View>
    ) : null;
  const dialog = (
    <Modal
      title="AI 命名会话"
      icon={<Icon name="WandSparkles" size={18} color={c.accent} />}
      open={open}
      onOpenChange={(value) => {
        if (value) setOpen(true);
        else close();
      }}
    >
      <Modal.Content contentContainerStyle={{ padding: 16, gap: 12 }}>
        <View style={{ gap: 5 }}>
          <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
            当前名称
          </Text>
          <Text style={{ color: c.foreground, fontSize: 13 }}>{title}</Text>
        </View>
        <Text style={{ color: c.foreground, fontSize: 12, fontWeight: "600" }}>
          命名要求（可选）
        </Text>
        <TextInput
          accessibilityLabel="会话命名要求"
          multiline
          maxLength={2000}
          editable={phase !== "working" && !discarding && !retryRead}
          placeholder="例如：类型使用研发，概要突出草稿归档功能"
          placeholderTextColor={c.foregroundMuted}
          value={instructions}
          onChangeText={setInstructions}
          style={{
            minHeight: 90,
            maxHeight: 180,
            padding: 10,
            borderWidth: 1,
            borderColor: c.border,
            borderRadius: 8,
            color: c.foreground,
            fontSize: 13,
            lineHeight: 20,
          }}
        />
        <Text
          style={{ color: c.foregroundMuted, fontSize: 11, lineHeight: 18 }}
        >
          根据会话文本与命名要求默认生成 {"类型>会话概要"}，概要最多 20
          个字。建议会显示在会话标题下方，点击 ✓ 后才会更名。
        </Text>
        {phase === "working" ? (
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <ActivityIndicator size="small" color={c.accent} />
            <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
              正在生成名称，可关闭窗口后台运行；再次点击魔杖可查看或停止。
            </Text>
          </View>
        ) : null}
        {error ? (
          <Text style={{ color: c.statusDanger, fontSize: 12 }}>{error}</Text>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {phase !== "working" ? (
            <Pressable
              accessibilityRole="button"
              disabled={discarding}
              onPress={() => {
                if (retryRead) {
                  ignoreResult.current = false;
                  setError("");
                  setPhase("working");
                } else void generate();
              }}
              style={{
                paddingVertical: 10,
                paddingHorizontal: 14,
                borderRadius: 8,
                backgroundColor: c.accent,
                opacity: discarding ? 0.5 : 1,
              }}
            >
              <Text
                style={{
                  color: c.accentForeground,
                  fontSize: 12,
                  fontWeight: "600",
                }}
              >
                {retryRead
                  ? "继续获取建议"
                  : phase === "ready"
                    ? "重新生成"
                    : "生成命名建议"}
              </Text>
            </Pressable>
          ) : null}
          {pending.current ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="停止 AI 命名处理"
              disabled={applying || discarding}
              onPress={() => void discard(true)}
              style={{
                paddingVertical: 10,
                paddingHorizontal: 14,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: c.border,
                backgroundColor: c.surface2,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                opacity: discarding ? 0.5 : 1,
              }}
            >
              <Icon name="Square" size={13} color={c.statusDanger} />
              <Text style={{ color: c.statusDanger, fontSize: 12 }}>
                {discarding ? "停止中…" : "停止 AI 处理"}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            disabled={applying || discarding}
            onPress={close}
            style={{
              paddingVertical: 10,
              paddingHorizontal: 14,
              borderRadius: 8,
              backgroundColor: c.surface2,
            }}
          >
            <Text style={{ color: c.foreground, fontSize: 12 }}>
              {pending.current ? "后台运行" : "关闭"}
            </Text>
          </Pressable>
        </View>
      </Modal.Content>
    </Modal>
  );
  return { action, proposal, dialog };
}
