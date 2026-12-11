import { useSessionRename } from "./session-rename";
import { useAgent, useRpc, type PluginAgentPanelProps } from "./host";
import { ReplyHover } from "./reply-hover";
import { Drafts } from "./drafts";
import { IconAction } from "./copy-action";
import { TranscriptCopy } from "./transcript-copy";
import { ScrollView } from "./ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Text, View, Pressable } from "./ui";
import { latestReply, readReply } from "../shared/replies";
export function ReplyPreview({
  id,
  title,
  current,
  hostId,
  workspaceId,
  colors,
  detail,
  onSelect,
  onOpen,
  onNavigate,
}: {
  id: string;
  title: string;
  current: boolean;
  hostId: string;
  workspaceId: string;
  colors: PluginAgentPanelProps["theme"]["colors"];
  detail: string;
  onSelect: () => void;
  onOpen?: () => void;
  onNavigate?: (id: string) => void;
}) {
  const rename = useSessionRename({ agentId: id, workspaceId, title, colors });
  const get = useRpc(latestReply),
    read = useRpc(readReply),
    qc = useQueryClient();
  const [copyStatus, setCopyStatus] = useState("");
  const [expanded, setExpanded] = useState(false),
    [error, setError] = useState("");
  const status = useAgent(id, (a) => ({
    status: a.status,
    activity: a.lastActivityAt,
  }));
  const key = [
    "latest-reply",
    hostId,
    workspaceId,
    id,
    status?.status,
    status?.activity,
  ];
  const reply = useQuery({
    queryKey: key,
    queryFn: () => get({ workspaceId, agentId: id }),
    enabled:
      !!status &&
      status.status !== "running" &&
      status.status !== "initializing",
    refetchInterval: 15000,
    placeholderData: (previous) => previous,
  });
  async function mark() {
    const version = reply.data?.version;
    if (!version) return;
    try {
      await read({ workspaceId, agentId: id, version });
      qc.setQueryData(key, (old: typeof reply.data) =>
        old?.version === version ? { ...old, unread: false } : old,
      );
      setError("");
    } catch {
      setError("未读标记保存失败，请重试");
    }
  }
  return (
    <View style={{ padding: 9, flex: 1, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {rename.action}
        <Pressable
          testID={`session-node-title-${id}`}
          accessibilityRole="button"
          onPress={() => {
            onSelect();
            void mark();
          }}
          style={{ flex: 1 }}
        >
          <Text
            style={{ color: colors.foreground, fontWeight: "600" }}
            numberOfLines={2}
          >
            {current ? "● 当前 · " : ""}
            {title}
          </Text>
        </Pressable>
        {status?.status === "running" || status?.status === "initializing" ? (
          <View
            accessibilityLabel={
              status.status === "initializing" ? "会话正在启动" : "会话正在运行"
            }
            accessibilityRole="progressbar"
            style={{ padding: 5 }}
          >
            <ActivityIndicator size="small" color={colors.accent} />
          </View>
        ) : null}
        {reply.data?.unread ? (
          <Pressable
            accessibilityLabel="新回复，点击标为已读"
            accessibilityRole="button"
            onPress={() => void mark()}
            style={{ padding: 7 }}
          >
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: colors.statusSuccess,
              }}
            />
          </Pressable>
        ) : null}
      </View>
      {rename.proposal}
      {rename.dialog}
      <Text
        style={{ color: colors.foregroundMuted, fontSize: 11 }}
        numberOfLines={2}
      >
        {detail}
      </Text>
      {reply.data?.text ? (
        <View
          style={{
            padding: 7,
            borderRadius: 5,
            backgroundColor: colors.surface2,
            gap: 4,
          }}
        >
          {expanded ? (
            <ScrollView style={{ maxHeight: 220 }}>
              <Text
                selectable
                style={{
                  color: colors.foreground,
                  fontSize: 12,
                  lineHeight: 18,
                }}
              >
                {reply.data.text}
              </Text>
            </ScrollView>
          ) : (
            <ReplyHover text={reply.data.text} colors={colors} />
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setExpanded(!expanded);
              void mark();
            }}
          >
            <Text style={{ color: colors.accent, fontSize: 11 }}>
              {expanded ? "收起回复" : "查看完整回复"}
            </Text>
          </Pressable>
        </View>
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
        <IconAction
          icon="LocateFixed"
          label="会话定位"
          colors={colors}
          disabled={!onOpen}
          onPress={() => {
            onOpen?.();
            void mark();
          }}
        />
        <TranscriptCopy
          workspaceId={workspaceId}
          agentId={id}
          colors={colors}
          onStatus={setCopyStatus}
        />
        <Drafts
          onForked={onNavigate}
          agentId={id}
          workspaceId={workspaceId}
          hostId={hostId}
          title={title}
          colors={colors}
        />
      </View>
      {copyStatus ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
          {copyStatus}
        </Text>
      ) : null}
      {error || reply.error ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
          {error || "最新回复暂时无法读取"}
        </Text>
      ) : null}
    </View>
  );
}
