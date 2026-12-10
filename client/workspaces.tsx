import type { PluginAgentPanelProps } from "./host";
import { useRpc, useWorkspace, useWorkspaces } from "./host";
type WorkspaceRef = ReturnType<typeof useWorkspaces>[number] extends infer T
  ? Extract<T, { kind: "workspace" }>
  : never;
import { Icon, ScrollView } from "./ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "./ui";
import {
  listWorkspaceFavorites,
  setWorkspaceFavorite,
  type WorkspaceFavorite,
} from "../shared/workspaces";
type Colors = PluginAgentPanelProps["theme"]["colors"];
type Props = {
  hostId: string;
  currentId: string;
  selectedId: string;
  onSelect: (id: string) => void;
  colors: Colors;
  disabled: boolean;
  columns: boolean;
  onColumnsChange: (value: boolean) => void;
};
function WorkspaceResult({
  workspaceRef,
  selected,
  favorite,
  disabled,
  colors: c,
  onSelect,
  onFavorite,
}: {
  workspaceRef: WorkspaceRef;
  selected: boolean;
  favorite: boolean;
  disabled: boolean;
  colors: Colors;
  onSelect: (id: string) => void;
  onFavorite: (w: WorkspaceFavorite, favorite: boolean) => void;
}) {
  const w = useWorkspace(workspaceRef);
  if (!w) return null;
  const name = w.title || w.name || w.projectDisplayName || w.id;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        borderBottomWidth: 1,
        borderColor: c.border,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`查看 workspace：${name}`}
        disabled={disabled}
        onPress={() => onSelect(w.id)}
        style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, gap: 3 }}
      >
        <Text
          numberOfLines={1}
          style={{
            color: selected ? c.accent : c.foreground,
            fontSize: 12,
            fontWeight: "600",
          }}
        >
          {name}
          {selected ? " · 正在查看" : ""}
        </Text>
        <Text
          numberOfLines={2}
          style={{ color: c.foregroundMuted, fontSize: 10, lineHeight: 15 }}
        >
          {w.directory}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${favorite ? "取消收藏" : "收藏"} workspace：${name}`}
        accessibilityState={{ disabled, selected: favorite }}
        disabled={disabled}
        onPress={() =>
          onFavorite(
            { id: w.id, name, directory: w.directory || w.path || "" },
            !favorite,
          )
        }
        style={{ padding: 10, opacity: disabled ? 0.5 : 1 }}
      >
        <Icon
          name="Star"
          size={17}
          color={favorite ? c.statusWarning : c.foregroundMuted}
        />
      </Pressable>
    </View>
  );
}
export function WorkspacePicker({
  hostId,
  currentId,
  selectedId,
  onSelect,
  colors: c,
  disabled,
  columns,
  onColumnsChange,
}: Props) {
  const list = useRpc(listWorkspaceFavorites),
    set = useRpc(setWorkspaceFavorite),
    qc = useQueryClient(),
    key = ["workspace-favorites", hostId];
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(""),
    [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const current = useWorkspace(currentId),
    selected = useWorkspace(selectedId);
  const query = useQuery({
    queryKey: key,
    queryFn: () => list({}),
    refetchOnWindowFocus: true,
  });
  const favorites = query.data?.favorites || [],
    term = search.trim().toLocaleLowerCase();
  const refs = useWorkspaces({
    where: (w) =>
      w.hostId === hostId &&
      !w.archivingAt &&
      (!term ||
        [w.title, w.name, w.projectDisplayName, w.directory, w.id].some((v) =>
          v?.toLocaleLowerCase().includes(term),
        )),
    orderBy: ["lastPromptAt", "desc"],
  });
  const locked = disabled || saving;
  async function favorite(w: WorkspaceFavorite, value: boolean) {
    if (locked) return;
    setSaving(true);
    setError("");
    try {
      qc.setQueryData(key, await set({ workspace: w, favorite: value }));
      if (!value && selectedId === w.id) onSelect(currentId);
    } catch (e) {
      setError(`收藏更新失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  }
  const choose = (id: string) => {
    onSelect(id);
    setOpen(false);
    setSearch("");
  };
  const activeName =
    selected?.title ||
    selected?.name ||
    favorites.find((w) => w.id === selectedId)?.name ||
    selectedId;
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 10,
        backgroundColor: c.surface1,
        padding: 10,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="FolderOpen" size={15} color={c.accent} />
        <Text
          style={{
            flex: 1,
            color: c.foreground,
            fontSize: 12,
            fontWeight: "600",
          }}
        >
          Workspace 收藏
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            open ? "收起 workspace 搜索" : "搜索和收藏 workspace"
          }
          accessibilityState={{ expanded: open, disabled: locked }}
          disabled={locked}
          onPress={() => setOpen((v) => !v)}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: 6,
            backgroundColor: c.surface2,
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
          }}
        >
          <Icon
            name={open ? "ChevronUp" : "Search"}
            size={13}
            color={c.accent}
          />
          <Text style={{ color: c.accent, fontSize: 11 }}>
            {open ? "收起" : "添加收藏"}
          </Text>
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel="分栏显示所有收藏（含当前）"
        accessibilityState={{ checked: columns, disabled: locked }}
        disabled={locked}
        onPress={() => onColumnsChange(!columns)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 7,
          paddingVertical: 5,
          opacity: locked ? 0.5 : 1,
        }}
      >
        <Icon
          name={columns ? "CircleDot" : "Circle"}
          size={17}
          color={columns ? c.accent : c.foregroundMuted}
        />
        <Text style={{ color: c.foreground, fontSize: 12 }}>
          分栏显示所有收藏（含当前）
        </Text>
      </Pressable>
      <ScrollView
        horizontal
        style={{ maxHeight: 42 }}
        contentContainerStyle={{ gap: 6, paddingVertical: 2 }}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{
            selected: selectedId === currentId,
            disabled: locked,
          }}
          accessibilityLabel={`查看当前 workspace：${current?.title || current?.name || currentId}`}
          disabled={locked}
          onPress={() => choose(currentId)}
          style={{
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: selectedId === currentId ? c.accent : c.border,
            backgroundColor: c.surface2,
          }}
        >
          <Text
            style={{
              fontSize: 12,
              color: selectedId === currentId ? c.accent : c.foreground,
            }}
          >
            当前 workspace
          </Text>
        </Pressable>
        {favorites
          .filter((w) => w.id !== currentId)
          .map((w) => (
            <View
              key={w.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                borderRadius: 7,
                borderWidth: 1,
                borderColor: selectedId === w.id ? c.accent : c.border,
                backgroundColor: c.surface2,
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`查看收藏 workspace：${w.name}，${w.directory}`}
                accessibilityState={{
                  selected: selectedId === w.id,
                  disabled: locked,
                }}
                disabled={locked}
                onPress={() => choose(w.id)}
                style={{
                  paddingLeft: 9,
                  paddingRight: 5,
                  paddingVertical: 7,
                  maxWidth: 180,
                  flexDirection: "row",
                  gap: 5,
                  alignItems: "center",
                }}
              >
                <Icon name="Star" size={11} color={c.statusWarning} />
                <Text
                  numberOfLines={1}
                  style={{
                    flexShrink: 1,
                    fontSize: 12,
                    color: selectedId === w.id ? c.accent : c.foreground,
                  }}
                >
                  {w.name}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`取消收藏 workspace：${w.name}`}
                disabled={locked}
                onPress={() => void favorite(w, false)}
                style={{ padding: 7 }}
              >
                <Icon name="X" size={12} color={c.foregroundMuted} />
              </Pressable>
            </View>
          ))}
      </ScrollView>
      <Text
        numberOfLines={1}
        style={{ color: c.foregroundMuted, fontSize: 11 }}
      >
        {columns
          ? "分栏显示 · 当前 workspace 在最前；点击收藏可定位对应分栏"
          : "正在查看：" + activeName}
        {!columns && selectedId === currentId ? " · 当前 workspace" : ""}
      </Text>
      {!selected ? (
        <Text style={{ color: c.statusWarning, fontSize: 11 }}>
          此 workspace 当前不可用，可能已归档或删除。可切回当前 workspace
          或取消收藏。
        </Text>
      ) : null}
      {open ? (
        <View style={{ gap: 6 }}>
          <TextInput
            autoFocus
            accessibilityLabel="搜索 workspace"
            placeholder="搜索 workspace 名称、路径或 ID…"
            placeholderTextColor={c.foregroundMuted}
            value={search}
            onChangeText={setSearch}
            style={{
              borderWidth: 1,
              borderColor: c.border,
              borderRadius: 7,
              padding: 8,
              color: c.foreground,
              fontSize: 12,
              backgroundColor: c.surface0,
            }}
          />
          <ScrollView
            style={{ maxHeight: 210 }}
            keyboardShouldPersistTaps="handled"
          >
            {refs.map((ref) => (
              <WorkspaceResult
                key={ref.key}
                workspaceRef={ref}
                selected={ref.id === selectedId}
                favorite={favorites.some((w) => w.id === ref.id)}
                disabled={locked || query.isLoading || !!query.error}
                colors={c}
                onSelect={choose}
                onFavorite={(w, value) => void favorite(w, value)}
              />
            ))}
            {!refs.length ? (
              <Text
                style={{ padding: 12, color: c.foregroundMuted, fontSize: 12 }}
              >
                未找到匹配的 workspace。
              </Text>
            ) : null}
          </ScrollView>
          <Text style={{ color: c.foregroundMuted, fontSize: 10 }}>
            搜索当前主机的 workspace，点击星标收藏；取消收藏只移除入口。
          </Text>
        </View>
      ) : null}
      {query.isLoading ? (
        <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>
          正在加载收藏…
        </Text>
      ) : null}
      {query.error ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void query.refetch()}
        >
          <Text style={{ color: c.statusDanger, fontSize: 11 }}>
            收藏加载失败，点击重试。
          </Text>
        </Pressable>
      ) : null}
      {error ? (
        <Text style={{ color: c.statusDanger, fontSize: 11 }}>{error}</Text>
      ) : null}
    </View>
  );
}
