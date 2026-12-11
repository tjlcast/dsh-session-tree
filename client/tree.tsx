import type { PluginAgentPanelProps } from "./host";
import {
  nodeScrollOffset,
  type RevealNodeRequest,
} from "../shared/reveal-node";
import { useAgent, useAgents } from "./host";
import { ScrollView } from "./ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { Text, View, Pressable, Platform } from "./ui";
import { ReplyPreview } from "./reply-preview";
import { attachDesktopDrag } from "./web";
import { flatten, hasLineageCycle, type Edge, type Node } from "../shared/tree";
type AgentRef = Extract<
  ReturnType<typeof useAgents>[number],
  { kind: "agent" }
>;
type Drop = { target: string | null; zone: "before" | "inside" | "after" };
type Move = {
  child: string;
  parent: string | null;
  before: string | null;
  siblings: string[];
};
function DragHandle({
  label,
  disabled,
  color,
  onStart,
  onMove,
  onEnd,
  onCancel,
}: {
  label: string;
  disabled: boolean;
  color: string;
  onStart: (x: number, y: number) => void;
  onMove: (x: number, y: number) => void;
  onEnd: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<View>(null);
  const latest = useRef({ onStart, onMove, onEnd, onCancel });
  latest.current = { onStart, onMove, onEnd, onCancel };
  useEffect(() => {
    if (disabled || Platform.OS !== "web") return;
    return attachDesktopDrag(ref.current, {
      start: (x, y) => latest.current.onStart(x, y),
      move: (x, y) => latest.current.onMove(x, y),
      end: () => latest.current.onEnd(),
      cancel: () => latest.current.onCancel(),
    });
  }, [disabled]);
  return (
    <View
      ref={ref}
      collapsable={false}
      accessibilityLabel={label}
      accessibilityRole="button"
      style={{ width: 34, justifyContent: "center", alignItems: "center" }}
    >
      <Text selectable={false} style={{ color, fontSize: 23 }}>
        ⠿
      </Text>
    </View>
  );
}
function Observe({
  agentRef,
  report,
}: {
  agentRef: AgentRef;
  report: (n: Node) => void;
}) {
  const a = useAgent(agentRef, (x) => ({
    id: x.id,
    title: x.title || x.id,
    status: x.status,
  }));
  useEffect(() => {
    if (a) report(a);
  }, [a?.id, a?.title, a?.status, report]);
  return null;
}
export function SessionTree({
  refs,
  edges,
  order,
  query,
  current,
  selected,
  colors,
  onSelect,
  onMove,
  disabled,
  hostId,
  workspaceId,
  onOpen,
  reveal,
}: {
  refs: readonly AgentRef[];
  edges: Edge[];
  order: string[];
  query: string;
  current: string;
  selected: string;
  colors: PluginAgentPanelProps["theme"]["colors"];
  onSelect: (id: string) => void;
  onMove: (move: Move) => Promise<void>;
  disabled: boolean;
  hostId: string;
  workspaceId: string;
  onOpen?: (id: string) => void;
  reveal?: RevealNodeRequest;
}) {
  const [nodes, setNodes] = useState<Record<string, Node>>({});
  const report = useCallback(
    (n: Node) =>
      setNodes((old) => {
        const p = old[n.id];
        return p?.title === n.title && p.status === n.status
          ? old
          : { ...old, [n.id]: n };
      }),
    [],
  );
  const members = refs.flatMap((r) => (nodes[r.id] ? [nodes[r.id]] : []));
  const rows = flatten(members, edges, order, query);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const parents = new Set(edges.map((edge) => edge.parent));
  const visibleIds = new Set(refs.map((r) => r.id));
  let hiddenDepth = Infinity;
  const visibleRows = rows.filter(({ node, depth }) => {
    if (query) return true;
    if (depth > hiddenDepth) return false;
    hiddenDepth = collapsed[node.id] ? depth : Infinity;
    return true;
  });
  const views = useRef(new Map<string, View>()),
    bounds = useRef(
      new Map<
        string,
        { x: number; y: number; width: number; height: number }
      >(),
    );
  const root = useRef<View>(null);
  const viewport = useRef<ScrollView>(null);
  const handledReveal = useRef(0);
  useEffect(() => {
    if (!reveal || handledReveal.current === reveal.sequence) return;
    const ancestors = new Set<string>();
    let id = reveal.agentId;
    while (true) {
      const parent = edges.find((edge) => edge.child === id)?.parent;
      if (!parent || ancestors.has(parent)) break;
      ancestors.add(parent);
      id = parent;
    }
    setCollapsed((old) => {
      if (![...ancestors].some((id) => old[id])) return old;
      return Object.fromEntries(
        Object.entries(old).map(([id, value]) => [
          id,
          ancestors.has(id) ? false : value,
        ]),
      );
    });
  }, [reveal?.sequence, reveal?.agentId, edges]);
  useEffect(() => {
    if (!reveal || query || handledReveal.current === reveal.sequence) return;
    let frame = 0,
      attempts = 0,
      previous = "";
    function locate() {
      const list = viewport.current,
        node = views.current.get(reveal!.agentId);
      if (list && node && list.clientHeight > 0) {
        const area = list.getBoundingClientRect(),
          box = node.getBoundingClientRect();
        const y = box.top - area.top + list.scrollTop;
        const target = nodeScrollOffset(
          { y, height: box.height },
          list.clientHeight,
          list.scrollHeight,
        );
        const signature = `${y}:${box.height}:${list.clientHeight}:${list.scrollHeight}`;
        if (target !== null && signature === previous) {
          list.scrollTo({
            y: target,
            animated: !window.matchMedia("(prefers-reduced-motion: reduce)")
              .matches,
          });
          handledReveal.current = reveal!.sequence;
          return;
        }
        previous = signature;
      }
      if (++attempts < 180) frame = requestAnimationFrame(locate);
    }
    frame = requestAnimationFrame(locate);
    return () => cancelAnimationFrame(frame);
  }, [
    reveal?.sequence,
    reveal?.agentId,
    query,
    visibleRows.map((row) => row.node.id).join("|"),
  ]);
  const [drag, setDrag] = useState<string | null>(null),
    [drop, setDrop] = useState<Drop | null>(null);
  const active = useRef<string | null>(null),
    candidate = useRef<Drop | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    start = useRef({ x: 0, y: 0 });
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    active.current = null;
    candidate.current = null;
    setDrag(null);
    setDrop(null);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    clear();
  }, [refs.map((r) => r.key).join("|")]);
  function begin(id: string, x: number, y: number) {
    if (disabled) return;
    clear();
    start.current = { x, y };
    timer.current = setTimeout(() => {
      active.current = id;
      setDrag(id);
      bounds.current.clear();
      root.current?.measureInWindow((x, y, width, height) =>
        bounds.current.set("__root__", { x, y, width, height }),
      );
      for (const [key, view] of views.current)
        view.measureInWindow((x, y, width, height) =>
          bounds.current.set(key, { x, y, width, height }),
        );
    }, 350);
  }
  function move(x: number, y: number) {
    if (!active.current) {
      if (Math.abs(y - start.current.y) + Math.abs(x - start.current.x) > 10)
        clear();
      return;
    }
    let target: Drop | null = null;
    const clip = viewport.current?.getBoundingClientRect();
    for (const [id, b] of bounds.current) {
      if (
        id !== "__root__" &&
        clip &&
        (x < clip.left || x > clip.right || y < clip.top || y > clip.bottom)
      )
        continue;
      if (x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height) {
        target =
          id === "__root__"
            ? { target: null, zone: "inside" }
            : {
                target: id,
                zone:
                  (y - b.y) / b.height < 0.25
                    ? "before"
                    : (y - b.y) / b.height > 0.75
                      ? "after"
                      : "inside",
              };
        break;
      }
    }
    candidate.current = target;
    setDrop(target);
  }
  function finish() {
    const child = active.current,
      d = candidate.current;
    clear();
    if (!child || !d || child === d.target) return;
    const row = rows.find((r) => r.node.id === d.target);
    const parent =
      d.target === null
        ? null
        : d.zone === "inside"
          ? d.target
          : (row?.parent ?? null);
    const siblings = rows
      .filter((r) => r.parent === parent && r.node.id !== child)
      .map((r) => r.node.id);
    const before =
      d.zone === "before"
        ? d.target
        : d.zone === "after"
          ? (siblings[siblings.indexOf(d.target!) + 1] ?? null)
          : null;
    void onMove({ child, parent, before, siblings });
  }
  return (
    <View style={{ flex: 1, minHeight: 0, gap: 5 }}>
      {refs.map((r) => (
        <Observe key={r.key} agentRef={r} report={report} />
      ))}
      <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
        {drag
          ? "正在拖动：移到目标上松开。"
          : query
            ? "清空搜索后可拖动排序和设置来源。"
            : "长按 ⠿ 拖动；上下边缘调整位置，中间设为子会话。"}
      </Text>
      {hasLineageCycle(members, edges) ? (
        <Text style={{ color: colors.statusWarning }}>
          会话关系中存在循环，请重新设置来源。
        </Text>
      ) : null}
      <View
        ref={root}
        style={{
          padding: 7,
          borderWidth: 1,
          borderStyle: "dashed",
          borderColor: drop?.target === null ? colors.accent : colors.border,
        }}
      >
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
          拖到这里设为根会话
        </Text>
      </View>
      <ScrollView
        ref={viewport}
        testID="navigator-session-list"
        style={{ flex: 1, minHeight: 0, overscrollBehaviorY: "contain" }}
        scrollEnabled={!drag}
        keyboardShouldPersistTaps="handled"
      >
        {visibleRows.map(({ node, depth, parent }) => {
          const over = drop?.target === node.id;
          return (
            <View
              key={node.id}
              testID={`navigator-session-${node.id}`}
              ref={(v) => {
                if (v) views.current.set(node.id, v);
                else views.current.delete(node.id);
              }}
              style={{
                marginLeft: Math.min(depth, 10) * 16,
                marginBottom: 5,
                borderRadius: 7,
                borderWidth: 1,
                borderColor: over
                  ? colors.accent
                  : node.id === selected
                    ? colors.accent
                    : colors.border,
                borderTopWidth: over && drop.zone === "before" ? 4 : 1,
                borderBottomWidth: over && drop.zone === "after" ? 4 : 1,
                backgroundColor:
                  over && drop.zone === "inside" ? colors.surface2 : undefined,
                opacity: drag === node.id ? 0.45 : 1,
                flexDirection: "row",
              }}
            >
              <DragHandle
                label={`长按拖动 ${node.title}`}
                disabled={disabled}
                color={colors.foregroundMuted}
                onStart={(x, y) => begin(node.id, x, y)}
                onMove={move}
                onEnd={finish}
                onCancel={clear}
              />

              {parents.has(node.id) ? (
                <Pressable
                  accessibilityLabel={`${collapsed[node.id] ? "展开" : "折叠"}子会话 ${node.title}`}
                  accessibilityState={{
                    expanded: !!query || !collapsed[node.id],
                  }}
                  disabled={!!query}
                  onPress={() =>
                    setCollapsed((old) => ({
                      ...old,
                      [node.id]: !old[node.id],
                    }))
                  }
                  style={{ justifyContent: "flex-start", paddingTop: 10 }}
                >
                  <Text style={{ color: colors.foregroundMuted }}>
                    {collapsed[node.id] && !query ? "▸" : "▾"}
                  </Text>
                </Pressable>
              ) : null}
              <ReplyPreview
                onNavigate={onOpen}
                onOpen={onOpen ? () => onOpen(node.id) : undefined}
                id={node.id}
                title={node.title}
                current={node.id === current}
                hostId={hostId}
                workspaceId={workspaceId}
                colors={colors}
                onSelect={() => onSelect(node.id)}
                detail={`${node.status} · ${node.id.slice(0, 8)}
分叉来源：${parent ? (visibleIds.has(parent) ? nodes[parent]?.title || parent : "来源不可用 " + parent) : "未记录"}${parent ? (edges.find((e) => e.child === node.id)?.source === "auto" ? "（自动）" : "（手动）") : ""}`}
              />
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}
