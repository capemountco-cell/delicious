import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";

/** Full-screen vertical pager: one item per screen, swipe or scroll to snap to the next. */
export function Pager<T>(props: {
  items: T[];
  keyOf: (item: T) => string;
  render: (item: T, active: boolean, index: number) => ReactNode;
  start?: number;
  onIndex?: (index: number) => void;
  onNearEnd?: () => void;
  /** Lets the parent move to the next or previous page (e.g. after "Not interested"). */
  goRef?: MutableRefObject<((step: number) => void) | null>;
  /** A last page after the items (a loading spinner while more are on the way). */
  footer?: ReactNode;
}) {
  const { items, keyOf, render, start = 0, onIndex, onNearEnd, goRef, footer } = props;
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(start);
  const onIndexRef = useRef(onIndex);
  onIndexRef.current = onIndex;

  useEffect(() => {
    const el = ref.current;
    if (el && start > 0) el.scrollTop = start * el.clientHeight;
    // only on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const i = Number((e.target as HTMLElement).dataset.index);
          // Tell the parent before re-rendering, so anything the post just left reports
          // (watch time) is learned with the new position already set.
          onIndexRef.current?.(i);
          setIndex(i);
        }
      },
      { root: el, threshold: 0.6 },
    );
    el.querySelectorAll<HTMLElement>(":scope > .page[data-index]").forEach((p) => io.observe(p));
    return () => io.disconnect();
  }, [items.length]);

  useEffect(() => {
    if (index >= items.length - 3) onNearEnd?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, items.length]);

  useEffect(() => {
    if (!goRef) return;
    goRef.current = (step) => ref.current?.scrollTo({ top: (index + step) * ref.current.clientHeight, behavior: "smooth" });
  }, [goRef, index]);

  // Arrow keys and j/k move one page on desktop.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = ref.current;
      if (!el || (e.target as HTMLElement)?.closest("input, textarea")) return;
      const step = e.key === "ArrowDown" || e.key === "j" ? 1 : e.key === "ArrowUp" || e.key === "k" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      el.scrollTo({ top: (index + step) * el.clientHeight, behavior: "smooth" });
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [index]);

  return (
    <div className="pager" ref={ref}>
      {items.map((item, i) => (
        <section className="page" key={keyOf(item)} data-index={i} aria-roledescription="slide" aria-label={`${i + 1} of ${items.length}`}>
          {Math.abs(i - index) <= 2 ? render(item, i === index, i) : null}
        </section>
      ))}
      {footer && <section className="page">{footer}</section>}
    </div>
  );
}
