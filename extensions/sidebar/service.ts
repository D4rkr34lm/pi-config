import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import type { Component, TUI } from "@earendil-works/pi-tui";

const REGISTER_WIDGET_EVENT = "sidebar-service:register-widget";
const UNREGISTER_WIDGET_EVENT = "sidebar-service:unregister-widget";
const REFRESH_WIDGET_EVENT = "sidebar-service:refresh-widget";
const SERVICE_READY_EVENT = "sidebar-service:ready";

export interface SidebarWidget {
  /** Stable, extension-namespaced identifier such as "git:status". */
  id: string;
  /** Optional heading rendered above the widget. */
  title?: string;
  /** Lower values render first. Defaults to 0. */
  order?: number;
  /** Creates the widget component for the active Pi TUI and theme. */
  create(tui: TUI, theme: Theme): Component & { dispose?(): void };
}

export interface SidebarWidgetHandle {
  /** Recreate the component after data captured by the factory changes. */
  refresh(): void;
  /** Whether the sidebar is showing this widget at the full terminal width. */
  isVisibleAt(terminalWidth: number): boolean;
  /** Remove the widget from the sidebar. Safe to call more than once. */
  dispose(): void;
}

export interface SidebarService {
  registerWidget(widget: SidebarWidget): SidebarWidgetHandle;
}

export interface SidebarWidgetRegistration {
  readonly token: object;
  readonly widget: SidebarWidget;
}

export interface SidebarWidgetReference {
  readonly token: object;
  readonly id: string;
}

export interface SidebarWidgetVisibilityRequest extends SidebarWidgetReference {
  readonly terminalWidth: number;
  readonly onVisible: () => void;
}

export const sidebarServiceEvents = {
  register: REGISTER_WIDGET_EVENT,
  unregister: UNREGISTER_WIDGET_EVENT,
  refresh: REFRESH_WIDGET_EVENT,
  ready: SERVICE_READY_EVENT,
  visibility: "sidebar-service:widget-visibility",
} as const;

/**
 * Creates a client for the sidebar extension's process-local service.
 *
 * The ready subscription makes registration independent of extension load order:
 * if this client loads first, it republishes its widget when the provider appears.
 */
export function useSidebarService(
  pi: Pick<ExtensionAPI, "events">
): SidebarService {
  return {
    registerWidget(widget) {
      const token = {};
      const registration: SidebarWidgetRegistration = {
        token,
        widget: { ...widget },
      };
      let disposed = false;

      const publish = () => {
        if (!disposed) {
          pi.events.emit(REGISTER_WIDGET_EVENT, registration);
        }
      };
      const unsubscribeReady = pi.events.on(SERVICE_READY_EVENT, publish);

      publish();

      return {
        refresh() {
          if (!disposed) {
            pi.events.emit(REFRESH_WIDGET_EVENT, {
              token,
              id: registration.widget.id,
            } satisfies SidebarWidgetReference);
          }
        },
        isVisibleAt(terminalWidth) {
          if (disposed) return false;
          let visible = false;
          pi.events.emit(sidebarServiceEvents.visibility, {
            token,
            id: registration.widget.id,
            terminalWidth,
            onVisible: () => {
              visible = true;
            },
          } satisfies SidebarWidgetVisibilityRequest);
          return visible;
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          unsubscribeReady();
          pi.events.emit(UNREGISTER_WIDGET_EVENT, {
            token,
            id: registration.widget.id,
          } satisfies SidebarWidgetReference);
        },
      };
    },
  };
}
