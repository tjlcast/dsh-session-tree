import { useEffect, useRef, type ReactNode } from "react";
import { Text, View } from "./ui";
import type { PluginAgentPanelProps } from "./host";
import { attachReplyHover } from "./web";
export function ReplyHover({
  text,
  colors,
  label,
  children,
}: {
  text: string;
  colors: PluginAgentPanelProps["theme"]["colors"];
  label?: string;
  children?: ReactNode;
}) {
  const ref = useRef<View>(null);
  useEffect(
    () => attachReplyHover(ref.current, text, colors, label),
    [text, colors, label],
  );
  return (
    <View ref={ref} collapsable={false}>
      {children ?? (
        <Text
          style={{
            color: colors.foregroundMuted,
            fontSize: 12,
            lineHeight: 18,
            whiteSpace: "normal",
          }}
          numberOfLines={2}
        >
          {text}
        </Text>
      )}
    </View>
  );
}
