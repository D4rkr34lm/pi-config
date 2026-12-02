import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  stripTerminalSequences,
  truncateToWidth,
  type Component,
} from "@earendil-works/pi-tui";
import { countBadge, statusIcon } from "./rendering/common";
import type { Todo } from "./service";

export function createLatestTodoListWidget(
  todos: readonly Todo[],
  theme: Theme
): Component {
  const open = todos.filter(({ status }) => status === "pending").length;
  const done = todos.filter(({ status }) => status === "completed").length;
  const skipped = todos.length - open - done;
  const rows = todos.map(({ status, title }) => ({
    status,
    title: stripTerminalSequences(title).replace(/\s+/g, " ").trim(),
  }));

  return {
    render(width) {
      const summary = rows.length
        ? [
            countBadge(theme, open, "open", "accent"),
            countBadge(theme, done, "done", "success"),
            ...(skipped
              ? [countBadge(theme, skipped, "skipped", "muted")]
              : []),
          ].join(theme.fg("dim", " · "))
        : theme.fg("dim", "No todos yet");

      return [
        summary,
        ...rows.map(({ status, title }) => {
          const label =
            status === "pending" ? theme.bold(title) : theme.fg("muted", title);
          return `${statusIcon(theme, status)} ${label}`;
        }),
      ].map((line) => truncateToWidth(line, width, "…"));
    },
    invalidate() {},
  };
}
