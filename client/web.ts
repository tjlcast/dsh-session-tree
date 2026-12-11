import { Platform } from "./ui";

// Desktop Pointer Events are attached to the rendered RN Web View. Window-level
// listeners keep the gesture alive after the pointer leaves the narrow handle.
type Pointer = {
  pointerId: number;
  button: number;
  isPrimary?: boolean;
  clientX: number;
  clientY: number;
  preventDefault(): void;
};
type Listener = (event: Pointer) => void;
type PointerTarget = {
  addEventListener(name: string, listener: Listener, options?: unknown): void;
  removeEventListener(
    name: string,
    listener: Listener,
    options?: unknown,
  ): void;
  setPointerCapture?(id: number): void;
  releasePointerCapture?(id: number): void;
  style?: { touchAction: string; userSelect: string; cursor: string };
};
export function attachDesktopDrag(
  target: unknown,
  callbacks: {
    start(x: number, y: number): void;
    move(x: number, y: number): void;
    end(): void;
    cancel(): void;
  },
): () => void {
  if (Platform.OS !== "web") return () => {};
  const element = target as PointerTarget;
  if (!element?.addEventListener) return () => {};
  const events = window as unknown as PointerTarget;
  let pointer: number | null = null;
  const old = element.style
    ? {
        touchAction: element.style.touchAction,
        userSelect: element.style.userSelect,
        cursor: element.style.cursor,
      }
    : null;
  if (element.style)
    Object.assign(element.style, {
      touchAction: "none",
      userSelect: "none",
      cursor: "grab",
    });
  const down: Listener = (e) => {
    if (e.button !== 0 || e.isPrimary === false || pointer !== null) return;
    e.preventDefault();
    pointer = e.pointerId;
    try {
      element.setPointerCapture?.(pointer);
    } catch {}
    callbacks.start(e.clientX, e.clientY);
  };
  const move: Listener = (e) => {
    if (e.pointerId !== pointer) return;
    e.preventDefault();
    callbacks.move(e.clientX, e.clientY);
  };
  const release = () => {
    const id = pointer;
    pointer = null;
    if (id !== null)
      try {
        element.releasePointerCapture?.(id);
      } catch {}
  };
  const up: Listener = (e) => {
    if (e.pointerId !== pointer) return;
    callbacks.move(e.clientX, e.clientY);
    release();
    callbacks.end();
  };
  const cancel: Listener = (e) => {
    if (e.pointerId !== pointer) return;
    release();
    callbacks.cancel();
  };
  const menu: Listener = (e) => e.preventDefault();
  element.addEventListener("pointerdown", down);
  element.addEventListener("contextmenu", menu);
  events.addEventListener("pointermove", move, { passive: false });
  events.addEventListener("pointerup", up);
  events.addEventListener("pointercancel", cancel);
  return () => {
    if (pointer !== null) {
      release();
      callbacks.cancel();
    }
    element.removeEventListener("pointerdown", down);
    element.removeEventListener("contextmenu", menu);
    events.removeEventListener("pointermove", move);
    events.removeEventListener("pointerup", up);
    events.removeEventListener("pointercancel", cancel);
    if (old && element.style) Object.assign(element.style, old);
  };
}

export function attachOutsidePress(
  target: unknown,
  onOutside: () => void,
  alsoInsideTestId?: string,
): () => void {
  if (Platform.OS !== "web") return () => {};
  const element = target as { contains?(node: unknown): boolean };
  if (!element?.contains) return () => {};
  const events = window as unknown as {
    addEventListener(
      name: string,
      fn: (event: { target: unknown }) => void,
      capture: boolean,
    ): void;
    removeEventListener(
      name: string,
      fn: (event: { target: unknown }) => void,
      capture: boolean,
    ): void;
  };
  const listener = (event: { target: unknown }) => {
    // A data attribute works across DSH's retained panels without duplicate DOM ids.
    const title = (event.target as Element | null)?.closest?.("[data-testid]");
    if (
      !element.contains!(event.target) &&
      !(
        alsoInsideTestId &&
        title?.getAttribute("data-testid") === alsoInsideTestId
      )
    )
      onOutside();
  };
  // Capture also observes clicks handled/stopped by the tree or the host app.
  events.addEventListener("pointerdown", listener, true);
  return () => events.removeEventListener("pointerdown", listener, true);
}

