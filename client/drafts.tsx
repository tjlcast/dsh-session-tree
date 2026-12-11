import { useArchiveMotion } from "./archive-motion";
import { ForkAction } from "./fork-action";
import type { PluginAgentPanelProps } from "./host";
import { IconAction } from "./copy-action";
import { forkMessage, forkRequestKey } from "../shared/fork";
import { orderedDrafts } from "../shared/draft-order";
import { attachDraftSaveShortcut } from "./web";
import { ReplyHover } from "./reply-hover";
import { useAgent, useRpc } from "./host";
import { Icon, Modal, ScrollView, TextInput } from "./ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View, Switch } from "./ui";
import {
  listDrafts,
  createDraft,
  saveDraft,
  archiveDraft,
  archiveAllDrafts,
  sendDraft,
  restoreDraft,
  saveAffixes,
  clearDrafts,
  type Draft,
} from "../shared/drafts";
export function Drafts({
  agentId,
  workspaceId,
  hostId,
  title,
  colors: c,
  onForked,
}: {
  agentId: string;
  workspaceId: string;
  hostId: string;
  title: string;
  colors: PluginAgentPanelProps["theme"]["colors"];
  onForked?: (id: string) => void;
}) {
  const motion = useArchiveMotion(c);
  const fork = useRpc(forkMessage),
    list = useRpc(listDrafts),
    create = useRpc(createDraft),
    save = useRpc(saveDraft),
    archiveOne = useRpc(archiveDraft),
    archiveAll = useRpc(archiveAllDrafts),
    send = useRpc(sendDraft),
    restore = useRpc(restoreDraft),
    setAffixes = useRpc(saveAffixes),
    clear = useRpc(clearDrafts),
    qc = useQueryClient();
  const scope = { workspaceId, agentId },
    key = ["drafts", hostId, workspaceId, agentId];
  const editorRef = useRef<View>(null);
  const shortcutSave = useRef(() => {});
  const agentStatus = useAgent(agentId, (a) => a.status);
  const [archived, setArchived] = useState(false);
  const [settingsBuffer, setSettingsBuffer] = useState<{
    prefix: string;
    suffix: string;
    revision: number;
  } | null>(null);
  const [affixesOpen, setAffixesOpen] = useState(false);
  const [confirmArchiveAll, setConfirmArchiveAll] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState(""),
    [buffers, setBuffers] = useState<
      Record<
        string,
        {
          text: string;
          applyAffixes: boolean;
          archiveAfterSend: boolean;
          revision: number;
          editedAt?: string;
        }
      >
    >({}),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [confirmClose, setConfirmClose] = useState(false);
  const query = useQuery({
    queryKey: key,
    queryFn: () => list(scope),
    refetchInterval: open ? false : 30000,
    refetchOnWindowFocus: !open,
  });
  const allDrafts = query.data?.drafts || [],
    activeCount = allDrafts.filter((d) => !d.archivedAt).length,
    archiveCount = allDrafts.length - activeCount;
  const drafts = orderedDrafts(allDrafts, archived, buffers);
  const current = drafts.find((d) => d.id === selected) || drafts[0];
  const buffer = current ? buffers[current.id] : undefined;
  const text = buffer?.text ?? current?.text ?? "";
  const settings = query.data?.settings || {
    prefix: "",
    suffix: "",
    revision: 0,
  };
  const prefix = settingsBuffer?.prefix ?? settings.prefix,
    suffix = settingsBuffer?.suffix ?? settings.suffix,
    settingsDirty = prefix !== settings.prefix || suffix !== settings.suffix,
    applyAffixes = buffer?.applyAffixes ?? current?.applyAffixes ?? true,
    archiveAfterSend =
      buffer?.archiveAfterSend ?? current?.archiveAfterSend ?? true;
  function isDirty(d: Draft) {
    const b = buffers[d.id];
    return (
      !!b &&
      (b.text !== d.text ||
        b.applyAffixes !== (d.applyAffixes ?? true) ||
        b.archiveAfterSend !== (d.archiveAfterSend ?? true))
    );
  }
  const dirty = allDrafts.filter(isDirty);
  const dirtyCurrent = !!current && isDirty(current);

  function edit(
    patch: Partial<{
      text: string;
      applyAffixes: boolean;
      archiveAfterSend: boolean;
    }>,
  ) {
    if (current) {
      setSelected(current.id);
      setBuffers((old) => ({
        ...old,
        [current.id]: {
          ...(old[current.id] ?? {
            text: current.text,
            applyAffixes: current.applyAffixes ?? true,
            archiveAfterSend: current.archiveAfterSend ?? true,
            revision: current.revision,
          }),
          ...patch,
          editedAt: new Date().toISOString(),
        },
      }));
    }
  }
  useEffect(() => {
    if (open) void query.refetch();
  }, [open, agentId, workspaceId]);
  function update(d: Draft) {
    qc.setQueryData(key, (old: typeof query.data) => ({
      ...old,
      settings: old?.settings || settings,
      drafts: old?.drafts.some((x) => x.id === d.id)
        ? old.drafts.map((x) => (x.id === d.id ? d : x))
        : [d, ...(old?.drafts || [])],
    }));
    setBuffers((old) => {
      const next = { ...old };
      delete next[d.id];
      return next;
    });
  }
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await work();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function persist(d: Draft) {
    const b = buffers[d.id];
    if (!b || !isDirty(d)) return d;
    const saved = await save({
      ...scope,
      id: d.id,
      text: b.text,
      applyAffixes: b.applyAffixes,
      archiveAfterSend: b.archiveAfterSend,
      revision: b.revision,
    });
    update(saved);
    return saved;
  }
  shortcutSave.current = () => {
    if (!busy && !archived && !confirmArchiveAll && current)
      void run(async () => {
        await persist(current);
      });
  };
  useEffect(() => {
    if (open && !archived && current)
      return attachDraftSaveShortcut(
        () => editorRef.current,
        () => shortcutSave.current(),
      );
  }, [open, archived, current?.id]);
  const forkAttempt = useRef<{
    text: string;
    source: string;
    key: string;
  } | null>(null);
  async function branch() {
    await run(async () => {
      if (!current) return;
      const config = await persistSettings(),
        d = await persist(current);
      const prompt =
        d.applyAffixes === false
          ? d.text
          : [config.prefix, d.text, config.suffix]
              .filter((s) => s.trim())
              .join("\n\n");
      if (
        forkAttempt.current?.text !== prompt ||
        forkAttempt.current?.source !== d.id
      )
        forkAttempt.current = {
          text: prompt,
          source: d.id,
          key: forkRequestKey(),
        };
      try {
        const result = await fork({
          ...scope,
          text: prompt,
          requestKey: forkAttempt.current!.key,
        });
        forkAttempt.current = null;
        onForked?.(result.agentId);
        if (!dirty.some((other) => other.id !== d.id)) setOpen(false);
        else setNotice("分叉会话已创建；其他草稿仍有未保存修改。");
        await qc.invalidateQueries({
          queryKey: ["session-links", hostId, workspaceId],
        });
      } catch (e) {
        throw new Error(
          `分叉未确认，请检查会话列表后再重试：${e instanceof Error ? e.message : String(e)}`,
        );
      }
    });
  }
  const sendDisabled =
    !text.trim() ||
    confirmArchiveAll ||
    confirmClear ||
    agentStatus === "archived" ||
    agentStatus === "running" ||
    agentStatus === "initializing" ||
    current?.delivery === "sending" ||
    current?.delivery === "uncertain";
  const archivedCard = (d: Draft) => ({
    id: d.id,
    label: d.text.split("\n").find((line) => line.trim()) || "空白草稿",
  });
  async function dispatch(archive: boolean) {
    await run(async () => {
      if (!current) return;
      const config = await persistSettings();
      const d = await persist(current);
      try {
        const result = await send({
          ...scope,
          id: d.id,
          revision: d.revision,
          archive,
          affixRevision: config.revision,
        });
        if (result.archivedAt && !d.archivedAt)
          await motion.archive([archivedCard(d)], () => update(result));
        else update(result);
      } catch (e) {
        await query.refetch();
        throw e;
      }
    });
  }
  async function persistSettings() {
    if (!settingsDirty) return settings;
    const saved = await setAffixes({
      ...scope,
      prefix,
      suffix,
      revision: settingsBuffer?.revision ?? settings.revision,
    });
    qc.setQueryData(key, (old: typeof query.data) => ({
      ...old,
      drafts: old?.drafts || [],
      settings: saved,
    }));
    setSettingsBuffer(null);
    return saved;
  }
  function editSettings(patch: Partial<{ prefix: string; suffix: string }>) {
    setSettingsBuffer((old) => ({ ...settings, ...old, ...patch }));
  }
  function close() {
    if (busy) return;
    setConfirmArchiveAll(false);
    setConfirmClear(false);

    if (dirty.length || settingsDirty) {
      setConfirmClose(true);
      return;
    }
    setOpen(false);
    setConfirmClose(false);
  }
  const affixPreview = (label: string, value: string) =>
    applyAffixes && value.trim() ? (
      <ReplyHover text={value} colors={c} label={`完整${label}`}>
        <View
          style={{
            padding: 9,
            gap: 4,
            borderRadius: 6,
            borderLeftWidth: 3,
            borderLeftColor: c.accent,
            backgroundColor: c.surface2,
          }}
        >
          <Text
            style={{
              color: c.foregroundMuted,
              fontSize: 10,
              fontWeight: "600",
            }}
          >
            {label}
            {settingsDirty ? " · 设置未保存" : ""}
          </Text>
          <Text
            style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 18 }}
            numberOfLines={2}
          >
            {value}
          </Text>
        </View>
      </ReplyHover>
    ) : null;
  const button = (
    label: string,
    action: () => void,
    disabled = false,
    danger = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={action}
      style={{
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: c.border,
        backgroundColor: c.surface2,
        opacity: disabled || busy ? 0.5 : 1,
      }}
    >
      <Text
        style={{ fontSize: 12, color: danger ? c.statusDanger : c.foreground }}
      >
        {label}
      </Text>
    </Pressable>
  );
  return (
    <>
      <IconAction
        icon="NotebookPen"
        label="草稿箱"
        accessibilityLabel={`草稿箱，${activeCount} 条，已归档 ${archiveCount} 条`}
        badge={activeCount}
        colors={c}
        onPress={() => {
          motion.clearFeedback();
          setOpen(true);
          setNotice("");
        }}
      />
      <Modal
        title="会话草稿"
        icon={<Icon name="NotebookPen" size={18} color={c.accent} />}
        open={open}
        onOpenChange={(value) => {
          if (value) setOpen(true);
          else close();
        }}
      >
        <Modal.Content contentContainerStyle={{ padding: 16 }}>
          <View
            ref={motion.stageRef}
            collapsable={false}
            style={{ gap: 12, position: "relative" }}
          >
            <Text
              style={{ color: c.foregroundMuted, fontSize: 12 }}
              numberOfLines={1}
            >
              {title} · {drafts.length} 条草稿
            </Text>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Text style={{ color: c.foreground, fontWeight: "600" }}>
                先记下想法，稍后再继续
              </Text>
              {button(
                "＋ 新建草稿",
                () =>
                  void run(async () => {
                    const d = await create(scope);
                    update(d);
                    setArchived(false);
                    setSelected(d.id);
                  }),
                query.isLoading || !!query.error,
              )}
            </View>
            <View
              style={{
                borderWidth: 1,
                borderColor: c.border,
                borderRadius: 8,
                padding: 10,
                gap: 8,
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: affixesOpen }}
                onPress={() => setAffixesOpen((value) => !value)}
              >
                <Text
                  style={{
                    color: c.foreground,
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  {affixesOpen ? "▾" : "▸"} 会话共用前缀与后缀{" "}
                  {prefix || suffix ? "· 已设置" : "· 可选"}
                </Text>
              </Pressable>
              {affixesOpen ? (
                <>
                  <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>
                    对当前会话的所有草稿生效；每条草稿可单独关闭。发送时按前缀、正文、后缀排列，段落之间空一行。
                  </Text>
                  <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                    前缀
                  </Text>
                  <TextInput
                    accessibilityLabel="草稿自定义前缀"
                    multiline
                    scrollEnabled
                    editable={!busy && !confirmArchiveAll && !confirmClear}
                    textAlignVertical="top"
                    value={prefix}
                    onChangeText={(value) => editSettings({ prefix: value })}
                    placeholder="在正文前添加的内容，可留空"
                    placeholderTextColor={c.foregroundMuted}
                    style={{
                      color: c.foreground,
                      borderWidth: 1,
                      borderColor: c.border,
                      borderRadius: 6,
                      padding: 8,
                      minHeight: 60,
                      maxHeight: 130,
                      fontSize: 13,
                      lineHeight: 20,
                    }}
                  />
                  <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                    后缀
                  </Text>
                  <TextInput
                    accessibilityLabel="草稿自定义后缀"
                    multiline
                    scrollEnabled
                    editable={!busy && !confirmArchiveAll && !confirmClear}
                    textAlignVertical="top"
                    value={suffix}
                    onChangeText={(value) => editSettings({ suffix: value })}
                    placeholder="在正文后添加的内容，可留空"
                    placeholderTextColor={c.foregroundMuted}
                    style={{
                      color: c.foreground,
                      borderWidth: 1,
                      borderColor: c.border,
                      borderRadius: 6,
                      padding: 8,
                      minHeight: 60,
                      maxHeight: 130,
                      fontSize: 13,
                      lineHeight: 20,
                    }}
                  />
                  {button(
                    "保存会话前后缀",
                    () =>
                      void run(async () => {
                        await persistSettings();
                      }),
                    !settingsDirty,
                  )}
                </>
              ) : null}
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {button(
                `草稿箱 (${activeCount})`,
                () => {
                  setArchived(false);
                  setSelected("");
                  setConfirmArchiveAll(false);
                  setConfirmClear(false);
                },
                !archived,
              )}
              <View
                ref={motion.archiveTabRef}
                collapsable={false}
                style={motion.tabStyle}
              >
                {button(
                  `已归档 (${archiveCount})`,
                  () => {
                    setArchived(true);
                    setSelected("");
                    setConfirmArchiveAll(false);
                    setConfirmClear(false);
                  },
                  archived,
                )}
              </View>
            </View>
            {motion.feedback ? (
              <View
                accessibilityLiveRegion="polite"
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 7,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderRadius: 8,
                  backgroundColor: c.surface2,
                }}
              >
                <Icon name="Archive" size={14} color={c.statusSuccess} />
                <Text style={{ flex: 1, color: c.statusSuccess, fontSize: 12 }}>
                  已移入归档 · {motion.feedback.count} 条草稿
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="查看刚归档的草稿"
                  disabled={busy}
                  onPress={() => {
                    setArchived(true);
                    setSelected(motion.feedback!.id);
                    setConfirmArchiveAll(false);
                    setConfirmClear(false);
                  }}
                  style={{ padding: 4, opacity: busy ? 0.5 : 1 }}
                >
                  <Text style={{ color: c.accent, fontSize: 12 }}>
                    查看归档
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {query.isLoading ? (
              <Text style={{ color: c.foregroundMuted }}>正在读取草稿…</Text>
            ) : query.error ? (
              <Text style={{ color: c.statusDanger }}>
                读取草稿失败，请重新打开重试。
              </Text>
            ) : !drafts.length ? (
              <View
                style={{ paddingVertical: 35, alignItems: "center", gap: 9 }}
              >
                <Icon name="NotebookPen" size={30} color={c.foregroundMuted} />
                <Text style={{ color: c.foregroundMuted }}>
                  {archived
                    ? "暂无已归档草稿。"
                    : "还没有草稿。把临时想法记在这里。"}
                </Text>
              </View>
            ) : (
              <>
                <View ref={motion.listRef} collapsable={false}>
                  <ScrollView
                    horizontal
                    style={{ maxHeight: 94 }}
                    contentContainerStyle={{ gap: 8, paddingBottom: 4 }}
                    keyboardShouldPersistTaps="handled"
                  >
                    {drafts.map((d, i) => (
                      <View key={d.id} style={motion.cardStyle(d.id)}>
                        <Pressable
                          ref={(view) => {
                            if (view) motion.cardRefs.current.set(d.id, view);
                            else motion.cardRefs.current.delete(d.id);
                          }}
                          disabled={busy}
                          accessibilityRole="button"
                          accessibilityLabel={`打开草稿 ${i + 1}`}
                          onPress={() => {
                            setSelected(d.id);
                            setConfirmClose(false);
                          }}
                          style={{
                            width: 172,
                            padding: 10,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor:
                              d.id === current?.id ? c.accent : c.border,
                            backgroundColor:
                              d.id === current?.id ? c.surface2 : c.surface0,
                            gap: 4,
                          }}
                        >
                          <Text
                            style={{
                              color: c.foreground,
                              fontSize: 12,
                              fontWeight: "600",
                            }}
                            numberOfLines={1}
                          >
                            {buffers[d.id]?.text
                              .split("\n")
                              .find((x) => x.trim()) ||
                              d.text.split("\n").find((x) => x.trim()) ||
                              `草稿 ${i + 1}`}
                          </Text>
                          <Text
                            style={{ color: c.foregroundMuted, fontSize: 11 }}
                          >
                            {d.delivery === "sent"
                              ? "✓ 已发送 · "
                              : d.delivery === "sending" ||
                                  d.delivery === "uncertain"
                                ? "发送结果待核对 · "
                                : ""}
                            {isDirty(d)
                              ? "● 未保存"
                              : new Date(
                                  archived
                                    ? d.archivedAt!
                                    : buffers[d.id]?.editedAt ||
                                      d.editedAt ||
                                      d.updatedAt,
                                ).toLocaleString()}
                          </Text>
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                </View>
                {archived ? (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      padding: 10,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: c.border,
                      backgroundColor: c.surface2,
                    }}
                  >
                    <Text
                      style={{
                        flex: 1,
                        color: c.foregroundMuted,
                        fontSize: 12,
                      }}
                    >
                      此草稿已归档。恢复后将移回草稿箱，可继续编辑。
                    </Text>
                    {button(
                      "恢复",
                      () =>
                        void run(async () => {
                          if (current) {
                            const restored = await restore({
                              ...scope,
                              id: current.id,
                              revision: current.revision,
                            });
                            update(restored);
                            setArchived(false);
                            setSelected(restored.id);
                            setConfirmArchiveAll(false);
                            setConfirmClear(false);
                          }
                        }),
                      current?.delivery === "sending",
                    )}
                  </View>
                ) : null}
                <View
                  style={{
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 12,
                    backgroundColor: c.surface0,
                    padding: 12,
                    gap: 8,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text style={{ color: c.foreground, fontSize: 12 }}>
                      应用会话前缀与后缀
                    </Text>
                    <Switch
                      accessibilityLabel="当前草稿应用前后缀"
                      value={applyAffixes}
                      disabled={
                        busy || confirmArchiveAll || confirmClear || archived
                      }
                      onValueChange={(value) => edit({ applyAffixes: value })}
                      trackColor={{ true: c.accent, false: c.border }}
                    />
                  </View>
                  {affixPreview("前缀", prefix)}
                  <View ref={editorRef} collapsable={false}>
                    <TextInput
                      key={current?.id}
                      accessibilityLabel="草稿内容"
                      multiline
                      scrollEnabled
                      editable={
                        !busy &&
                        !confirmArchiveAll &&
                        !confirmClear &&
                        !archived
                      }
                      autoFocus
                      textAlignVertical="top"
                      placeholder="记录你的想法…\n\n支持多行长文本，可以随时切换草稿。"
                      placeholderTextColor={c.foregroundMuted}
                      value={text}
                      onChangeText={(value) => edit({ text: value })}
                      style={{
                        color: c.foreground,
                        fontSize: 14,
                        lineHeight: 22,
                        minHeight: 180,
                        maxHeight: 300,
                      }}
                    />
                  </View>
                  {affixPreview("后缀", suffix)}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>
                      {text.length.toLocaleString()} 字符 ·{" "}
                      {dirtyCurrent
                        ? "未保存"
                        : current?.delivery === "sent"
                          ? "✓ 已发送"
                          : current?.delivery === "sending" ||
                              current?.delivery === "uncertain"
                            ? "发送结果待核对"
                            : "已保存"}
                    </Text>
                    {button(
                      busy ? "处理中…" : "保存草稿",
                      () =>
                        void run(async () => {
                          if (current) await persist(current);
                        }),
                      !dirtyCurrent || archived,
                    )}
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text
                    style={{ color: c.foregroundMuted, fontSize: 12 }}
                    numberOfLines={1}
                  >
                    发送至：{title}
                  </Text>
                  <View
                    style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}
                  >
                    {button(
                      "发送",
                      () => void dispatch(archiveAfterSend),
                      sendDisabled,
                    )}
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityLabel="是否归档，发送成功后归档"
                      accessibilityState={{
                        checked: archiveAfterSend,
                        disabled: busy,
                      }}
                      disabled={busy}
                      onPress={() =>
                        edit({ archiveAfterSend: !archiveAfterSend })
                      }
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        paddingHorizontal: 8,
                        paddingVertical: 9,
                        opacity: busy ? 0.5 : 1,
                      }}
                    >
                      <Icon
                        name={archiveAfterSend ? "SquareCheck" : "Square"}
                        size={18}
                        color={archiveAfterSend ? c.accent : c.foregroundMuted}
                      />
                      <Text style={{ color: c.foreground, fontSize: 12 }}>
                        是否归档
                      </Text>
                    </Pressable>
                  </View>
                  <ForkAction
                    colors={c}
                    onPress={() => void branch()}
                    disabled={!text.trim() || confirmArchiveAll}
                    busy={busy}
                  />
                  {agentStatus === "running" ||
                  agentStatus === "initializing" ? (
                    <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>
                      会话正在运行，草稿可以继续编辑，结束后再发送。
                    </Text>
                  ) : null}
                  {current?.sentAt ? (
                    <Text style={{ color: c.statusSuccess, fontSize: 11 }}>
                      已发送于 {new Date(current.sentAt).toLocaleString()}
                      {dirtyCurrent ? " · 当前修改尚未发送" : ""}
                    </Text>
                  ) : null}
                  {current?.delivery === "sending" ||
                  current?.delivery === "uncertain" ? (
                    <Text style={{ color: c.statusWarning, fontSize: 11 }}>
                      请先查看目标会话核对发送结果，不会自动重发。
                    </Text>
                  ) : null}
                </View>
                {!archived ? (
                  <View
                    style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}
                  >
                    {button(
                      "归档当前草稿",
                      () =>
                        void run(async () => {
                          if (!current) return;
                          const d = await persist(current),
                            result = await archiveOne({
                              ...scope,
                              id: d.id,
                              revision: d.revision,
                            });
                          await motion.archive([archivedCard(d)], () =>
                            update(result),
                          );
                          setSelected("");
                          setConfirmArchiveAll(false);
                          setConfirmClear(false);
                        }),
                      current?.delivery === "sending",
                    )}
                    {button(
                      "归档所有草稿",
                      () => {
                        setConfirmClose(false);
                        setConfirmArchiveAll(true);
                      },
                      !activeCount,
                    )}
                    {dirtyCurrent
                      ? button("撤销本次修改", () => {
                          if (current)
                            setBuffers((old) => {
                              const next = { ...old };
                              delete next[current.id];
                              return next;
                            });
                        })
                      : null}
                  </View>
                ) : null}
              </>
            )}
            {confirmArchiveAll ? (
              <View
                style={{
                  padding: 12,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: c.border,
                  backgroundColor: c.surface2,
                  gap: 9,
                }}
              >
                <Text style={{ color: c.foreground, fontWeight: "600" }}>
                  归档草稿箱中的全部 {activeCount} 条草稿？
                </Text>
                <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                  未保存的草稿修改会先保存。归档后可在“已归档”中查看和恢复，不会发送消息。
                </Text>
                <View
                  style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}
                >
                  {button(
                    "确认归档全部",
                    () =>
                      void run(async () => {
                        const target = allDrafts.filter((d) => !d.archivedAt),
                          saved = [];
                        for (const d of target) saved.push(await persist(d));
                        const result = await archiveAll({
                          ...scope,
                          expected: saved.map((d) => ({
                            id: d.id,
                            revision: d.revision,
                          })),
                        });
                        await motion.archive(saved.map(archivedCard), () =>
                          qc.setQueryData(key, (old: typeof query.data) => ({
                            ...old,
                            settings: old?.settings || settings,
                            drafts: result.drafts,
                          })),
                        );
                        setSelected("");
                        setConfirmClose(false);
                        setConfirmArchiveAll(false);
                        setConfirmClear(false);
                      }),
                  )}
                  {button("取消", () => setConfirmArchiveAll(false))}
                </View>
              </View>
            ) : null}

            {notice ? (
              <Text selectable style={{ color: c.statusDanger, fontSize: 12 }}>
                {notice}
              </Text>
            ) : null}
            {confirmClose ? (
              <View
                style={{
                  padding: 10,
                  borderRadius: 8,
                  backgroundColor: c.surface2,
                  gap: 8,
                }}
              >
                <Text style={{ color: c.foreground }}>
                  有 {dirty.length} 条草稿
                  {settingsDirty ? "及会话前后缀设置" : ""}尚未保存。
                </Text>
                <View
                  style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}
                >
                  {button(
                    "保存全部并关闭",
                    () =>
                      void run(async () => {
                        await persistSettings();
                        for (const d of dirty) await persist(d);
                        setConfirmClose(false);
                        setOpen(false);
                      }),
                  )}
                  {button(
                    "放弃修改并关闭",
                    () => {
                      setBuffers({});
                      setSettingsBuffer(null);
                      setConfirmClose(false);
                      setOpen(false);
                    },
                    false,
                    true,
                  )}
                  {button("继续编辑", () => setConfirmClose(false))}
                </View>
              </View>
            ) : null}
            {drafts.length
              ? button(
                  "清空当前列表",
                  () => {
                    setConfirmArchiveAll(false);
                    setConfirmClear(true);
                  },
                  confirmClear,
                  true,
                )
              : null}
            {confirmClear ? (
              <View
                style={{
                  padding: 12,
                  borderRadius: 8,
                  backgroundColor: c.surface2,
                  gap: 8,
                }}
              >
                <Text style={{ color: c.foreground }}>
                  确认删除{archived ? "已归档" : "草稿箱"}中的全部{" "}
                  {drafts.length} 条草稿？
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {button(
                    "确认清空",
                    () =>
                      void run(async () => {
                        const expected = drafts.map(({ id, revision }) => ({
                          id,
                          revision,
                        }));
                        await clear({ ...scope, archived, expected });
                        const ids = new Set(expected.map((d) => d.id));
                        setBuffers((old) =>
                          Object.fromEntries(
                            Object.entries(old).filter(([id]) => !ids.has(id)),
                          ),
                        );
                        setSelected("");
                        setConfirmClear(false);
                        await query.refetch();
                      }),
                    false,
                    true,
                  )}
                  {button("取消清空", () => setConfirmClear(false))}
                </View>
              </View>
            ) : null}
            {motion.overlay}
          </View>
        </Modal.Content>
      </Modal>
    </>
  );
}
