import { StrictMode, useEffect, useLayoutEffect, useState, version } from "react";
import type { CSSProperties, ReactNode } from "react";
import { version as reactDomVersion } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, inject, test, vi } from "vitest";
import { page } from "vitest/browser";
import { useStickyAnywhere } from "../src";
import type { UseStickyAnywhereOptions } from "../src";

declare module "vitest" {
  export interface ProvidedContext {
    reactMajor: number;
  }
}

const VIEWPORT = { width: 800, height: 600 };

const frames = (n: number) =>
  new Promise<void>((resolve) => {
    const step = () => (n-- <= 0 ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const rect = (id: string) => document.getElementById(id)!.getBoundingClientRect();
const markerDocTop = () => rect("marker").top + window.scrollY;
const round = (n: number) => Math.round(n * 10) / 10;
const last = <T,>(items: T[]): T | undefined => items[items.length - 1];
const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;

const css = document.createElement("style");
css.textContent = `
  body { margin: 0; }
  .m-box { padding: 0 20px; border: 2px solid; margin: 8px 16px; }
  .m-auto { max-width: 400px; margin: 0 auto; }
  .bb { box-sizing: border-box; padding: 10px; border: 3px solid; }
  .m-bottom { padding: 5px 20px; border: 2px solid; margin: 12px 16px; }
  .prev { height: 20px; margin-bottom: 30px; }
`;
document.head.appendChild(css);

const RealIntersectionObserver = window.IntersectionObserver;
const RealResizeObserver = window.ResizeObserver;

const stopScrollAnchoring = () => {
  document.documentElement.style.overflowAnchor = "none";
  document.body.style.overflowAnchor = "none";
};
const triggers = () => document.getElementById("h")!.previousElementSibling!.childElementCount;

let root: Root;
let container: HTMLElement;
let strict = false;
let history: boolean[] = [];

const render = (node: ReactNode) =>
  root.render(strict ? <StrictMode>{node}</StrictMode> : node);

beforeEach(async () => {
  await page.viewport(VIEWPORT.width, VIEWPORT.height);
  window.scrollTo(0, 0);
  history = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  root.unmount();
  window.IntersectionObserver = RealIntersectionObserver;
  window.ResizeObserver = RealResizeObserver;
  vi.restoreAllMocks();
  container.remove();
  document.documentElement.style.overflowAnchor = "";
  document.body.style.overflowAnchor = "";
  window.scrollTo(0, 0);
});

function Sticky({
  opts,
  className,
  headerStyle,
  children,
}: {
  opts: UseStickyAnywhereOptions;
  className?: string;
  headerStyle?: CSSProperties;
  children?: ReactNode;
}) {
  const { sentinelRef, stickyRef, isSticky, stickyStyle, placeholderStyle } =
    useStickyAnywhere(opts);
  useEffect(() => {
    history.push(isSticky);
  }, [isSticky]);
  return (
    <>
      <div ref={sentinelRef} style={placeholderStyle} />
      <header
        id="h"
        ref={stickyRef}
        className={className}
        style={{ ...stickyStyle, height: 50, background: "#ccc", ...headerStyle }}
      >
        {children ?? (isSticky ? "Stuck" : "Not stuck")}
      </header>
    </>
  );
}

function Page({
  before = 200,
  wrapStyle,
  prev,
  children,
}: {
  before?: number;
  wrapStyle?: CSSProperties;
  prev?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <div style={{ height: before }} />
      <div style={{ overflow: "hidden", ...wrapStyle }}>
        {prev && <div className="prev" />}
        {children}
        <div id="marker" style={{ height: 3000 }} />
      </div>
    </>
  );
}

interface Case {
  opts: Omit<UseStickyAnywhereOptions, "disabled">;
  before?: number;
  className?: string;
  headerStyle?: CSSProperties;
  wrapStyle?: CSSProperties;
  prev?: boolean;
  content?: ReactNode;
}

const renderCase = (c: Case, disabled: boolean) =>
  render(
    <Page before={c.before} wrapStyle={c.wrapStyle} prev={c.prev}>
      <Sticky opts={{ ...c.opts, disabled }} className={c.className} headerStyle={c.headerStyle}>
        {c.content}
      </Sticky>
    </Page>
  );

async function sweep(c: Case) {
  renderCase(c, true);
  await frames(5);
  const h0 = rect("h");
  const flow = { top: h0.top, bottom: h0.bottom, left: h0.left, width: h0.width };
  const marker = markerDocTop();
  renderCase(c, false);
  await frames(8);

  const dir = c.opts.bottom !== undefined && c.opts.top === undefined ? "bottom" : "top";
  const offset = (dir === "top" ? c.opts.top : c.opts.bottom) ?? 0;
  const vh = window.innerHeight;
  const y0 = Math.round(dir === "top" ? flow.top - offset : flow.bottom - (vh - offset));
  let ys = [0, y0 - 50, y0 - 3, y0 - 2, y0 - 1, y0, y0 + 1, y0 + 2, y0 + 3, y0 + 50, y0 + 300];
  if (dir === "bottom") ys.push(Math.round(flow.bottom) + 100);
  ys = [...new Set(ys.filter((y) => y >= 0))].sort((a, b) => a - b);
  ys = [...ys, ...ys.slice(0, -1).reverse()];

  const failures: string[] = [];
  let fixedFrames = 0;
  let watching = true;
  const watch = () => {
    if (!watching) return;
    if (getComputedStyle(document.getElementById("h")!).position === "fixed") {
      fixedFrames++;
      const r = rect("h");
      const edge = dir === "top" ? r.top : r.bottom;
      const expected = dir === "top" ? offset : vh - offset;
      if (!near(edge, expected) || !near(r.left, flow.left) || !near(r.width, flow.width)) {
        failures.push(
          `frame at y=${window.scrollY}: fixed at ${dir}=${round(edge)} left=${round(r.left)} width=${round(r.width)}`
        );
      }
    }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);

  for (const y of ys) {
    window.scrollTo(0, y);
    await frames(4);
    const start = history.length;
    await frames(8);
    const flips = history.length - start;
    const r = rect("h");
    const sy = window.scrollY;
    const problems: string[] = [];
    if (flips) problems.push(`isSticky changed ${flips} times while not scrolling`);
    if (dir === "top") {
      const expected = Math.max(offset, flow.top - sy);
      if (!near(r.top, expected)) problems.push(`top=${round(r.top)}, expected ${round(expected)}`);
    } else {
      const expected = Math.min(vh - offset, flow.bottom - sy);
      if (!near(r.bottom, expected)) {
        problems.push(`bottom=${round(r.bottom)}, expected ${round(expected)}`);
      }
    }
    if (!near(r.left, flow.left)) problems.push(`left=${round(r.left)}, expected ${round(flow.left)}`);
    if (!near(r.width, flow.width)) {
      problems.push(`width=${round(r.width)}, expected ${round(flow.width)}`);
    }
    const shift = markerDocTop() - marker;
    if (!near(shift, 0)) problems.push(`following content moved ${round(shift)}px`);
    if (problems.length) failures.push(`y=${sy}: ${problems.join(", ")}`);
  }
  watching = false;
  return { failures, fixedFrames };
}

async function resize(c: Case, expected: (viewportWidth: number) => { left: number; width: number }) {
  renderCase(c, false);
  await frames(8);
  window.scrollTo(0, 400);
  await frames(8);
  await page.viewport(600, VIEWPORT.height);
  await frames(10);
  const r = rect("h");
  return {
    actual: { top: round(r.top), left: round(r.left), width: round(r.width) },
    expected: { top: 0, ...expected(document.documentElement.clientWidth) },
  };
}

const flexCenter: CSSProperties = { display: "flex", flexDirection: "column", alignItems: "center" };
const centered400 = (viewportWidth: number) => ({ left: (viewportWidth - 400) / 2, width: 400 });

const sweepCases: Record<string, Case> = {
  "top: 0": { opts: { top: 0 } },
  "top offset below where the element starts": { opts: { top: 300 } },
  "top offset with an inline margin": {
    opts: { top: 60 },
    headerStyle: { padding: "0 20px", border: "2px solid", margin: "8px 16px" },
  },
  "margin from a class, after a sibling's margin": { opts: { top: 60 }, className: "m-box", prev: true },
  "auto margins": { opts: { top: 0 }, className: "m-auto", prev: true },
  "box-sizing: border-box": { opts: { top: 0 }, className: "bb" },
  "centered by a flex parent": {
    opts: { top: 0 },
    wrapStyle: flexCenter,
    content: <div style={{ width: 400 }}>content</div>,
  },
  "bottom: 0": { opts: { bottom: 0 }, before: 1000 },
  "bottom offset with a margin": { opts: { bottom: 20 }, before: 1000, className: "m-bottom", prev: true },
  "bottom offset larger than the element's distance from the top": { opts: { bottom: 350 }, before: 1000 },
  "negative top": { opts: { top: -10 } },
  "negative bottom": { opts: { bottom: -10 }, before: 1000 },
};

const fallbackCases: Record<string, Case> = {
  "top offset": { opts: { top: 60 } },
  "bottom offset": { opts: { bottom: 20 }, before: 1000 },
};

const resizeCases: Record<string, [Case, (viewportWidth: number) => { left: number; width: number }]> = {
  "full width": [{ opts: { top: 0 } }, (vw) => ({ left: 0, width: vw })],
  "inline margin": [{ opts: { top: 0 }, headerStyle: { margin: "0 16px" } }, (vw) => ({ left: 16, width: vw - 32 })],
  "auto margins": [{ opts: { top: 0 }, className: "m-auto" }, centered400],
  "centered by a flex parent": [
    { opts: { top: 0 }, wrapStyle: flexCenter, content: <div style={{ width: 400 }}>content</div> },
    centered400,
  ],
};

test("runs on the React version this project targets", () => {
  expect(Number(version.split(".")[0])).toBe(inject("reactMajor"));
  expect(reactDomVersion).toBe(version);
});

describe.each([
  { mode: "without StrictMode", strictMode: false },
  { mode: "in StrictMode", strictMode: true },
])("useStickyAnywhere $mode", ({ strictMode }) => {
  beforeEach(() => {
    strict = strictMode;
  });

  describe("sticks where native position: sticky would", () => {
    test.each(Object.entries(sweepCases))("%s", async (_, c) => {
      const { failures, fixedFrames } = await sweep(c);
      expect(failures).toEqual([]);
      expect(fixedFrames).toBeGreaterThan(0);
    });
  });

  describe("keeps its box when the viewport is resized while stuck", () => {
    test.each(Object.entries(resizeCases))("%s", async (_, [c, expected]) => {
      const { actual, expected: box } = await resize(c, expected);
      expect(actual).toEqual(box);
    });
  });

  describe("keeps up with a scroll that jumps past the whole viewport", () => {
    test.each([
      { direction: "top", c: { opts: { top: 0 }, before: 1000 } },
      { direction: "bottom", c: { opts: { bottom: 0 }, before: 1000 } },
    ])("$direction", async ({ direction, c }) => {
      renderCase(c, true);
      await frames(5);
      const flow = rect("h");
      renderCase(c, false);
      await frames(10);
      for (const y of [2500, 0, 2500]) {
        window.scrollTo(0, y);
        await frames(10);
        const r = rect("h");
        if (direction === "top") {
          expect(round(r.top)).toBe(round(Math.max(0, flow.top - y)));
        } else {
          expect(round(r.bottom)).toBe(round(Math.min(VIEWPORT.height, flow.bottom - y)));
        }
      }
    });
  });

  describe("lets go once its place is clipped away by an overflow ancestor", () => {
    test.each([
      { direction: "top", opts: { top: 0 }, stuckAt: 1500, releasedAt: 0 },
      { direction: "bottom", opts: { bottom: 0 }, stuckAt: 0, releasedAt: 2000 },
    ])("$direction", async ({ opts, stuckAt, releasedAt }) => {
      let setHeight!: (height: number) => void;
      function Clipping() {
        const [height, set] = useState(3000);
        setHeight = set;
        return (
          <>
            <div style={{ position: "relative", overflow: "hidden", height }}>
              <div style={{ position: "absolute", top: 1000, left: 0, right: 0 }}>
                <Sticky opts={opts} />
              </div>
            </div>
            <div style={{ height: 3000 }} />
          </>
        );
      }
      const position = () => getComputedStyle(document.getElementById("h")!).position;
      render(<Clipping />);
      await frames(10);
      window.scrollTo(0, stuckAt);
      await frames(10);
      expect(position()).toBe("fixed");
      setHeight(300);
      await frames(10);
      window.scrollTo(0, releasedAt);
      await frames(10);
      expect(position()).not.toBe("fixed");
    });
  });

  test("works with refs attached after the first render", async () => {
    function Late() {
      const [ready, setReady] = useState(false);
      useEffect(() => {
        const id = setTimeout(() => setReady(true), 50);
        return () => clearTimeout(id);
      }, []);
      const { sentinelRef, stickyRef, stickyStyle, placeholderStyle } = useStickyAnywhere({ top: 0 });
      if (!ready) return <p>loading</p>;
      return (
        <>
          <div ref={sentinelRef} style={placeholderStyle} />
          <header id="h" ref={stickyRef} style={{ ...stickyStyle, height: 50 }} />
        </>
      );
    }
    render(
      <Page>
        <Late />
      </Page>
    );
    await sleep(200);
    await frames(10);
    window.scrollTo(0, 300);
    await frames(20);
    expect(round(rect("h").top)).toBe(0);
  });

  test("never shows a stale stuck state after being re-enabled", async () => {
    const commits: { isSticky: boolean; position: string }[] = [];
    let setDisabled!: (disabled: boolean) => void;
    function Toggle() {
      const [disabled, set] = useState(false);
      setDisabled = set;
      const { sentinelRef, stickyRef, isSticky, stickyStyle, placeholderStyle } = useStickyAnywhere({
        top: 0,
        disabled,
      });
      useLayoutEffect(() => {
        commits.push({ isSticky, position: String(stickyStyle.position ?? "static") });
      });
      return (
        <>
          <div ref={sentinelRef} style={placeholderStyle} />
          <header id="h" ref={stickyRef} style={{ ...stickyStyle, height: 50 }} />
        </>
      );
    }
    render(
      <Page>
        <Toggle />
      </Page>
    );
    await frames(10);

    window.scrollTo(0, 300);
    await frames(10);
    expect(last(commits)!.isSticky).toBe(true);
    let mark = commits.length;
    setDisabled(true);
    await frames(10);
    expect(commits.slice(mark)).not.toContainEqual(expect.objectContaining({ isSticky: true }));
    expect(commits.slice(mark)).not.toContainEqual(expect.objectContaining({ position: "fixed" }));
    window.scrollTo(0, 0);
    await frames(10);
    mark = commits.length;
    setDisabled(false);
    await frames(15);
    expect(commits.slice(mark)).not.toContainEqual(expect.objectContaining({ isSticky: true }));
    expect(commits.slice(mark)).not.toContainEqual(expect.objectContaining({ position: "fixed" }));
    expect(round(rect("h").top)).toBe(200);

    setDisabled(true);
    await frames(10);
    window.scrollTo(0, 300);
    await frames(10);
    mark = commits.length;
    setDisabled(false);
    await frames(15);
    expect(last(commits.slice(mark))?.isSticky).toBe(true);
    expect(round(rect("h").top)).toBe(0);
  });

  test("follows the latest entry when several arrive in one callback", async () => {
    let holding = false;
    let largestBatch = 0;
    const held: { callback: IntersectionObserverCallback; observer?: IntersectionObserver; entries: IntersectionObserverEntry[] }[] = [];
    window.IntersectionObserver = class extends RealIntersectionObserver {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        const slot: (typeof held)[number] = { callback, entries: [] };
        super((entries, observer) => {
          slot.observer = observer;
          if (holding) slot.entries.push(...entries);
          else callback([...slot.entries.splice(0), ...entries], observer);
        }, options);
        held.push(slot);
      }
    };
    renderCase({ opts: { top: 0 } }, false);
    await frames(10);
    holding = true;
    window.scrollTo(0, 300);
    await frames(10);
    window.scrollTo(0, 0);
    await frames(10);
    holding = false;
    for (const slot of held) {
      if (!slot.entries.length) continue;
      largestBatch = Math.max(largestBatch, slot.entries.length);
      slot.callback(slot.entries.splice(0), slot.observer!);
    }
    await frames(15);
    expect(largestBatch).toBeGreaterThanOrEqual(2);
    expect(last(history)).toBe(false);
    expect(round(rect("h").top)).toBe(200);
  });

  describe("follows layout shifts that move it without any scrolling", () => {
    test.each([
      { direction: "top", opts: { top: 60 }, line: 60, edges: [100, 61, 59, 61, 1600, -500, 1600] },
      { direction: "bottom", opts: { bottom: 20 }, line: 580, edges: [500, 579, 581, 579, -1000, 1600, -1000] },
    ])("$direction", async ({ direction, opts, line, edges }) => {
      const sy = 1500;
      const edgeOf = (r: DOMRect) => (direction === "top" ? r.top : r.bottom);
      renderCase({ opts, before: 0 }, true);
      await frames(5);
      const base = edgeOf(rect("h"));
      const at = (edge: number): Case => ({ opts, before: edge - base + sy });
      stopScrollAnchoring();
      renderCase(at(edges[0]!), false);
      await frames(5);
      window.scrollTo(0, sy);
      await frames(10);

      let scrolls = 0;
      const count = () => scrolls++;
      window.addEventListener("scroll", count);
      const failures: string[] = [];
      for (const edge of edges) {
        renderCase(at(edge), false);
        await frames(10);
        const actual = edgeOf(rect("h"));
        const expected = direction === "top" ? Math.max(line, edge) : Math.min(line, edge);
        if (!near(actual, expected)) failures.push(`moved to ${edge}: ${direction}=${round(actual)}, expected ${expected}`);
      }
      window.removeEventListener("scroll", count);
      expect(failures).toEqual([]);
      expect({ scrolls, scrollY: window.scrollY }).toEqual({ scrolls: 0, scrollY: sy });
    });
  });

  test("re-places its trigger when it grows before sticking", async () => {
    const sy = 1500;
    const grown = (height: number): Case => ({ opts: { bottom: 20 }, before: 540 - 50 + sy, headerStyle: { height } });
    stopScrollAnchoring();
    renderCase(grown(50), false);
    await frames(5);
    window.scrollTo(0, sy);
    await frames(10);
    expect(round(rect("h").bottom)).toBe(540);
    renderCase(grown(100), false);
    await frames(10);
    expect(getComputedStyle(document.getElementById("h")!).position).toBe("fixed");
    expect(round(rect("h").bottom)).toBe(580);
  });

  test("re-places its trigger when a viewport resize moves it", async () => {
    renderCase({ opts: { top: 0 }, before: 1000, headerStyle: { marginTop: "10vh" } }, false);
    await frames(10);
    await page.viewport(VIEWPORT.width, 400);
    await frames(10);
    const flowTop = rect("h").top + window.scrollY;
    expect(round(flowTop)).toBe(1040);
    for (const [y, expected] of [
      [flowTop - 10, 10],
      [flowTop + 10, 0],
      [flowTop - 10, 10],
    ] as const) {
      window.scrollTo(0, y);
      await frames(10);
      expect(round(rect("h").top)).toBe(expected);
    }
  });

  describe("picks up a new offset while mounted", () => {
    test.each([
      {
        direction: "top",
        before: 1600,
        steps: [
          { opts: { top: 60 }, at: 100 },
          { opts: { top: 120 }, at: 120 },
          { opts: { top: 60 }, at: 100 },
        ],
      },
      {
        direction: "bottom",
        before: 1990,
        steps: [
          { opts: { bottom: 20 }, at: 540 },
          { opts: { bottom: 80 }, at: 520 },
          { opts: { bottom: 20 }, at: 540 },
        ],
      },
    ])("$direction", async ({ direction, before, steps }) => {
      const sy = 1500;
      renderCase({ opts: steps[0]!.opts, before }, false);
      await frames(5);
      window.scrollTo(0, sy);
      await frames(10);
      for (const { opts, at } of steps) {
        renderCase({ opts, before }, false);
        await frames(10);
        const r = rect("h");
        expect(round(direction === "top" ? r.top : r.bottom)).toBe(at);
        expect(triggers()).toBe(1);
      }
    });
  });

  describe("applies zIndex only while stuck", () => {
    test.each([
      { name: "default", opts: { top: 0 }, zIndex: "1" },
      { name: "custom", opts: { top: 0, zIndex: 7 }, zIndex: "7" },
    ])("$name", async ({ opts, zIndex }) => {
      const z = () => getComputedStyle(document.getElementById("h")!).zIndex;
      renderCase({ opts }, false);
      await frames(10);
      expect(z()).toBe("auto");
      window.scrollTo(0, 300);
      await frames(10);
      expect(z()).toBe(zIndex);
    });
  });

  test("leaves no listeners, observers, or triggers behind", async () => {
    const live = new Set<object>();
    window.IntersectionObserver = class extends RealIntersectionObserver {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        super(callback, options);
        live.add(this);
      }
      disconnect() {
        live.delete(this);
        super.disconnect();
      }
    };
    window.ResizeObserver = class extends RealResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        super(callback);
        live.add(this);
      }
      disconnect() {
        live.delete(this);
        super.disconnect();
      }
    };
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const listeners = () => {
      const net = new Map<unknown, number>();
      for (const [type, listener] of added.mock.calls) {
        if (type === "scroll" || type === "resize") net.set(listener, (net.get(listener) ?? 0) + 1);
      }
      for (const [type, listener] of removed.mock.calls) {
        if (type === "scroll" || type === "resize") net.set(listener, (net.get(listener) ?? 0) - 1);
      }
      return [...net.values()].filter((n) => n > 0).length;
    };
    const state = () => ({ observers: live.size, listeners: listeners(), triggers: triggers() });
    const active = { observers: 2, listeners: 2, triggers: 1 };

    renderCase({ opts: { top: 0 } }, false);
    await frames(10);
    window.scrollTo(0, 300);
    await frames(10);
    expect(state()).toEqual(active);
    renderCase({ opts: { top: 10 } }, false);
    await frames(10);
    expect(state()).toEqual(active);
    renderCase({ opts: { top: 10 } }, true);
    await frames(10);
    expect(state()).toEqual({ observers: 0, listeners: 0, triggers: 0 });
    renderCase({ opts: { top: 0 } }, false);
    await frames(10);
    expect(state()).toEqual(active);
    render(null);
    await frames(5);
    expect({ observers: live.size, listeners: listeners() }).toEqual({ observers: 0, listeners: 0 });
  });

  describe("falls back to the implicit root where a Document root is rejected", () => {
    test.each(Object.entries(fallbackCases))("%s", async (_, c) => {
      let rejected = 0;
      window.IntersectionObserver = class extends RealIntersectionObserver {
        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          if (options?.root instanceof Document) {
            rejected++;
            throw new TypeError("A Document root is not supported");
          }
          super(callback, options);
        }
      };
      const { failures, fixedFrames } = await sweep(c);
      expect(rejected).toBeGreaterThan(0);
      expect(failures).toEqual([]);
      expect(fixedFrames).toBeGreaterThan(0);
    });
  });
});
