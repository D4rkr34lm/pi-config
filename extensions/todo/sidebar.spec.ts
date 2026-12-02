import type {
  ExtensionAPI,
  ExtensionContext,
  SessionEntry,
  Theme,
} from "@earendil-works/pi-coding-agent";
import { createEventBus } from "@earendil-works/pi-coding-agent";
import {
  stripTerminalSequences,
  visibleWidth,
  type TUI,
} from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import {
  sidebarServiceEvents,
  type SidebarWidgetRegistration,
} from "../sidebar/service";
import todoExtension from "./index";
import { createLatestTodoListWidget } from "./sidebar";
import { type Todo, useTodoService } from "./service";

const todos: Todo[] = [
  {
    id: "old-1",
    listId: "old-list",
    title: "Old task",
    description: "This belongs to the previous list",
    status: "pending",
  },
  {
    id: "new-1",
    listId: "new-list",
    title: "Finished task",
    description: "This one is complete",
    status: "pending",
  },
  {
    id: "new-2",
    listId: "new-list",
    title: "Discarded task",
    description: "This one is no longer needed",
    status: "pending",
  },
  {
    id: "old-1",
    listId: "old-list",
    title: "Old task updated later",
    description: "Updating an old list must not make it latest",
    status: "completed",
  },
  {
    id: "new-1",
    listId: "new-list",
    title: "Finished task",
    description: "This one is complete",
    status: "completed",
  },
  {
    id: "new-2",
    listId: "new-list",
    title: "Discarded task",
    description: "This one is no longer needed",
    status: "aborted",
    abortJustification: "Superseded",
  },
  {
    id: "new-3",
    listId: "new-list",
    title: "Open task",
    description: "This one is still active",
    status: "pending",
  },
];

function entries(): SessionEntry[] {
  return todos.map(
    (todo, index) =>
      ({
        type: "custom",
        id: `entry-${index}`,
        parentId: index === 0 ? null : `entry-${index - 1}`,
        timestamp: new Date(index * 1000).toISOString(),
        customType: "todo",
        data: todo,
      }) as SessionEntry
  );
}

function theme(): Theme {
  return {
    fg: (_color: string, text: string) => text,
    bold: (text: string) => text,
  } as Theme;
}

describe("todo sidebar widget", () => {
  it("selects every current todo from the newest list id", () => {
    const service = useTodoService({
      appendEntry: () => undefined,
      getEntries: entries,
    });

    expect(service.listLatestTodos()).toEqual([
      expect.objectContaining({ id: "new-1", status: "completed" }),
      expect.objectContaining({ id: "new-2", status: "aborted" }),
      expect.objectContaining({ id: "new-3", status: "pending" }),
    ]);
  });

  it("renders a progress summary and one line per todo without list metadata", () => {
    const latestTodos = useTodoService({
      appendEntry: () => undefined,
      getEntries: entries,
    }).listLatestTodos();
    expect(createLatestTodoListWidget(latestTodos, theme()).render(34)).toEqual(
      [
        "1 open · 1 done · 1 skipped",
        "✓ Finished task",
        "✗ Discarded task",
        "☐ Open task",
      ]
    );
  });

  it("flattens multiline titles and clips wide characters to the widget width", () => {
    const todo = { ...todos[0]!, title: "Review\n  界界界界界" };
    const output = createLatestTodoListWidget([todo], theme()).render(14);

    expect(output).toHaveLength(2);
    expect(output.map(stripTerminalSequences)[1]).toBe("☐ Review 界界…");
    expect(output.every((line) => visibleWidth(line) <= 14)).toBe(true);
  });

  it("registers the latest-list widget with the sidebar service", async () => {
    const eventBus = createEventBus();
    const handlers = new Map<
      string,
      Array<(event: unknown, ctx: ExtensionContext) => void>
    >();
    let registration: SidebarWidgetRegistration | undefined;

    eventBus.on(sidebarServiceEvents.register, (data) => {
      registration = data as SidebarWidgetRegistration;
    });

    const pi = {
      events: eventBus,
      appendEntry: () => undefined,
      registerTool: () => undefined,
      on(
        event: string,
        handler: (event: unknown, ctx: ExtensionContext) => void
      ) {
        handlers.set(event, [...(handlers.get(event) ?? []), handler]);
        return () => undefined;
      },
    } as unknown as ExtensionAPI;

    todoExtension(pi);
    const ctx = {
      sessionManager: { getBranch: entries },
    } as unknown as ExtensionContext;
    handlers
      .get("session_start")
      ?.forEach((handler) => handler({ reason: "startup" }, ctx));

    expect(registration?.widget.title).toBe("Todos");
    const output = registration?.widget
      .create({} as TUI, theme())
      .render(36)
      .join("\n");
    expect(output).toContain("Finished");
    expect(output).toContain("Discarded");
    expect(output).toContain("Open");
  });
});
