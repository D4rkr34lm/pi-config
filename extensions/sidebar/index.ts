import type {
  ExtensionAPI,
  ExtensionUIContext,
  Theme,
} from "@earendil-works/pi-coding-agent";
import {
  Box,
  Container,
  HStack,
  isViewportTUI,
  ScrollView,
  Spacer,
  Text,
  truncateToWidth,
  TuiAltScreen,
  visibleWidth,
  type Component,
  type TUI,
} from "@earendil-works/pi-tui";
import {
  sidebarServiceEvents,
  type SidebarWidgetReference,
  type SidebarWidgetRegistration,
  type SidebarWidgetVisibilityRequest,
} from "./service";

const BOOTSTRAP_WIDGET_ID = "sidebar-service:bootstrap";
const ROOT_PATCH = Symbol.for("@d4rkr34lm/pi-sidebar/root-patch");
const PROTOTYPE_PATCH = Symbol.for(
  "@d4rkr34lm/pi-sidebar/set-layout-root-patch"
);
const SIDEBAR_WIDTH = 36;
const MIN_MAIN_WIDTH = 72;
const SIDEBAR_GAP = 1;
const MIN_TERMINAL_WIDTH = MIN_MAIN_WIDTH + SIDEBAR_WIDTH + SIDEBAR_GAP;

type DisposableComponent = Component & { dispose?(): void };
type InternalViewportTui = TUI & { layoutRoot?: Component };

interface RootPatchMetadata {
  readonly owner: object;
  readonly originalRoot: Component;
}

interface MountedSidebar {
  readonly tui: TUI;
  readonly originalRoot: Component;
  readonly wrapper: Component;
  readonly content: Container;
}

type MountResult = "mounted" | "regular" | "missing-root";

interface LayoutRootPrototypePatch {
  owner: object;
  readonly original: (
    this: TuiAltScreen,
    component: Component | undefined
  ) => void;
  readonly patched: (
    this: TuiAltScreen,
    component: Component | undefined
  ) => void;
  wrap?: (tui: TUI, component: Component | undefined) => Component | undefined;
}

function isWidgetRegistration(
  data: unknown
): data is SidebarWidgetRegistration {
  if (typeof data !== "object" || data === null) return false;
  const registration = data as Partial<SidebarWidgetRegistration>;
  return (
    typeof registration.token === "object" &&
    registration.token !== null &&
    typeof registration.widget?.id === "string" &&
    typeof registration.widget.create === "function"
  );
}

function isWidgetReference(data: unknown): data is SidebarWidgetReference {
  if (typeof data !== "object" || data === null) return false;
  const reference = data as Partial<SidebarWidgetReference>;
  return (
    typeof reference.token === "object" &&
    reference.token !== null &&
    typeof reference.id === "string"
  );
}

function getRootPatchMetadata(
  component: Component
): RootPatchMetadata | undefined {
  const metadata = (component as unknown as Record<PropertyKey, unknown>)[
    ROOT_PATCH
  ];
  if (typeof metadata !== "object" || metadata === null) return undefined;

  const candidate = metadata as Partial<RootPatchMetadata>;
  return typeof candidate.owner === "object" && candidate.originalRoot
    ? (candidate as RootPatchMetadata)
    : undefined;
}

function tagPatchedRoot(
  component: Component,
  metadata: RootPatchMetadata
): Component {
  Object.defineProperty(component, ROOT_PATCH, {
    configurable: true,
    value: metadata,
  });
  return component;
}

function installLayoutRootPatch(
  owner: object,
  wrap: LayoutRootPrototypePatch["wrap"]
) {
  const prototype = TuiAltScreen.prototype as typeof TuiAltScreen.prototype &
    Record<PropertyKey, unknown>;
  const existing = prototype[PROTOTYPE_PATCH] as
    | LayoutRootPrototypePatch
    | undefined;

  const patch =
    existing ??
    (() => {
      const original = prototype.setLayoutRoot;
      const state: LayoutRootPrototypePatch = {
        owner,
        original,
        patched(component) {
          const next = state.wrap?.(this, component) ?? component;
          state.original.call(this, next);
        },
        wrap,
      };
      prototype.setLayoutRoot = state.patched;
      Object.defineProperty(prototype, PROTOTYPE_PATCH, {
        configurable: true,
        value: state,
      });
      return state;
    })();

  patch.owner = owner;
  patch.wrap = wrap;

  return {
    setWithoutPatch(tui: TUI, component: Component | undefined) {
      patch.original.call(tui as TuiAltScreen, component);
    },
    dispose() {
      if (patch.owner !== owner) return;
      patch.wrap = undefined;
      if (prototype.setLayoutRoot === patch.patched) {
        prototype.setLayoutRoot = patch.original;
        delete prototype[PROTOTYPE_PATCH];
      }
    },
  };
}

