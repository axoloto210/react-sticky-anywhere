import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { UseStickyAnywhereOptions, UseStickyAnywhereReturn } from "./types";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const px = (value: string) => parseFloat(value) || 0;

const UNBOUNDED_MARGIN_PX = 1e6;

interface Geometry {
  left: number;
  width: number;
  topEdge: number;
  bottomEdge: number;
  marginBottom: number;
}

function measure(sentinel: HTMLElement, element: HTMLElement): Geometry {
  const sentinelRect = sentinel.getBoundingClientRect();
  const rect = element.getBoundingClientRect();

  return {
    left: rect.left,
    width: rect.width,
    topEdge: rect.top - sentinelRect.top,
    bottomEdge: rect.bottom - sentinelRect.top,
    marginBottom: px(window.getComputedStyle(element).marginBottom),
  };
}

interface Compensation {
  left: number;
  vertical: number;
  width: number;
}

const noCompensation: Compensation = { left: 0, vertical: 0, width: 0 };

function compensationFor(
  element: HTMLElement,
  direction: "top" | "bottom"
): Compensation {
  const style = window.getComputedStyle(element);
  return {
    left: -px(style.marginLeft),
    vertical: -px(direction === "top" ? style.marginTop : style.marginBottom),
    width:
      style.boxSizing === "border-box"
        ? 0
        : -(
            px(style.paddingLeft) +
            px(style.paddingRight) +
            px(style.borderLeftWidth) +
            px(style.borderRightWidth)
          ),
  };
}

function createIntersectionObserver(
  callback: IntersectionObserverCallback,
  rootMargin: string
): IntersectionObserver {
  try {
    return new IntersectionObserver(callback, {
      root: document,
      threshold: 0,
      rootMargin,
    });
  } catch {
    return new IntersectionObserver(callback, { threshold: 0, rootMargin });
  }
}

const basePlaceholderStyle: CSSProperties = {
  visibility: "hidden",
  position: "relative",
  display: "flow-root",
};

export function useStickyAnywhere<
  SentinelElement extends HTMLElement = HTMLDivElement,
  StickyElement extends HTMLElement = HTMLDivElement
>(
  options: UseStickyAnywhereOptions = {}
): UseStickyAnywhereReturn<SentinelElement, StickyElement> {
  const { top, bottom, zIndex = 1, disabled = false } = options;

  const direction: "top" | "bottom" =
    bottom !== undefined && top === undefined ? "bottom" : "top";
  const offset = direction === "top" ? (top ?? 0) : (bottom ?? 0);

  const sentinelRef = useRef<SentinelElement>(null);
  const stickyRef = useRef<StickyElement>(null);
  const isStickyRef = useRef(false);
  const geometryRef = useRef<Geometry | null>(null);

  const [sentinel, setSentinel] = useState<SentinelElement | null>(null);
  const [stickyElement, setStickyElement] = useState<StickyElement | null>(
    null
  );
  const [isSticky, setIsSticky] = useState(false);
  const [dimensions, setDimensions] = useState<Geometry | null>(null);
  const [remeasuring, setRemeasuring] = useState(false);
  const [compensation, setCompensation] =
    useState<Compensation>(noCompensation);

  useEffect(() => {
    setSentinel(sentinelRef.current);
    setStickyElement(stickyRef.current);
  });

  useEffect(() => {
    if (disabled || !sentinel || !stickyElement) {
      isStickyRef.current = false;
      setIsSticky(false);
      return;
    }

    const trigger = document.createElement("div");
    trigger.setAttribute("aria-hidden", "true");
    trigger.style.cssText =
      "position:absolute;top:0;left:0;width:1px;height:0;pointer-events:none;visibility:hidden;";
    sentinel.appendChild(trigger);

    const placeTrigger = () => {
      if (!isStickyRef.current) {
        geometryRef.current = measure(sentinel, stickyElement);
      }
      const geometry = geometryRef.current;
      if (!geometry) return;
      const edge =
        direction === "top" ? geometry.topEdge : geometry.bottomEdge;
      trigger.style.top = `${edge}px`;
    };
    placeTrigger();

    const rootMargin =
      direction === "top"
        ? `${-offset}px 0px ${UNBOUNDED_MARGIN_PX}px 0px`
        : `${UNBOUNDED_MARGIN_PX}px 0px ${-offset}px 0px`;

    const update = (shouldStick: boolean) => {
      if (shouldStick === isStickyRef.current) return;
      if (shouldStick) {
        placeTrigger();
        setDimensions(geometryRef.current);
      }
      isStickyRef.current = shouldStick;
      setIsSticky(shouldStick);
    };

    const viewportBottom = () =>
      document.documentElement.clientHeight - offset;

    const isPastLine = (triggerTop: number, rootBottom: number) =>
      direction === "top" ? triggerTop < offset : triggerTop > rootBottom;

    const observer = createIntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      update(
        !entry.isIntersecting &&
          isPastLine(
            entry.boundingClientRect.top,
            entry.rootBounds?.bottom ?? viewportBottom()
          )
      );
    }, rootMargin);

    observer.observe(trigger);

    const handleScroll = () => {
      update(isPastLine(trigger.getBoundingClientRect().top, viewportBottom()));
    };
    window.addEventListener("scroll", handleScroll, { passive: true });

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(placeTrigger);
    resizeObserver?.observe(sentinel);
    resizeObserver?.observe(stickyElement);

    const handleResize = () => {
      if (isStickyRef.current) {
        setRemeasuring(true);
      } else {
        placeTrigger();
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      observer.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleScroll);
      trigger.remove();
    };
  }, [sentinel, stickyElement, direction, offset, disabled]);

  useIsomorphicLayoutEffect(() => {
    if (!remeasuring) return;
    if (sentinel && stickyElement) {
      const { left, width } = measure(sentinel, stickyElement);
      setDimensions((prev) => (prev ? { ...prev, left, width } : prev));
    }
    setRemeasuring(false);
  }, [remeasuring, sentinel, stickyElement]);

  const stuck = !disabled && isSticky && !remeasuring ? dimensions : null;

  useIsomorphicLayoutEffect(() => {
    if (!stuck || !stickyElement) return;
    const next = compensationFor(stickyElement, direction);
    setCompensation((prev) =>
      prev.left === next.left &&
      prev.vertical === next.vertical &&
      prev.width === next.width
        ? prev
        : next
    );
  });

  const stickyStyle: CSSProperties = stuck
    ? {
        position: "fixed",
        ...(direction === "top"
          ? { top: offset + compensation.vertical }
          : { bottom: offset + compensation.vertical }),
        left: stuck.left + compensation.left,
        width: stuck.width + compensation.width,
        zIndex,
      }
    : {};

  const placeholderStyle: CSSProperties = stuck
    ? {
        ...basePlaceholderStyle,
        height: Math.max(0, stuck.bottomEdge),
        marginBottom: stuck.marginBottom,
      }
    : { ...basePlaceholderStyle, height: 0 };

  return {
    sentinelRef,
    stickyRef,
    isSticky: disabled ? false : isSticky,
    stickyStyle,
    placeholderStyle,
  };
}
