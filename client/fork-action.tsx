import type { PluginAgentPanelProps } from "./host";
import { Icon } from "./ui";
import { useState } from "react";
import { Pressable, Text, View } from "./ui";

type Colors = PluginAgentPanelProps["theme"]["colors"];

export function ForkAction({
  colors: c,
  onPress,
  disabled = false,
  busy = false,
}: {
  colors: Colors;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const unavailable = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="分叉消息"
      accessibilityHint="引用当前会话和输入内容，创建新的会话"
      accessibilityState={{ disabled: unavailable, busy }}
      disabled={unavailable}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        minHeight: 54,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: hovered && !unavailable ? c.accent : c.border,
        backgroundColor:
          pressed || (hovered && !unavailable) ? c.surface2 : c.surface0,
        opacity: unavailable ? 0.45 : pressed ? 0.8 : 1,
      })}
    >
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 8,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: c.surface2,
        }}
      >
        <Icon name="GitFork" size={17} color={c.accent} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: c.accent, fontSize: 13, fontWeight: "600" }}>
          {busy ? "处理中…" : "分叉消息"}
        </Text>
        <Text
          style={{ color: c.foregroundMuted, fontSize: 11, lineHeight: 16 }}
        >
          引用当前会话，在新会话中继续
        </Text>
      </View>
      <Icon name="ArrowUpRight" size={15} color={c.foregroundMuted} />
    </Pressable>
  );
}
