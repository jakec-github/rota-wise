import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";

// The gap between the field and the list under it, and the least room below
// that is worth opening into before the list goes above the field instead.
const GAP = 6;
const MIN_BELOW = 160;
const MAX_HEIGHT = 240;
// Narrow fields, like the Allocation rules' "+ person", still get a list wide
// enough to read.
const MIN_WIDTH = 224;

// PickerPopover floats the volunteer picker's list over whatever follows the
// field, rather than in the page's flow, so neither a scrolling dialog nor a
// card that clips what overflows it can cut the list off (issue #353).
//
// It is portalled, and where to is the point. A modal <dialog> sits in the top
// layer and makes everything outside it inert, so a list portalled to the body
// would be drawn under the dialog and could not be pressed. It goes into the
// nearest dialog instead, and only to the body when there is none. Being fixed
// to the viewport, it is not clipped by the dialog's own scrolling either.
//
// Anything that closes on a press outside itself must treat a press in here as
// inside: it is marked data-floating for that.
export default function PickerPopover({
  anchor,
  id,
  className,
  children,
}: {
  // The field the list hangs from. Mounted before the list is, since the list
  // only opens from it.
  anchor: RefObject<HTMLElement | null>;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Where the field is decides where the list goes, once, as it opens.
  const [host] = useState<HTMLElement>(
    () => anchor.current?.closest("dialog") ?? document.body,
  );

  // Placed by writing to its style, not through state: the list follows a
  // field the browser moves, which is outside React.
  useLayoutEffect(() => {
    const el = anchor.current;
    const list = box.current;
    if (!el || !list) return;

    function measure() {
      const rect = el!.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - GAP * 2;
      const above = rect.top - GAP * 2;
      const width = Math.max(rect.width, MIN_WIDTH);
      const left = Math.max(
        GAP,
        Math.min(rect.left, window.innerWidth - width - GAP),
      );
      const up = below < MIN_BELOW && above > below;
      list!.style.left = `${left}px`;
      list!.style.width = `${width}px`;
      list!.style.top = up ? "" : `${rect.bottom + GAP}px`;
      list!.style.bottom = up ? `${window.innerHeight - rect.top + GAP}px` : "";
      list!.style.maxHeight = `${Math.min(MAX_HEIGHT, Math.max(up ? above : below, 120))}px`;
      list!.style.visibility = "visible";
    }

    measure();
    // Capture, so a scroll inside the dialog moves the list with its field.
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [anchor]);

  return createPortal(
    <div
      ref={box}
      id={id}
      className={className}
      data-floating=""
      // Hidden until measured, so it never flashes at the corner.
      style={{ position: "fixed", visibility: "hidden" }}
    >
      {children}
    </div>,
    host,
  );
}
