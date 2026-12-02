import {
  createEventBus,
  type ExtensionAPI,
  type ExtensionContext,
  type ExtensionHandler,
  type ExtensionUIContext,
  type SessionShutdownEvent,
  type SessionStartEvent,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import {
  stripTerminalSequences,
  Text,
  TuiAltScreen,
  type Component,
  type TUI,
} from "@earendil-works/pi-tui";
import { describe, expect, it, vi } from "vitest";
import sidebarExtension from "./index";
import { useSidebarService } from "./service";

type SessionEvent = "session_start" | "session_shutdown";
type SessionHandler = ExtensionHandler<
  SessionStartEvent | SessionShutdownEvent
>;

function extensionHarness() {
  const handlers = new Map<SessionEvent, SessionHandler[]>();
  const commands = new Map<
    string,
    { handler: (args: string, ctx: ExtensionContext) => Promise<void> | void }
  >();
  const eventBus = createEventBus();
  const pi = {
    events: eventBus,
    on(event: SessionEvent, handler: SessionHandler) {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
      return () => {
        handlers.set(
          event,
          (handlers.get(event) ?? []).filter(
            (candidate) => candidate !== handler
          )
        );
      };
    },
    registerCommand(
      name: string,
      command: {
        handler: (args: string, ctx: ExtensionContext) => Promise<void> | void;
      }
    ) {
      commands.set(name, command);
    },
  } as unknown as ExtensionAPI;

  const emitSession = async (
    event: SessionEvent,
    ctx: ExtensionContext
  ): Promise<void> => {
    await Promise.all(
      (handlers.get(event) ?? []).map((handler) =>
        handler(
          event === "session_start"
            ? ({ reason: "startup" } as SessionStartEvent)
            : ({ reason: "quit" } as SessionShutdownEvent),
          ctx
        )
      )
    );
  };

  return { pi, commands, emitSession };
}

function fakeTheme(): Theme {
  return {
    fg: (_color: string, text: string) => text,
    bg: (_color: string, text: string) => text,
    bold: (text: string) => text,
  } as Theme;
}

function fullscreenTui(originalRoot: Component) {
  const tui = Object.create(TuiAltScreen.prototype) as TUI & {
    layoutRoot?: Component;
    currentLayout?: unknown;
    setLayoutRoot(component: Component | undefined): void;
  };
  Object.assign(tui, {
    mode: "fullscreen",
    layoutRoot: originalRoot,
    currentLayout: undefined,
    requestRender: vi.fn(),
  });
  Object.defineProperty(tui, Symbol.for("@earendil-works/pi-tui/viewport"), {
    value: true,
  });
  return tui;
}

function sessionContext(tui: TUI, theme: Theme) {
  const notify = vi.fn();
  const setWidget = vi.fn(
    (
      _key: string,
      content: string[] | ((tui: TUI, theme: Theme) => Component) | undefined
    ) => {
      if (typeof content === "function") content(tui, theme);
    }
  );

  return {
    ctx: {
      mode: "tui",
      hasUI: true,
      ui: { setWidget, notify } as unknown as ExtensionUIContext,
    } as ExtensionContext,
    notify,
    setWidget,
  };
}

describe("sidebar extension", () => {
  it("accepts registrations before the provider loads and renders a responsive sidebar", async () => {
    const { pi, emitSession } = extensionHarness();
    const service = useSidebarService(pi);
    let status = "idle";
    const widget = service.registerWidget({
      id: "test:status",
      title: "Status",
      create: () => new Text(status, 0, 0),
    });

    sidebarExtension(pi);

    const originalRoot = new Text("main", 0, 0);
    const tui = fullscreenTui(originalRoot);
    const { ctx } = sessionContext(tui, fakeTheme());

    try {
      await emitSession("session_start", ctx);

      const patchedRoot = tui.layoutRoot;
      expect(patchedRoot).toBeDefined();
      expect(patchedRoot).not.toBe(originalRoot);
      expect(patchedRoot!.render(120).join("\n")).toContain("Status");
      expect(patchedRoot!.render(120).join("\n")).toContain("idle");
      expect(
        stripTerminalSequences(patchedRoot!.render(100).join("\n")).trimEnd()
      ).toBe("main");

      status = "working";
      widget.refresh();
      expect(patchedRoot!.render(120).join("\n")).toContain("working");

      widget.dispose();
      expect(
        stripTerminalSequences(patchedRoot!.render(120).join("\n")).trimEnd()
      ).toBe("main");
    } finally {
      await emitSession("session_shutdown", ctx);
    }

    expect(tui.layoutRoot).toBe(originalRoot);
  });

  it("restores the full transcript width while off and shows fresh widgets when turned back on", async () => {
    const { pi, commands, emitSession } = extensionHarness();
    let status = "idle";
    const widget = useSidebarService(pi).registerWidget({
      id: "test:toggle",
      create: () => new Text(status, 0, 0),
    });
    sidebarExtension(pi);
    const sidebar = commands.get("sidebar")!;
    const transcript = "x".repeat(120);
    const tui = fullscreenTui(new Text(transcript, 0, 0));
    const { ctx } = sessionContext(tui, fakeTheme());

    try {
      await emitSession("session_start", ctx);
      expect(tui.render(120).join("\n")).toContain("idle");

      await sidebar.handler("", ctx);
      expect(tui.render(120)).toEqual([transcript]);

      const nextTui = fullscreenTui(new Text("new renderer", 0, 0));
      const { ctx: nextCtx } = sessionContext(nextTui, fakeTheme());
      tui.setLayoutRoot(undefined);
      nextTui.setLayoutRoot(new Text(transcript, 0, 0));
      status = "updated while hidden";
      widget.refresh();
      expect(nextTui.render(120)).toEqual([transcript]);

      await sidebar.handler("", nextCtx);
      expect(nextTui.render(120).join("\n")).toContain(status);
      await sidebar.handler("off", nextCtx);
      await sidebar.handler("off", nextCtx);
      expect(nextTui.render(120)).toEqual([transcript]);
      await sidebar.handler("on", nextCtx);
      expect(nextTui.render(120).join("\n")).toContain(status);
    } finally {
      widget.dispose();
      await emitSession("session_shutdown", ctx);
    }
  });

  it("reapplies the sidebar when Pi creates a new fullscreen renderer", async () => {
    const { pi, emitSession } = extensionHarness();
    const widget = useSidebarService(pi).registerWidget({
      id: "test:renderer-switch",
      create: () => new Text("renderer widget", 0, 0),
    });
    sidebarExtension(pi);

    const firstRoot = new Text("first", 0, 0);
    const firstTui = fullscreenTui(firstRoot);
    const { ctx } = sessionContext(firstTui, fakeTheme());
    const secondRoot = new Text("second", 0, 0);
    const secondTui = fullscreenTui(secondRoot);

    try {
      await emitSession("session_start", ctx);
      firstTui.setLayoutRoot(undefined);
      secondTui.setLayoutRoot(secondRoot);

      expect(secondTui.layoutRoot).not.toBe(secondRoot);
      expect(secondTui.layoutRoot!.render(120).join("\n")).toContain(
        "renderer widget"
      );
    } finally {
      await emitSession("session_shutdown", ctx);
      widget.dispose();
    }

    expect(secondTui.layoutRoot).toBe(secondRoot);
  });

  it("warns instead of patching regular mode when widgets are registered", async () => {
    const { pi, commands, emitSession } = extensionHarness();
    const widget = useSidebarService(pi).registerWidget({
      id: "test:regular",
      create: () => new Text("hidden", 0, 0),
    });
    sidebarExtension(pi);

    const tui = {
      mode: "regular",
      requestRender: vi.fn(),
    } as unknown as TUI;
    const { ctx, notify } = sessionContext(tui, fakeTheme());

    try {
      await emitSession("session_start", ctx);
      expect(notify).toHaveBeenCalledWith(
        expect.stringContaining("fullscreen"),
        "warning"
      );
      notify.mockClear();
      await commands.get("sidebar")!.handler("", ctx);
      expect(notify).toHaveBeenCalledWith(
        expect.stringContaining("fullscreen"),
        "warning"
      );
    } finally {
      widget.dispose();
      await emitSession("session_shutdown", ctx);
    }
  });
});