function widgetHeading(title: string, theme: Theme): Component {
  return {
    render(width) {
      const label = truncateToWidth(title, width, "…");
      const remaining = width - visibleWidth(label);
      return [
        theme.bold(theme.fg("accent", label)) +
          (remaining > 1
            ? ` ${theme.fg("dim", "─".repeat(remaining - 1))}`
            : ""),
      ];
    },
    invalidate() {},
  };
}

export default function sidebarExtension(pi: ExtensionAPI) {
  const owner = {};
  const registrations = new Map<string, SidebarWidgetRegistration>();
  let enabled = true;
  let mounted: MountedSidebar | undefined;
  let renderedComponents = new Map<string, DisposableComponent>();
  let currentTheme: Theme | undefined;

  const sidebarVisibleAt = (width: number) =>
    registrations.size > 0 && width >= MIN_TERMINAL_WIDTH;

  const disposeRenderedComponents = () => {
    [...renderedComponents.values()].forEach((component) =>
      component.dispose?.()
    );
    renderedComponents = new Map();
  };

  const rebuildSidebar = () => {
    if (!mounted || !currentTheme) return;
    const { tui, content } = mounted;
    const theme = currentTheme;

    disposeRenderedComponents();
    const ordered = [...registrations.values()].sort(
      (left, right) =>
        (left.widget.order ?? 0) - (right.widget.order ?? 0) ||
        left.widget.id.localeCompare(right.widget.id)
    );
    const created = ordered.map((registration) => {
      try {
        return {
          registration,
          component: registration.widget.create(tui, theme),
          disposable: true,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          registration,
          component: new Text(
            theme.fg("error", `Widget failed: ${message}`),
            0,
            0
          ),
          disposable: false,
        };
      }
    });

    renderedComponents = new Map(
      created
        .filter((entry) => entry.disposable)
        .map((entry) => [entry.registration.widget.id, entry.component])
    );

    content.clear();
    created.forEach(({ registration, component }, index) => {
      const widget = new Box(1, 0);
      if (registration.widget.title) {
        widget.addChild(widgetHeading(registration.widget.title, theme));
      }
      widget.addChild(component);
      if (index > 0) content.addChild(new Spacer(1));
      content.addChild(widget);
    });

    content.invalidate();
    tui.requestRender();
  };

  const createPatchedRoot = (
    tui: TUI,
    root: Component,
    theme: Theme
  ): Component => {
    const existingMetadata = getRootPatchMetadata(root);
    if (existingMetadata?.owner === owner) return root;

    disposeRenderedComponents();
    const originalRoot = existingMetadata?.originalRoot ?? root;
    const content = new Container();
    const sidebar = new ScrollView(content, {
      overscroll: "contain",
      scrollbar: "auto",
      scrollbarTrackStyle: (text) => theme.fg("scrollbarTrack", text),
      scrollbarThumbStyle: (text) => theme.fg("scrollbarThumb", text),
    });
    const wrapper = tagPatchedRoot(
      new HStack(
        [
          {
            component: originalRoot,
            basis: 0,
            grow: 1,
            shrink: 1,
            minSize: MIN_MAIN_WIDTH,
          },
          {
            component: sidebar,
            basis: SIDEBAR_WIDTH,
            grow: 0,
            shrink: 0,
            minSize: SIDEBAR_WIDTH,
            maxSize: SIDEBAR_WIDTH,
            visible: ({ width }) => sidebarVisibleAt(width),
          },
        ],
        { gap: SIDEBAR_GAP, align: "stretch" }
      ),
      { owner, originalRoot }
    );

    mounted = { tui, originalRoot, wrapper, content };
    rebuildSidebar();
    return wrapper;
  };

  const layoutPatch = installLayoutRootPatch(owner, (tui, component) => {
    if (!component) {
      if (mounted?.tui === tui) {
        disposeRenderedComponents();
        mounted = undefined;
      }
      return undefined;
    }
    if (!enabled || !currentTheme) return component;
    return createPatchedRoot(tui, component, currentTheme);
  });

  const mountFromUi = (ui: ExtensionUIContext): MountResult => {
    let result: MountResult = "missing-root";

    ui.setWidget(BOOTSTRAP_WIDGET_ID, (tui, theme) => {
      currentTheme = theme;
      queueMicrotask(() => ui.setWidget(BOOTSTRAP_WIDGET_ID, undefined));

      if (!isViewportTUI(tui)) {
        result = "regular";
        return new Container();
      }

      const root = (tui as InternalViewportTui).layoutRoot;
      if (!root) return new Container();

      tui.setLayoutRoot(root);
      result = "mounted";
      return new Container();
    });

    return result as MountResult;
  };

  const restoreRoot = () => {
    if (!mounted) return;
    const internal = mounted.tui as InternalViewportTui;
    if (internal.layoutRoot === mounted.wrapper) {
      layoutPatch.setWithoutPatch(mounted.tui, mounted.originalRoot);
    }
    disposeRenderedComponents();
    mounted = undefined;
  };

  pi.events.on(sidebarServiceEvents.register, (data) => {
    if (!isWidgetRegistration(data)) return;
    registrations.set(data.widget.id, data);
    rebuildSidebar();
  });

  pi.events.on(sidebarServiceEvents.unregister, (data) => {
    if (!isWidgetReference(data)) return;
    const current = registrations.get(data.id);
    if (current?.token !== data.token) return;
    registrations.delete(data.id);
    rebuildSidebar();
  });

  pi.events.on(sidebarServiceEvents.refresh, (data) => {
    if (!isWidgetReference(data)) return;
    const current = registrations.get(data.id);
    if (current?.token !== data.token) return;
    rebuildSidebar();
  });

  pi.events.on(sidebarServiceEvents.visibility, (data) => {
    if (!mounted || !isWidgetReference(data)) return;
    const request = data as Partial<SidebarWidgetVisibilityRequest>;
    if (
      registrations.get(data.id)?.token === data.token &&
      typeof request.terminalWidth === "number" &&
      sidebarVisibleAt(request.terminalWidth) &&
      typeof request.onVisible === "function"
    ) {
      request.onVisible();
    }
  });

  pi.events.emit(sidebarServiceEvents.ready, undefined);

  pi.on("session_start", (_event, ctx) => {
    if (!enabled || ctx.mode !== "tui") return;
    const result = mountFromUi(ctx.ui);
    if (result === "regular" && registrations.size > 0) {
      ctx.ui.notify(
        'Sidebar widgets require fullscreen mode (set "tuiMode": "fullscreen").',
        "warning"
      );
    }
  });

  pi.on("session_shutdown", () => {
    restoreRoot();
    layoutPatch.dispose();
    registrations.clear();
    currentTheme = undefined;
  });

  pi.registerCommand("sidebar", {
    description: "Toggle the sidebar, or use /sidebar on or /sidebar off",
    handler: async (args, ctx) => {
      if (ctx.mode !== "tui") {
        ctx.ui.notify("The sidebar is only available in TUI mode.", "warning");
        return;
      }

      const action = args.trim();
      if (action !== "" && action !== "on" && action !== "off") {
        ctx.ui.notify("Usage: /sidebar [on|off]", "warning");
        return;
      }

      if (action === "off" || (action === "" && mounted)) {
        enabled = false;
        restoreRoot();
        ctx.ui.notify("Sidebar off.", "info");
        return;
      }

      enabled = true;
      const result = mountFromUi(ctx.ui);
      const messages: Record<MountResult, string> = {
        mounted: `Sidebar on. It appears at ${MIN_TERMINAL_WIDTH}+ columns when widgets are registered.`,
        regular:
          'Sidebar requires fullscreen mode (set "tuiMode": "fullscreen").',
        "missing-root": "Pi's fullscreen layout root is not available.",
      };
      ctx.ui.notify(
        messages[result],
        result === "mounted" ? "info" : "warning"
      );
    },
  });
}
