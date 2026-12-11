import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
  type TouchEvent,
} from "react";
import { colors } from "./host";

export const Platform: { OS: string } = { OS: "web" };
type Style = CSSProperties & {
  paddingHorizontal?: CSSProperties["padding"];
  paddingVertical?: CSSProperties["padding"];
  marginHorizontal?: CSSProperties["margin"];
  marginVertical?: CSSProperties["margin"];
  textAlignVertical?: "top" | "center" | "bottom";
};
type State = {
  busy?: boolean;
  disabled?: boolean;
  selected?: boolean;
  expanded?: boolean;
  checked?: boolean;
};
type Props = {
  children?: ReactNode;
  style?: Style | readonly (Style | false | undefined)[];
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityRole?: string;
  accessibilityState?: State;
};
function css(style: Props["style"]): CSSProperties {
  const merged = Array.isArray(style)
    ? Object.assign({}, ...style.filter(Boolean))
    : (style ?? {});
  const {
    paddingHorizontal,
    paddingVertical,
    marginHorizontal,
    marginVertical,
    textAlignVertical: _align,
    ...rest
  } = merged as Style;
  // Component styles use pixel line heights; React treats bare numbers as ratios.
  if (typeof rest.lineHeight === "number")
    rest.lineHeight = `${rest.lineHeight}px`;
  return {
    boxSizing: "border-box",
    borderStyle: "solid",
    borderWidth: 0,
    minWidth: 0,
    paddingInline: paddingHorizontal,
    paddingBlock: paddingVertical,
    marginInline: marginHorizontal,
    marginBlock: marginVertical,
    ...rest,
  };
}
function aria({
  accessibilityLabel,
  accessibilityRole,
  accessibilityState,
}: Pick<
  Props,
  "accessibilityLabel" | "accessibilityRole" | "accessibilityState"
>) {
  return {
    "aria-label": accessibilityLabel,
    role: accessibilityRole,
    "aria-checked": accessibilityState?.checked,
    "aria-expanded": accessibilityState?.expanded,
    "aria-busy": accessibilityState?.busy,
    "aria-disabled": accessibilityState?.disabled,
    "aria-selected": accessibilityState?.selected,
  };
}
export type View = HTMLDivElement & {
  measureInWindow(
    callback: (x: number, y: number, w: number, h: number) => void,
  ): void;
};
export type ScrollView = HTMLDivElement & {
  scrollTo(
    options: ScrollToOptions | { x?: number; y?: number; animated?: boolean },
  ): void;
};
function assign<T>(ref: Ref<T>, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref) (ref as { current: T | null }).current = value;
}
type ViewProps = Props & {
  accessibilityLiveRegion?: "polite" | "assertive" | "off";
  onTouchStart?: (event: TouchEvent<HTMLDivElement>) => void;
  onLayout?: (event: {
    nativeEvent: { layout: { width: number; height: number } };
  }) => void;
  pointerEvents?: CSSProperties["pointerEvents"];
  collapsable?: boolean;
  testID?: string;
};
export const View = forwardRef<View, ViewProps>(function View(props, ref) {
  const node = useRef<HTMLDivElement | null>(null);
  const layout = useRef(props.onLayout);
  layout.current = props.onLayout;
  const hasLayout = !!props.onLayout;
  const connect = useCallback(
    (element: HTMLDivElement | null) => {
      node.current = element;
      if (element)
        Object.assign(element, {
          measureInWindow(
            callback: (x: number, y: number, w: number, h: number) => void,
          ) {
            const { left, top, width, height } =
              element.getBoundingClientRect();
            callback(left, top, width, height);
          },
        });
      assign(ref, element as View | null);
    },
    [ref],
  );
  useEffect(() => {
    if (!node.current || !hasLayout) return;
    const observer = new ResizeObserver(([entry]) =>
      layout.current?.({
        nativeEvent: {
          layout: {
            width: entry.target.getBoundingClientRect().width,
            height: entry.target.getBoundingClientRect().height,
          },
        },
      }),
    );
    observer.observe(node.current);
    return () => observer.disconnect();
  }, [hasLayout]);
  return (
    <div
      ref={connect}
      {...aria(props)}
      data-testid={props.testID}
      aria-live={props.accessibilityLiveRegion}
      onTouchStart={props.onTouchStart}
      style={{
        display: "flex",
        flexDirection: "column",
        position: "relative",
        pointerEvents: props.pointerEvents,
        ...css(props.style),
      }}
    >
      {props.children}
    </div>
  );
});
export function Text(
  props: Props & { numberOfLines?: number; selectable?: boolean },
) {
  return (
    <span
      {...aria(props)}
      style={{
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        lineHeight: 1.4,
        userSelect: props.selectable === false ? "none" : undefined,
        ...(props.numberOfLines
          ? {
              display: "-webkit-box",
              WebkitBoxOrient: "vertical",
              WebkitLineClamp: props.numberOfLines,
              maxBlockSize: `calc(${props.numberOfLines} * 1lh)`,
              overflow: "hidden",
            }
          : {}),
        ...css(props.style),
      }}
    >
      {props.children}
    </span>
  );
}
type PressState = { pressed: boolean; hovered: boolean; focused: boolean };
type PressProps = Omit<Props, "style"> & {
  style?: Props["style"] | ((state: PressState) => Props["style"]);
  disabled?: boolean;
  onPress?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onHoverIn?: () => void;
  onHoverOut?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  hitSlop?: number;
  testID?: string;
};
export const Pressable = forwardRef<HTMLButtonElement, PressProps>(
  function Pressable(props, ref) {
    const [pressed, press] = useState(false),
      [hovered, hover] = useState(false),
      [focused, focus] = useState(false);
    const style =
      typeof props.style === "function"
        ? props.style({ pressed, hovered, focused })
        : props.style;
    return (
      <button
        ref={ref}
        type="button"
        {...aria(props)}
        data-testid={props.testID}
        disabled={props.disabled}
        onClick={props.onPress}
        onPointerEnter={() => {
          hover(true);
          props.onHoverIn?.();
        }}
        onPointerLeave={() => {
          hover(false);
          press(false);
          props.onHoverOut?.();
        }}
        onPointerDown={() => {
          press(true);
          props.onPressIn?.();
        }}
        onPointerUp={() => {
          press(false);
          props.onPressOut?.();
        }}
        onPointerCancel={() => {
          press(false);
          props.onPressOut?.();
        }}
        onFocus={() => {
          focus(true);
          props.onFocus?.();
        }}
        onBlur={() => {
          focus(false);
          props.onBlur?.();
        }}
        style={{
          display: "flex",
          flexDirection: "column",
          position: "relative",
          appearance: "none",
          background: "transparent",
          color: "inherit",
          textAlign: "left",
          font: "inherit",
          padding: 0,
          cursor: props.disabled ? "default" : "pointer",
          ...css(style),
        }}
      >
        {props.children}
      </button>
    );
  },
);
export function TextInput(
  props: Props & {
    value: string;
    onChangeText(value: string): void;
    placeholder?: string;
    placeholderTextColor?: string;
    multiline?: boolean;
    maxLength?: number;
    scrollEnabled?: boolean;
    textAlignVertical?: string;
    editable?: boolean;
    keyboardType?: string;
    autoFocus?: boolean;
    selectTextOnFocus?: boolean;
  },
) {
  const common = {
    ...aria(props),
    value: props.value,
    placeholder: props.placeholder,
    maxLength: props.maxLength,
    disabled: props.editable === false,
    autoFocus: props.autoFocus,
    onFocus: props.selectTextOnFocus
      ? (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) =>
          event.target.select()
      : undefined,
    style: {
      display: "block",
      background: "transparent",
      color: "inherit",
      font: "inherit",
      ...css(props.style),
    },
  };
  if (props.multiline)
    return (
      <textarea
        {...common}
        onChange={(event) => props.onChangeText(event.target.value)}
      />
    );
  return (
    <input
      {...common}
      type="text"
      inputMode={props.keyboardType ? "numeric" : undefined}
      onChange={(event) => props.onChangeText(event.target.value)}
    />
  );
}
export const ScrollView = forwardRef<
  ScrollView,
  Props & {
    horizontal?: boolean;
    fillHeight?: boolean;
    testID?: string;
    scrollEnabled?: boolean;
    keyboardShouldPersistTaps?: string;
    nestedScrollEnabled?: boolean;
    contentContainerStyle?: Props["style"];
    showsHorizontalScrollIndicator?: boolean;
    showsVerticalScrollIndicator?: boolean;
  }
