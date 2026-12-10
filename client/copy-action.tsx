import type { PluginAgentPanelProps } from "./host";
import { Icon } from "./ui";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "./ui";
export function IconAction({
  busy = false,
  disabled = false,
  colors,
  onPress,
  icon,
  label,
  badge = 0,
  accessibilityLabel = label,
}: {
  busy?: boolean;
  disabled?: boolean;
  colors: PluginAgentPanelProps["theme"]["colors"];
  onPress: () => void;
  icon: string;
  label: string;
  badge?: number;
  accessibilityLabel?: string;
}) {
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function hide() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setVisible(false);
  }
  function show() {
    hide();
    timer.current = setTimeout(() => setVisible(true), 600);
  }
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <View style={{ alignSelf: "flex-start", position: "relative" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ busy, disabled: busy || disabled }}
        disabled={busy || disabled}
        onHoverIn={show}
        onHoverOut={hide}
        onFocus={show}
        onBlur={hide}
        onPress={() => {
          hide();
          onPress();
        }}
        style={({ pressed }) => ({
          padding: 7,
          borderRadius: 5,
          opacity: busy || disabled ? 0.5 : 1,
          backgroundColor: pressed ? colors.surface2 : "transparent",
        })}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : (
          <Icon name={icon} size={16} color={colors.foregroundMuted} />
        )}
      </Pressable>
      {badge > 0 ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: -5,
            right: -7,
            minWidth: 17,
            alignItems: "center",
            borderRadius: 8,
            backgroundColor: colors.surface0,
            paddingHorizontal: 3,
          }}
        >
          <Text
            style={{
              color: colors.statusWarning,
              fontSize: 11,
              fontWeight: "700",
            }}
          >
            {badge > 99 ? "99+" : badge}
          </Text>
        </View>
      ) : null}
      {visible ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            bottom: "100%",
            left: 0,
            paddingHorizontal: 9,
            paddingVertical: 6,
            borderRadius: 5,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface2,
            minWidth: 110,
            zIndex: 10,
          }}
        >
          <Text style={{ color: colors.foreground, fontSize: 12 }}>
            {label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function CopyAction(props: {
  busy: boolean;
  colors: PluginAgentPanelProps["theme"]["colors"];
  onPress: () => void;
}) {
  return <IconAction {...props} icon="Copy" label="复制对话文本" />;
}
