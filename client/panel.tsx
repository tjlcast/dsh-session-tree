import { WorkspacePicker } from "./workspaces";
import type { RevealNodeRequest } from "../shared/reveal-node";
import { ForkAction } from "./fork-action";
import type { PluginAgentPanelProps } from "./host";
import { useAgent, useAgents, useRpc, useWorkspace } from "./host";
import type { PluginAgentSnapshot } from "./host";
type AgentRef = ReturnType<typeof useAgents>[number] extends infer T
  ? Extract<T, { kind: "agent" }>
  : never;
import { Icon, ScrollView } from "./ui";
import type { ScrollView as NativeScrollView } from "./ui";
import { listWorkspaceFavorites } from "../shared/workspaces";
import { workspaceColumns } from "../shared/workspace-columns";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { attachOutsidePress } from "./web";
import { forkMessage, forkRequestKey } from "../shared/fork";
import { SessionTree } from "./tree";
import { rootAncestor } from "../shared/tree";
import { sendMessage, sessionDetails } from "../shared/catalog";
import { readLinks, writeLink, moveNode } from "../shared/lineage";
import { Pressable, Text, TextInput, View, Platform } from "./ui";

type Colors = PluginAgentPanelProps["theme"]["colors"];
const title = (a: Pick<PluginAgentSnapshot, "title" | "id">) => a.title || a.id;
function PickRow({
  agentRef,
  colors,
  onSelect,
}: {
  agentRef: AgentRef;
  colors: Colors;
  onSelect: (id: string) => void;
}) {
  const a = useAgent(agentRef, (x) => ({ id: x.id, title: x.title }));
  return a ? (
    <Pressable
      accessibilityRole="button"
      onPress={() => onSelect(a.id)}
      style={{ padding: 8 }}
    >
      <Text style={{ color: colors.accent }}>{title(a)}</Text>
    </Pressable>
  ) : null;
}
function ChildRow({
  agentRef,
  parentId,
  colors,
  onSelect,
}: {
  agentRef: AgentRef;
  parentId: string;
  colors: Colors;
  onSelect: (id: string) => void;
}) {
  const a = useAgent(agentRef, (x) => ({
    id: x.id,
    title: x.title,
    parentAgentId: x.parentAgentId,
  }));
  if (!a || a.parentAgentId !== parentId) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onSelect(a.id)}
      style={{ paddingVertical: 4 }}
    >
      <Text style={{ color: colors.accent }}>↳ {title(a)}</Text>
    </Pressable>
  );
}
function WorkspaceColumn({
  props,
  id,
  currentId,
  name,
  collapsed,
  onToggle,
  width,
  columns,
  onBusyChange,
  onLocateCurrent,
  visible,
  reveal,
}: {
  props: PluginAgentPanelProps;
  id: string;
  currentId: string;
  name: string;
  collapsed: boolean;
  onToggle: () => void;
  width: number;
  columns: boolean;
  onBusyChange: (id: string, busy: boolean) => void;
  onLocateCurrent: () => void;
  visible: boolean;
  reveal?: RevealNodeRequest;
}) {
  const c = props.theme.colors,
    w = useWorkspace(id),
    label = w?.title || w?.name || name;
  const [visited, setVisited] = useState(visible);
  useEffect(() => {
    if (visible) setVisited(true);
  }, [visible]);
  return (
    <View
      style={{
        display: visible ? "flex" : "none",
        width,
        minHeight: 0,
        flexShrink: 0,
        borderWidth: columns ? 1 : 0,
        borderColor: id === currentId ? c.accent : c.border,
        borderRadius: 10,
        overflow: "hidden",
        backgroundColor: c.surface0,
      }}
    >
      {columns ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${collapsed ? "展开" : "折叠"} workspace：${label}`}
          accessibilityState={{ expanded: !collapsed }}
          onPress={onToggle}
          style={{
            padding: 10,
            gap: 6,
            borderBottomWidth: collapsed ? 0 : 1,
            borderColor: c.border,
            backgroundColor: c.surface1,
            flexDirection: collapsed ? "column" : "row",
            alignItems: "center",
          }}
        >
          <Icon
            name={collapsed ? "ChevronRight" : "ChevronDown"}
            size={16}
            color={c.accent}
          />
          <Text
            numberOfLines={collapsed ? 5 : 1}
            style={{
              flex: collapsed ? undefined : 1,
              color: c.foreground,
              fontWeight: "600",
              fontSize: 12,
            }}
          >
            {label}
          </Text>
          {id === currentId ? (
            <Text style={{ color: c.accent, fontSize: 10 }}>当前</Text>
          ) : null}
        </Pressable>
      ) : null}
      <View
        style={{
          display: collapsed && columns ? "none" : "flex",
          flex: 1,
          minHeight: 0,
        }}
      >
        {!w ? (
          <Text style={{ color: c.statusWarning, fontSize: 11, padding: 8 }}>
            此 workspace 当前不可用，可能已归档或删除。
          </Text>
        ) : null}
        {visible || visited ? (
          <WorkspacePanel
            {...props}
            workspaceId={id}
            currentWorkspaceId={currentId}
            onLocateCurrent={onLocateCurrent}
            onBusyChange={onBusyChange}
            reveal={reveal}
            treeVisible={visible && (!columns || !collapsed)}
          />
        ) : null}
      </View>
    </View>
  );
}
export function Panel(props: PluginAgentPanelProps) {
  const c = props.theme.colors;
  const [workspace, setWorkspace] = useState(props.workspaceId),
    [columns, setColumns] = useState(false),
    [collapsed, setCollapsed] = useState<Record<string, boolean>>({}),
    [width, setWidth] = useState(320),
    [busy, setBusy] = useState<Record<string, boolean>>({});
  const scroll = useRef<NativeScrollView>(null),
    focus = useRef<string | null>(null);
  const [reveal, setReveal] = useState<RevealNodeRequest | null>(null);
  const revealSequence = useRef(0);
  const list = useRpc(listWorkspaceFavorites);
  const favorites =
    useQuery({
      queryKey: ["workspace-favorites", props.host.id],
      queryFn: () => list({}),
    }).data?.favorites || [];
  const ids = workspaceColumns(
    props.workspaceId,
    favorites,
    workspace,
    columns,
  );
  // Retain mounted columns when toggling the layout so local message inputs survive.
  const retained = [
    ...new Set([
      ...workspaceColumns(props.workspaceId, favorites, workspace, true),
      workspace,
    ]),
  ];
  const current = useAgent(props.params.agentId, (a) => ({
    id: a.id,
    title: a.title,
    status: a.status,
  }));
  const locked = Object.values(busy).some(Boolean);
  const expandedWidth = columns
    ? Math.min(360, Math.max(280, width - 12))
    : width;
  useEffect(() => {
    setWorkspace(props.workspaceId);
    setBusy({});
    setReveal(null);
    focus.current = props.workspaceId;
  }, [props.workspaceId, props.host.id]);
  useEffect(() => {
    if (!focus.current) return;
    const target = focus.current;
    let x = 0;
    for (const id of ids) {
      if (id === target) {
        scroll.current?.scrollTo({ x, animated: true });
        focus.current = null;
        return;
      }
      x += (columns && collapsed[id] ? 56 : expandedWidth) + 10;
    }
  }, [workspace, columns, ids.join("|"), expandedWidth, collapsed]);
  const choose = (id: string) => {
    if (
      columns &&
      id !== props.workspaceId &&
      !favorites.some((w) => w.id === id)
    )
      setColumns(false);
    focus.current = id;
    setCollapsed((old) => ({ ...old, [id]: false }));
    setWorkspace(id);
  };
  const reportBusy = useRef((id: string, value: boolean) =>
    setBusy((old) => (old[id] === value ? old : { ...old, [id]: value })),
  ).current;
  return (
    <View
      onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width - 24))}
      style={{
        flex: 1,
        height: "100%",
        minHeight: 0,
        overflow: "hidden",
        backgroundColor: c.surface0,
        padding: 12,
        gap: 8,
      }}
    >
      <Text style={{ color: c.foreground, fontSize: 17, fontWeight: "700" }}>
        会话导航
      </Text>
      <Text style={{ color: c.foregroundMuted }}>
        当前：
        {current
          ? `${title(current)} · ${current.status}`
          : props.params.agentId}
      </Text>
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
        自动关联来自 DSH 记录的分叉来源。
      </Text>
      <WorkspacePicker
        hostId={props.host.id}
        currentId={props.workspaceId}
        selectedId={workspace}
        onSelect={choose}
        colors={c}
        disabled={locked}
        columns={columns}
        onColumnsChange={(value) => {
          focus.current = value ? props.workspaceId : workspace;
          setColumns(value);
        }}
      />
      {columns ? (
        <Text style={{ color: c.foregroundMuted, fontSize: 10 }}>
          左右滚动查看分栏 · 点击栏标题展开或折叠
        </Text>
      ) : null}
      <ScrollView
        ref={scroll}
        horizontal
        fillHeight
        scrollEnabled={columns}
        style={{ flex: 1, minHeight: 0 }}
        contentContainerStyle={{
          gap: columns ? 10 : 0,
          flexGrow: 1,
          alignItems: "stretch",
        }}
        keyboardShouldPersistTaps="handled"
      >
        {retained.map((id) => (
          <WorkspaceColumn
            key={`${props.host.id}:${id}`}
            props={props}
            id={id}
            currentId={props.workspaceId}
            name={favorites.find((w) => w.id === id)?.name || id}
            collapsed={!!collapsed[id]}
            onToggle={() => setCollapsed((old) => ({ ...old, [id]: !old[id] }))}
            width={columns && collapsed[id] ? 56 : expandedWidth}
            columns={columns}
            onBusyChange={reportBusy}
            onLocateCurrent={() => {
              choose(props.workspaceId);
              setReveal({
                agentId: props.params.agentId,
                sequence: ++revealSequence.current,
              });
            }}
            reveal={
              id === props.workspaceId ? (reveal ?? undefined) : undefined
            }
            visible={ids.includes(id)}
          />
        ))}
      </ScrollView>
    </View>
  );
}
function WorkspacePanel({
  params,
  host,
  theme,
  navigation,
  workspaceId,
  currentWorkspaceId,
  onLocateCurrent,
  onBusyChange,
  reveal,
  treeVisible,
}: PluginAgentPanelProps & {
  currentWorkspaceId: string;
  onLocateCurrent: () => void;
  onBusyChange: (id: string, busy: boolean) => void;
  reveal?: RevealNodeRequest;
  treeVisible: boolean;
}) {
  const c = theme.colors,
    sendToSession = useRpc(sendMessage);
  const fork = useRpc(forkMessage),
    read = useRpc(readLinks),
    write = useRpc(writeLink),
    move = useRpc(moveNode),
    qc = useQueryClient();
  const [moving, setMoving] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const detailsRef = useRef<View>(null);
  const links = useQuery({
    queryKey: ["session-links", host.id, workspaceId],
    queryFn: () => read({ workspaceId }),
    refetchInterval: 30000,
  });
  const [picking, setPicking] = useState(false);
  const edges = links.data?.edges || [];
  async function setParent(parent: string | null) {
    try {
      await write({ workspaceId, child: selected, parent });
      await qc.invalidateQueries({
        queryKey: ["session-links", host.id, workspaceId],
      });
      setPicking(false);
      setNotice(parent ? "已保存手动关联" : "已移除关联");
    } catch (e) {
      setNotice(`保存失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const refs = useAgents({
    where: (a) =>
      a.hostId === host.id && a.workspaceId === workspaceId && !a.background,
    orderBy: ["lastActivityAt", "desc"],
  });
  const [selected, setSelected] = useState(
      workspaceId === currentWorkspaceId ? params.agentId : "",
    ),
    [query, setQuery] = useState(""),
    [drafts, setDrafts] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  useEffect(() => {
    setSelected(workspaceId === currentWorkspaceId ? params.agentId : "");
    setQuery("");
    setPicking(false);
    setNotice("");
    setDetailsExpanded(false);
  }, [params.agentId, host.id, workspaceId, currentWorkspaceId]);
  const selectedRef = refs.find((r) => r.id === selected);
  const selectedSnapshot = useAgent(selectedRef || selected, (a) => ({
    id: a.id,
    title: a.title,
    status: a.status,
    parentAgentId: a.parentAgentId,
    workspaceId: a.workspaceId,
    archivedAt: a.archivedAt,
  }));
  const selectedAgent =
    selectedSnapshot?.workspaceId === workspaceId ? selectedSnapshot : null;
  useEffect(() => {
    if (!detailsExpanded) return;
    return attachOutsidePress(
      detailsRef.current,
      () => setDetailsExpanded(false),
      `session-node-title-${selected}`,
    );
  }, [detailsExpanded, selectedAgent?.id]);
  const forkEdge = edges.find((e) => e.child === selected);
  const ancestorId = rootAncestor(selected, edges);
  const ancestor = useAgent(ancestorId || "", (a) => ({
    id: a.id,
    title: a.title,
    workspaceId: a.workspaceId,
  }));
  const readDetails = useRpc(sessionDetails);
  const forkDetails = useQuery({
    queryKey: ["session-details", host.id, workspaceId, selected],
    queryFn: () => readDetails({ workspaceId, agentId: selected }),
    enabled: detailsExpanded && !!selectedAgent && !!forkEdge,
    staleTime: 30_000,
  }).data;
  const forkAtSeq =
    forkDetails?.parentId === forkEdge?.parent
      ? forkDetails?.forkAtSeq
      : undefined;
  const forkParent = useAgent(forkEdge?.parent || "", (a) => ({
    id: a.id,
    title: a.title,
  }));
  const parent = useAgent(selectedAgent?.parentAgentId || "", (a) => ({
    id: a.id,
    title: a.title,
    workspaceId: a.workspaceId,
  }));
  const visibleParent = parent?.workspaceId === workspaceId ? parent : null;
  useEffect(() => {
    setPicking(false);
  }, [selected, workspaceId, host.id]);
  useEffect(() => {
    onBusyChange(workspaceId, busy || moving);
    return () => onBusyChange(workspaceId, false);
  }, [busy, moving, workspaceId, onBusyChange]);
  useEffect(() => {
    if (!reveal) return;
    setQuery("");
    setSelected(reveal.agentId);
    setNotice("");
  }, [reveal?.sequence, reveal?.agentId]);
  const locate = onLocateCurrent;
  const draft = drafts[selected] || "";
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={action}
      style={{
        paddingVertical: 8,
        paddingHorizontal: 10,
        backgroundColor: c.surface2,
        borderRadius: 6,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: c.foreground }}>{label}</Text>
    </Pressable>
  );
  const forkAttempt = useRef<{
    text: string;
    agentId: string;
    key: string;
  } | null>(null);
  async function branch() {
    if (busy || !draft.trim() || !selectedAgent) return;
    const target = selectedAgent.id,
      text = draft;
    if (
      forkAttempt.current?.text !== text ||
      forkAttempt.current?.agentId !== target
    )
      forkAttempt.current = { text, agentId: target, key: forkRequestKey() };
    setBusy(true);
    setNotice("");
    try {
      const result = await fork({
        workspaceId,
        agentId: target,
        text,
        requestKey: forkAttempt.current!.key,
      });
      forkAttempt.current = null;
      setDrafts((old) => ({ ...old, [target]: "" }));
      await qc.invalidateQueries({ queryKey: ["dsh-catalog"] });
      await qc.invalidateQueries({
        queryKey: ["session-links", host.id, workspaceId],
      });
      navigation?.openAgent({ agentId: result.agentId, serverId: host.id });
      setNotice("已创建分叉会话");
    } catch (e) {
      setNotice(
        `分叉未确认：${e instanceof Error ? e.message : String(e)}。请检查会话列表后再重试。`,
      );
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    if (
      !selectedAgent ||
      busy ||
      !draft.trim() ||
      selectedAgent.status === "running" ||
      selectedAgent.archivedAt
    )
      return;
    const target = selectedAgent.id,
      text = draft;
    setBusy(true);
    setNotice("");
    try {
      await sendToSession({ workspaceId, agentId: target, text });
      setDrafts((old) =>
        old[target] === text ? { ...old, [target]: "" } : old,
      );
      void qc.invalidateQueries({ queryKey: ["dsh-catalog"] });
      setNotice("消息已交给 DSH。");
    } catch (e) {
      setNotice(
        `发送未确认：${e instanceof Error ? e.message : String(e)}。请先打开会话核对，避免重复发送。`,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View
      onTouchStart={() => {
        if (Platform.OS !== "web") setDetailsExpanded(false);
      }}
      style={{
        flex: 1,
        minHeight: 0,
        backgroundColor: c.surface0,
        padding: 8,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", gap: 5, flexWrap: "wrap" }}>
        {button("定位当前会话", locate)}
        {query ? button("清除会话搜索", () => setQuery("")) : null}
      </View>
      <TextInput
        accessibilityLabel="搜索会话"
        placeholder="搜索名称或 ID"
        placeholderTextColor={c.foregroundMuted}
        value={query}
        onChangeText={setQuery}
        style={{
          color: c.foreground,
          borderColor: c.border,
          borderWidth: 1,
          borderRadius: 6,
          padding: 8,
        }}
      />
      <SessionTree
        reveal={treeVisible ? reveal : undefined}
        onOpen={
          navigation
            ? (id) => navigation.openAgent({ agentId: id, serverId: host.id })
            : undefined
        }
        hostId={host.id}
        workspaceId={workspaceId}
        key={`${host.id}:${workspaceId}`}
        refs={refs}
        edges={edges}
        order={links.data?.order || []}
        query={query}
        current={params.agentId}
        selected={selected}
        colors={c}
        onSelect={(id) => {
          setSelected(id);
          setNotice("");
          setDetailsExpanded((expanded) =>
            id === selected ? !expanded : true,
          );
        }}
        disabled={moving || links.isLoading || !!query}
        onMove={async (input) => {
          setMoving(true);
          try {
            const result = await move({ workspaceId, ...input });
            qc.setQueryData(["session-links", host.id, workspaceId], result);
            setNotice("已保存排序和分叉来源");
          } catch (e) {
            setNotice(
              `拖动未保存：${e instanceof Error ? e.message : String(e)}`,
            );
          } finally {
            setMoving(false);
          }
        }}
      />
      {selectedAgent ? (
        <View
          ref={detailsRef}
          collapsable={false}
          onTouchStart={(event) => {
            if (Platform.OS !== "web") event.stopPropagation();
          }}
          style={{
            borderTopWidth: 1,
            borderColor: c.border,
            paddingTop: 8,
            flexShrink: 1,
            minHeight: 0,
            maxHeight: "50%",
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              detailsExpanded ? "折叠会话详情与消息" : "展开会话详情与消息"
            }
            accessibilityState={{ expanded: detailsExpanded }}
            onPress={() => setDetailsExpanded((value) => !value)}
            style={{ paddingVertical: 7, gap: 4 }}
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
            >
              <Text style={{ color: c.foreground, fontWeight: "600", flex: 1 }}>
                {detailsExpanded ? "▾" : "▸"} 会话详情与消息
              </Text>
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                {busy
                  ? "发送中…"
                  : !detailsExpanded && draft.trim()
                    ? "有草稿"
                    : detailsExpanded
                      ? "收起"
                      : "展开"}
              </Text>
            </View>
            <Text
              style={{ color: c.foregroundMuted, fontSize: 12 }}
              numberOfLines={1}
            >
              已选择：{title(selectedAgent)}
            </Text>
            {!detailsExpanded && notice ? (
              <Text
                style={{ color: c.foregroundMuted, fontSize: 12 }}
                numberOfLines={2}
              >
                {notice}
              </Text>
            ) : null}
          </Pressable>
          {detailsExpanded ? (
            <ScrollView
              style={{ flexShrink: 1 }}
              contentContainerStyle={{ gap: 6, paddingBottom: 4 }}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                ID：{selectedAgent.id}
                {"\n"}状态：{selectedAgent.status}
                {"\n"}最初祖先：{ancestor?.title || ancestorId || "未知"}
                {forkAtSeq !== undefined
                  ? "\n分叉点：来源事件 " + forkAtSeq
                  : null}
                {"\n"}分叉来源：
                {forkParent
                  ? title(forkParent)
                  : forkEdge?.parent || "未知"}{" "}
                {edges.find((e) => e.child === selected)?.source === "auto"
                  ? "（DSH 记录）"
                  : edges.find((e) => e.child === selected)
                    ? "（手动确认）"
                    : ""}
                {"\n"}父代理：
                {selectedAgent.parentAgentId
                  ? visibleParent
                    ? title(visibleParent)
                    : "不在当前 workspace"
                  : "无已记录的父代理"}
              </Text>
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                分叉子会话：
              </Text>
              {edges
                .filter((e) => e.parent === selected)
                .map((e) => {
                  const ref = refs.find((r) => r.id === e.child);
                  return ref ? (
                    <PickRow
                      key={e.child}
                      agentRef={ref}
                      colors={c}
                      onSelect={setSelected}
                    />
                  ) : (
                    <Text key={e.child} style={{ color: c.foregroundMuted }}>
                      会话不可用：{e.child}
                    </Text>
                  );
                })}
              <View style={{ flexDirection: "row", gap: 8 }}>
                {button("设置分叉来源", () => setPicking(!picking))}
                {edges.some(
                  (e) => e.child === selected && e.source === "manual",
                )
                  ? button("移除手动来源", () => void setParent(null))
                  : null}
                {edges.find(
                  (e) =>
                    e.child === selected && refs.some((r) => r.id === e.parent),
                )
                  ? button("选择来源", () =>
                      setSelected(
                        edges.find((e) => e.child === selected)!.parent,
                      ),
                    )
                  : null}
              </View>
              {picking ? (
                <ScrollView style={{ maxHeight: 160 }}>
                  <Text style={{ color: c.foregroundMuted }}>
                    选择所选会话的来源：
                  </Text>
                  {refs
                    .filter((r) => r.id !== selected)
                    .map((r) => (
                      <PickRow
                        key={r.key}
                        agentRef={r}
                        colors={c}
                        onSelect={(id) => void setParent(id)}
                      />
                    ))}
                </ScrollView>
              ) : null}
              {links.error ? (
                <Text style={{ color: c.foregroundMuted }}>
                  读取关系失败：{String(links.error)}
                </Text>
              ) : null}
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                子代理（非原生分叉）：
              </Text>
              {refs.map((ref) => (
                <ChildRow
                  key={ref.key}
                  agentRef={ref}
                  parentId={selectedAgent.id}
                  colors={c}
                  onSelect={setSelected}
                />
              ))}
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                {button(
                  "打开所选会话",
                  () =>
                    navigation?.openAgent({
                      agentId: selectedAgent.id,
                      serverId: host.id,
                    }),
                  !navigation,
                )}
                {visibleParent
                  ? button("选择父代理", () => setSelected(visibleParent.id))
                  : null}
                {ancestor?.workspaceId === workspaceId &&
                ancestor.id !== forkEdge?.parent
                  ? button("选择最初祖先", () => setSelected(ancestor.id))
                  : null}
              </View>
              <TextInput
                accessibilityLabel="消息内容"
                multiline
                placeholder={`发送至：${title(selectedAgent)}`}
                placeholderTextColor={c.foregroundMuted}
                value={draft}
                onChangeText={(text) =>
                  setDrafts((old) => ({ ...old, [selected]: text }))
                }
                style={{
                  color: c.foreground,
                  borderColor: c.border,
                  borderWidth: 1,
                  borderRadius: 6,
                  padding: 8,
                  minHeight: 55,
                }}
              />
              {button(
                busy ? "发送中…" : `发送至：${title(selectedAgent)}`,
                () => void send(),
                busy ||
                  !draft.trim() ||
                  selectedAgent.status === "running" ||
                  !!selectedAgent.archivedAt,
              )}
              <ForkAction
                colors={c}
                onPress={() => void branch()}
                disabled={!draft.trim()}
                busy={busy}
              />
              {selectedAgent.status === "running" ? (
                <Text style={{ color: c.foregroundMuted }}>
                  会话正在运行，请等待完成后发送。
                </Text>
              ) : null}
              {notice ? (
                <Text style={{ color: c.foregroundMuted }}>{notice}</Text>
              ) : null}
            </ScrollView>
          ) : null}
        </View>
      ) : (
        <Text style={{ color: c.foregroundMuted }}>
          {selected ? "所选会话不可用。" : "点击会话节点查看详情与消息。"}
        </Text>
      )}
    </View>
  );
}