// Kept in the browser adapter so native clients retain the inline expand action.
type HoverEvent = { target: unknown; key?: string };
type HoverElement = {
  showPopover?(): void;
  hidePopover?(): void;
  style: Record<string, string>;
  textContent: string | null;
  contains(node: unknown): boolean;
  appendChild(child: HoverElement): void;
  remove(): void;
  setAttribute(name: string, value: string): void;
  getBoundingClientRect(): {
    left: number;
    right: number;
    top: number;
    height: number;
  };
  addEventListener(
    name: string,
    fn: (e: HoverEvent) => void,
    options?: unknown,
  ): void;
  removeEventListener(
    name: string,
    fn: (e: HoverEvent) => void,
    options?: unknown,
  ): void;
};
export function attachReplyHover(
  target: unknown,
  text: string,
  colors: { surface2: string; foreground: string; border: string },
  label = "完整回复",
): () => void {
  if (Platform.OS !== "web") return () => {};
  const anchor = target as HoverElement;
  if (!anchor?.addEventListener) return () => {};
  const browser = window as unknown as {
    innerWidth: number;
    innerHeight: number;
    document: { body: HoverElement; createElement(name: string): HoverElement };
    addEventListener: HoverElement["addEventListener"];
    removeEventListener: HoverElement["removeEventListener"];
  };
  let popup: HoverElement | null = null,
    openTimer: ReturnType<typeof setTimeout> | null = null,
    closeTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelClose = () => {
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = null;
  };
  const hide = () => {
    if (openTimer) clearTimeout(openTimer);
    openTimer = null;
    cancelClose();
    try {
      popup?.hidePopover?.();
    } catch {}
    popup?.remove();
    popup = null;
  };
  const leave = () => {
    if (openTimer) clearTimeout(openTimer);
    openTimer = null;
    cancelClose();
    closeTimer = setTimeout(hide, 180);
  };
  const enter = () => {
    cancelClose();
    if (popup || openTimer) return;
    openTimer = setTimeout(() => {
      openTimer = null;
      const rect = anchor.getBoundingClientRect(),
        width = Math.max(100, Math.min(440, browser.innerWidth - 24)),
        height = Math.max(80, Math.min(360, browser.innerHeight - 24));
      const left =
        rect.left - width - 8 >= 12
          ? rect.left - width - 8
          : rect.right + width + 8 <= browser.innerWidth - 12
            ? rect.right + 8
            : Math.max(
                12,
                Math.min(rect.left, browser.innerWidth - width - 12),
              );
      popup = browser.document.createElement("div");
      popup.setAttribute("role", "tooltip");
      popup.setAttribute("aria-label", label);
      popup.setAttribute("popover", "manual");
      popup.textContent = text;
      Object.assign(popup.style, {
        position: "fixed",
        margin: "0",
        inset: "auto",
        left: `${left}px`,
        top: `${Math.max(12, Math.min(rect.top, browser.innerHeight - height - 12))}px`,
        width: `${width}px`,
        maxHeight: `${height}px`,
        boxSizing: "border-box",
        overflowY: "auto",
        overscrollBehavior: "contain",
        padding: "12px",
        border: `1px solid ${colors.border}`,
        borderRadius: "8px",
        background: colors.surface2,
        color: colors.foreground,
        fontSize: "13px",
        lineHeight: "1.6",
        fontFamily: "system-ui, sans-serif",
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        userSelect: "text",
        boxShadow: "0 8px 28px rgba(0,0,0,0.22)",
        zIndex: "2147483647",
      });
      popup.addEventListener("pointerenter", cancelClose);
      popup.addEventListener("pointerleave", leave);
      browser.document.body.appendChild(popup);
      try {
        popup.showPopover?.();
      } catch {}
      const actualHeight = popup.getBoundingClientRect().height;
      popup.style.top = `${Math.max(12, Math.min(rect.top, browser.innerHeight - actualHeight - 12))}px`;
    }, 500);
  };
  const outside = (e: HoverEvent) => {
    if (!anchor.contains(e.target) && !popup?.contains(e.target)) hide();
  };
  const key = (e: HoverEvent) => {
    if (e.key === "Escape") hide();
  };
  const scroll = (e: HoverEvent) => {
    if (popup?.contains(e.target)) return;
    hide();
  };
  anchor.addEventListener("pointerenter", enter);
  anchor.addEventListener("pointerleave", leave);
  browser.addEventListener("pointerdown", outside, true);
  browser.addEventListener("keydown", key);
  browser.addEventListener("scroll", scroll, true);
  browser.addEventListener("resize", hide);
  return () => {
    hide();
    anchor.removeEventListener("pointerenter", enter);
    anchor.removeEventListener("pointerleave", leave);
    browser.removeEventListener("pointerdown", outside, true);
    browser.removeEventListener("keydown", key);
    browser.removeEventListener("scroll", scroll, true);
    browser.removeEventListener("resize", hide);
  };
}

export function attachDraftSaveShortcut(
  target: unknown,
  save: () => void,
): () => void {
  if (Platform.OS !== "web") return () => {};
  const resolve =
    typeof target === "function" ? (target as () => unknown) : () => target;
  type Key = {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    repeat: boolean;
    isComposing: boolean;
    preventDefault(): void;
    stopPropagation(): void;
  };
  const browser = window as unknown as {
    document: { activeElement: unknown };
    addEventListener(
      name: string,
      fn: (e: Key) => void,
      capture: boolean,
    ): void;
    removeEventListener(
      name: string,
      fn: (e: Key) => void,
      capture: boolean,
    ): void;
  };
  const listener = (e: Key) => {
    const editor = resolve() as { contains?(node: unknown): boolean } | null;
    if (
      e.key?.toLowerCase() !== "s" ||
      !(e.ctrlKey || e.metaKey) ||
      e.altKey ||
      e.shiftKey ||
      e.isComposing ||
      !editor?.contains?.(browser.document.activeElement)
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) save();
  };
  browser.addEventListener("keydown", listener, true);
  return () => browser.removeEventListener("keydown", listener, true);
}
