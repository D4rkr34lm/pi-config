# Sidebar extension

This extension monkey-patches Pi's fullscreen root layout and exposes a process-local service that other extensions can use to register widgets.

## Requirement

Pi must use fullscreen TUI mode:

```json
{
  "tuiMode": "fullscreen"
}
```

The sidebar is on by default and appears when at least one widget is registered and the terminal is at least 109 columns wide.

- `/sidebar` toggles the sidebar for the current Pi session.
- `/sidebar on` and `/sidebar off` set it explicitly.

Hiding the sidebar gives the full terminal width back to the conversation. Widgets stay registered and show their latest data when the sidebar is turned back on.

## Register a widget from another extension

Import the service client and register during extension setup. Registration is independent of extension load order.

```typescript
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { useSidebarService } from "../sidebar/service";

export default function (pi: ExtensionAPI) {
  const sidebar = useSidebarService(pi);
  let status = "idle";

  const widget = sidebar.registerWidget({
    id: "example:status",
    title: "Example",
    order: 20,
    create: (_tui, theme) =>
      new Text(theme.fg("muted", `Status: ${status}`), 0, 0),
  });

  pi.on("agent_start", () => {
    status = "working";
    widget.refresh();
  });

  pi.on("agent_settled", () => {
    status = "idle";
    widget.refresh();
  });

  pi.on("session_shutdown", () => widget.dispose());
}
```

`registerWidget()` returns:

- `refresh()` — disposes and recreates the widget component.
- `isVisibleAt(terminalWidth)` — checks whether the sidebar is showing the widget. Use the full terminal width (for example, `tui.terminal.columns`) to decide whether to render a fallback elsewhere.
- `dispose()` — unregisters the widget; safe to call repeatedly.

Widget IDs should be namespaced to their owning extension. Registering the same ID again replaces the previous registration, and only the active registration's handle can refresh or remove it.

## Limitations

- This relies on Pi's private `layoutRoot` field and patches `TuiAltScreen.prototype.setLayoutRoot`.
- It is intentionally fullscreen-only; regular mode is backed by terminal scrollback and cannot provide a fixed sidebar.
- Pi updates may require compatibility changes to this extension.
