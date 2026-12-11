import { useEffect, useRef, useState } from "react";
import type { PluginAgentPanelProps } from "./host";
import { useToast, type View } from "./ui";

type Card = { id: string; label: string };
export function useArchiveMotion(c: PluginAgentPanelProps["theme"]["colors"]) {
  const stageRef = useRef<View>(null),
    archiveTabRef = useRef<View>(null),
    listRef = useRef<View>(null);
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const alive = useRef(true),
    animations = useRef(new Set<Animation>()),
    flights = useRef(new Set<HTMLElement>());
  const [feedback, setFeedback] = useState<{
    count: number;
    id: string;
  } | null>(null);
  const [received, setReceived] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const toast = useToast();
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      for (const animation of animations.current) animation.cancel();
      for (const flight of flights.current) flight.remove();
    };
  }, []);
  async function play(node: HTMLElement, frames: Keyframe[], duration: number) {
    if (!alive.current) return;
    const animation = node.animate(frames, {
      duration,
      easing: "ease-in-out",
      fill: "forwards",
    });
    animations.current.add(animation);
    try {
      await animation.finished;
    } catch {
      /* Unmount cancels motion, not the confirmed archive. */
    } finally {
      animation.cancel();
      animations.current.delete(animation);
    }
  }
  async function archive(cards: Card[], commit: () => void) {
    if (!cards.length) {
      commit();
      return;
    }
    clearTimeout(timer.current);
    if (alive.current) {
      setFeedback(null);
      setReceived(false);
    }
    const source = cardRefs.current.get(cards[0].id),
      target = archiveTabRef.current;
    const stage = stageRef.current,
      list = listRef.current;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const tasks: Promise<void>[] = [];
    let flight: HTMLElement | undefined;
    try {
      if (alive.current && !reduced && stage && source && target && list) {
        const from = source.getBoundingClientRect(),
          to = target.getBoundingClientRect();
        const area = list.getBoundingClientRect(),
          origin = stage.getBoundingClientRect();
        if (
          from.width &&
          from.height &&
          from.right > area.left &&
          from.left < area.right &&
          from.bottom > area.top &&
          from.top < area.bottom
        ) {
          flight = document.createElement("div");
          flight.setAttribute("aria-hidden", "true");
          flight.dataset.testid = "draft-archive-flight";
          flight.textContent = `${cards[0].label}\n移入已归档${cards.length > 1 ? ` · ${cards.length} 条` : ""}`;
          Object.assign(flight.style, {
            position: "absolute",
            left: `${from.left - origin.left}px`,
            top: `${from.top - origin.top}px`,
            width: `${from.width}px`,
            height: `${from.height}px`,
            zIndex: "1000",
            pointerEvents: "none",
            border: `1px solid ${c.accent}`,
            borderRadius: "9px",
            padding: "10px",
            boxSizing: "border-box",
            background: c.surface2,
            color: c.foreground,
            fontSize: "12px",
            overflow: "hidden",
            whiteSpace: "pre-line",
          });
          stage.append(flight);
          flights.current.add(flight);
          const dx = to.left + to.width / 2 - from.left - from.width / 2;
          const dy = to.top + to.height / 2 - from.top - from.height / 2;
          tasks.push(
            play(
              flight,
              [
                { transform: "translate(0,0) scale(1)", opacity: 1 },
                {
                  transform: `translate(${dx * 0.55}px,${dy * 0.55 - 18}px) scale(.82)`,
                  opacity: 1,
                  offset: 0.55,
                },
                {
                  transform: `translate(${dx}px,${dy}px) scale(.16)`,
                  opacity: 0,
                },
              ],
              440,
            ),
          );
        }
        for (const card of cards) {
          const wrapper = cardRefs.current.get(card.id)?.parentElement;
          if (wrapper)
            tasks.push(
              play(
                wrapper,
                [
                  { width: "172px", marginRight: "0px", opacity: 1 },
                  { opacity: 0, offset: 0.18 },
                  { width: "0px", marginRight: "-8px", opacity: 0 },
                ],
                440,
              ),
            );
        }
      }
      await Promise.all(tasks);
    } finally {
      if (flight) {
        flight.remove();
        flights.current.delete(flight);
      }
      // Even an unmounted panel must cache the result already confirmed by the server.
      commit();
    }
    if (!alive.current) return;
    setReceived(true);
    setFeedback({ count: cards.length, id: cards[0].id });
    toast.show(`已将 ${cards.length} 条草稿移入已归档`, {
      variant: "success",
      durationMs: 2400,
    });
    if (!reduced && target)
      await play(
        target,
        [
          { transform: "scale(1)" },
          { transform: "scale(1.07)" },
          { transform: "scale(1)" },
        ],
        360,
      );
    if (alive.current)
      timer.current = setTimeout(() => setReceived(false), 1800);
  }
  return {
    stageRef,
    archiveTabRef,
    listRef,
    cardRefs,
    archive,
    cardStyle: (_id: string) => ({ width: 172, flexShrink: 0 }),
    tabStyle: {
      borderWidth: 1,
      borderColor: received ? c.statusSuccess : "transparent",
      borderRadius: 9,
    },
    feedback,
    overlay: null,
    clearFeedback: () => {
      setFeedback(null);
      setReceived(false);
    },
  };
}