>(function ScrollView(props, ref) {
  const connect = useCallback(
    (element: HTMLDivElement | null) => {
      if (element && !Object.hasOwn(element, "scrollTo")) {
        const nativeScroll = element.scrollTo.bind(element);
        Object.assign(element, {
          scrollTo(
            options: ScrollToOptions & {
              x?: number;
              y?: number;
              animated?: boolean;
            },
          ) {
            nativeScroll({
              left: options.x ?? options.left,
              top: options.y ?? options.top,
              behavior: options.animated ? "smooth" : options.behavior,
            });
          },
        });
      }
      assign(ref, element as ScrollView | null);
    },
    [ref],
  );
  const overflow = props.scrollEnabled === false ? "hidden" : "auto";
  return (
    <div
      ref={connect}
      {...aria(props)}
      data-testid={props.testID}
      style={{
        minHeight: 0,
        overflowX: props.horizontal ? overflow : "hidden",
        overflowY: props.horizontal ? "hidden" : overflow,
        ...css(props.style),
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: props.horizontal ? "row" : "column",
          height: props.fillHeight ? "100%" : undefined,
          minHeight: props.fillHeight ? 0 : undefined,
          ...css(props.contentContainerStyle),
        }}
      >
        {props.children}
      </div>
    </div>
  );
});
export function Switch(props: {
  accessibilityLabel?: string;
  value: boolean;
  disabled?: boolean;
  onValueChange(value: boolean): void;
  trackColor?: { true: string; false: string };
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      aria-label={props.accessibilityLabel}
      checked={props.value}
      disabled={props.disabled}
      style={{ accentColor: props.trackColor?.true }}
      onChange={(event) => props.onValueChange(event.target.checked)}
    />
  );
}
const glyphs: Record<string, string> = {
  Copy: "▣",
  NotebookPen: "▤",
  LocateFixed: "⊙",
  GitFork: "⑂",
  ArrowUpRight: "↗",
  ChevronRight: "▸",
  ChevronDown: "▾",
  ChevronUp: "▴",
  FolderOpen: "▱",
  Star: "★",
  Search: "⌕",
  CircleDot: "◉",
  Circle: "○",
  X: "×",
  SquareCheck: "☑",
  Square: "□",
  Sparkles: "✦",
  StopCircle: "⊡",
  ClipboardCopy: "▣",
  Check: "✓",
  FileText: "▤",
  RotateCcw: "↶",
  Clipboard: "▣",
  WandSparkles: "🪄",
  Archive: "▣",
};
export function Icon({
  name,
  size,
  color,
}: {
  name: string;
  size: number;
  color: string;
}) {
  return (
    <span aria-hidden="true" style={{ color, fontSize: size, lineHeight: 1 }}>
      {glyphs[name] ?? "◇"}
    </span>
  );
}
export function ActivityIndicator({
  color,
}: {
  color: string;
  size?: string | number;
}) {
  return (
    <span role="status" aria-label="处理中" style={{ color }}>
      •••
    </span>
  );
}
const toast = {
  show(
    message: string,
    options: { variant?: string; durationMs?: number } = {},
  ) {
    const node = document.createElement("div");
    node.setAttribute("role", "status");
    node.textContent = message;
    Object.assign(node.style, {
      position: "fixed",
      bottom: "24px",
      right: "24px",
      zIndex: "2147483647",
      maxWidth: "min(420px, 90vw)",
      padding: "12px 16px",
      borderRadius: "10px",
      background: "Canvas",
      color: "CanvasText",
      border: "1px solid GrayText",
      boxShadow: "0 4px 20px #0003",
      fontSize: "13px",
      pointerEvents: "none",
    });
    document.body.append(node);
    setTimeout(() => node.remove(), options.durationMs ?? 2600);
  },
};
export const useToast = () => toast;
function Dialog({
  title,
  icon,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  icon?: ReactNode;
  open: boolean;
  onOpenChange(open: boolean): void;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    titleId = useId();
  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal();
    if (!open && ref.current?.open) ref.current.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onOpenChange(false);
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false);
      }}
      style={{
        width: "min(860px, 94vw)",
        maxHeight: "90vh",
        padding: 0,
        overflow: "auto",
        color: colors.foreground,
        background: colors.surface0,
        border: "1px solid " + colors.border,
        borderRadius: 12,
      }}
    >
      {open && (
        <div>
          <header
            style={{
              display: "flex",
              gap: 8,
              alignItems: "center",
              padding: "12px 16px",
              borderBottom: "1px solid " + colors.border,
            }}
          >
            {icon}
            <strong id={titleId} style={{ flex: 1 }}>
              {title}
            </strong>
            <Pressable
              accessibilityLabel="关闭"
              onPress={() => onOpenChange(false)}
              style={{ padding: 6 }}
            >
              ×
            </Pressable>
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}
export const Modal = Object.assign(Dialog, {
  Content: ({
    children,
    contentContainerStyle,
  }: {
    children?: ReactNode;
    contentContainerStyle?: Props["style"];
  }) => <View style={contentContainerStyle}>{children}</View>,
});
export async function copyText(text: string) {
  await navigator.clipboard.writeText(text);
}
