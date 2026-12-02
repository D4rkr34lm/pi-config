import {
  createEventBus,
  type ExtensionAPI,
  type ExtensionCommandContext,
  type ExtensionUIContext,
  type KeybindingsManager,
  type SlashCommandInfo,
  type Theme,
  type ToolInfo,
} from "@earendil-works/pi-coding-agent";
import {
  getKeybindings,
  stripTerminalSequences,
  type Component,
  type TUI,
} from "@earendil-works/pi-tui";
import { describe, expect, it, vi } from "vitest";
import { Type } from "typebox";
import {
  sidebarServiceEvents,
  type SidebarWidgetRegistration,
} from "../sidebar/service";
import capabilitiesExtension from "./index";

const theme = {
  fg: (_color: string, text: string) => text,
  bold: (text: string) => text,
} as Theme;
const tui = { requestRender: vi.fn() } as unknown as TUI;

const tools: ToolInfo[] = [
  {
    name: "read",
    description: "Read files from this workspace.",
    parameters: Type.Object({}),
    exposure: "direct",
    sourceInfo: {
      path: "builtin:read",
      source: "builtin",
      scope: "temporary",
      origin: "top-level",
    },
  },
  {
    name: "docs",
    description: "Search indexed project documentation.",
    parameters: Type.Object({}),
    exposure: "deferred",
    sourceInfo: {
      path: "extensions/docs/index.ts",
      source: "local",
      scope: "project",
      origin: "top-level",
    },
  },
];

const commands: SlashCommandInfo[] = [
  {
    name: "review",
    description: "Review the current branch.",
    source: "prompt",
    sourceInfo: {
      path: "prompts/review.md",
      source: "local",
      scope: "user",
      origin: "top-level",
    },
  },
  {
    name: "skill:release",
    description: "Prepare a release checklist.",
    source: "skill",
    sourceInfo: {
      path: "skills/release/SKILL.md",
      source: "npm:package",
      scope: "project",
      origin: "package",
    },
  },
  {
    name: "sidebar",
    description: "Toggle the sidebar.",
    source: "extension",
    sourceInfo: {
      path: "extensions/sidebar/index.ts",
      source: "local",
      scope: "user",
      origin: "top-level",
    },
  },
];

function loadExtension() {
  const events = createEventBus();
  let registration: SidebarWidgetRegistration | undefined;
  events.on(sidebarServiceEvents.register, (data) => {
    registration = data as SidebarWidgetRegistration;
  });
  const getActiveTools = vi.fn(() => ["read"]);
  const getCommands = vi.fn(() => commands);
  const registerCommand = vi.fn<ExtensionAPI["registerCommand"]>();
  capabilitiesExtension({
    events,
    getAllTools: () => tools,
    getActiveTools,
    getCommands,
    registerCommand,
    on: () => () => undefined,
  } as unknown as ExtensionAPI);

  const handler = registerCommand.mock.calls.find(
    ([name]) => name === "capabilities"
  )?.[1].handler;
  if (!handler || !registration)
    throw new Error("Capabilities extension did not register its UI");

  const open = async (
    query: string,
    interact: (picker: Component) => void,
    draft = ""
  ) => {
    const setEditorText = vi.fn<ExtensionUIContext["setEditorText"]>();
    const confirm = vi.fn<ExtensionUIContext["confirm"]>(async () => false);
    const custom: ExtensionUIContext["custom"] = (factory) =>
      new Promise((resolve, reject) => {
        Promise.resolve(
          factory(tui, theme, getKeybindings() as KeybindingsManager, resolve)
        )
          .then(interact)
          .catch(reject);
      });
    const ctx = {
      mode: "tui",
      hasUI: true,
      ui: { custom, setEditorText, confirm, getEditorText: () => draft },
    } as unknown as ExtensionCommandContext;
    await handler(query, ctx);
    return { setEditorText, confirm };
  };

  return {
    widget: registration.widget.create(tui, theme),
    open,
    getActiveTools,
    getCommands,
  };
}

function screen(picker: Component): string {
  return stripTerminalSequences(picker.render(72).join("\n"));
}

const enter = "\r";
const escape = "\x1b";

describe("Tools & Shortcuts", () => {
  it("shows current tool counts and prompt and skill availability without a reload", () => {
    const { widget, getActiveTools, getCommands } = loadExtension();
    expect(widget.render(34)).toEqual([
      "Tools   1 active · 2 registered",
      "Prompts /review",
      "Skills  1 available",
      "/capabilities to browse",
    ]);

    getActiveTools.mockReturnValue([]);
    getCommands.mockReturnValue([]);
    expect(widget.render(34)).toEqual([
      "Tools   0 active · 2 registered",
      "Prompts 0 available",
      "Skills  0 available",
      "/capabilities to browse",
    ]);
  });

  it("searches descriptions and shows the selected tool's status and provenance without inserting it", async () => {
    const { open } = loadExtension();
    const { setEditorText } = await open("", (picker) => {
      expect(screen(picker)).toContain("read · Tool · active · direct");
      picker.handleInput?.("\x1b[B");
      expect(screen(picker)).toContain("docs · Tool · inactive · deferred");
      Array.from("indexed project").forEach((character) =>
        picker.handleInput?.(character)
      );
      const output = screen(picker);
      expect(output).toContain("docs · Tool · inactive · deferred");
      expect(output).toContain("Search indexed project documentation.");
      expect(output).toContain(
        "Source: local · project · extensions/docs/index.ts"
      );
      expect(output).not.toContain("builtin:read");
      picker.handleInput?.(enter);
      picker.handleInput?.(escape);
    });
    expect(setEditorText).not.toHaveBeenCalled();
  });

  it.each([
    ["review", "/review", "prompts/review.md"],
    ["npm:package", "/skill:release", "skills/release/SKILL.md"],
    ["toggle sidebar", "/sidebar", "extensions/sidebar/index.ts"],
  ])(
    "stages the shortcut matching %s in the editor",
    async (query, command, source) => {
      const { open } = loadExtension();
      const { setEditorText } = await open(query, (picker) => {
        expect(screen(picker)).toContain(source);
        picker.handleInput?.(enter);
      });
      expect(setEditorText).toHaveBeenCalledExactlyOnceWith(`${command} `);
    }
  );

  it("keeps an existing draft if the user declines to replace it", async () => {
    const { open } = loadExtension();
    const { confirm, setEditorText } = await open(
      "review",
      (picker) => picker.handleInput?.(enter),
      "Existing draft"
    );
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining("draft"),
      expect.stringContaining("/review")
    );
    expect(setEditorText).not.toHaveBeenCalled();
  });
});
