import type {
  ExtensionAPI,
  SlashCommandInfo,
  Theme,
} from "@earendil-works/pi-coding-agent";
import {
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  type Component,
} from "@earendil-works/pi-tui";
import { useSidebarService } from "../sidebar/service";
import { createCapabilityPicker, type Capability } from "./picker";

const commandCategories = {
  extension: "Extension command",
  prompt: "Prompt template",
  skill: "Skill",
} satisfies Record<SlashCommandInfo["source"], string>;

function readCapabilities(pi: ExtensionAPI): Capability[] {
  const active = new Set(pi.getActiveTools());
  return [
    ...pi.getAllTools().map((tool) => ({
      name: tool.name,
      category: `Tool · ${active.has(tool.name) ? "active" : "inactive"} · ${tool.exposure}`,
      description: tool.description,
      sourceInfo: tool.sourceInfo,
    })),
    ...pi.getCommands().map((command) => {
      const invocation = `/${command.name}`;
      return {
        name: invocation,
        category: commandCategories[command.source],
        description: command.description,
        sourceInfo: command.sourceInfo,
        insert: invocation,
      };
    }),
  ];
}

function createSummary(pi: ExtensionAPI, theme: Theme): Component {
  return {
    invalidate() {},
    render(width) {
      // Registrations and active tools can change without reloading extensions.
      const labelWidth = 8;
      const commands = pi.getCommands();
      const prompts = commands.filter(({ source }) => source === "prompt");
      const skills = commands.filter(({ source }) => source === "skill");
      const promptPreview =
        prompts.length <= 2
          ? prompts
              .map(({ name }) => `/${stripTerminalSequences(name)}`)
              .join(" · ")
          : "";
      const rows = [
        [
          "Tools",
          `${pi.getActiveTools().length} active · ${pi.getAllTools().length} registered`,
        ],
        [
          "Prompts",
          promptPreview && visibleWidth(promptPreview) <= width - labelWidth
            ? promptPreview
            : `${prompts.length} available`,
        ],
        ["Skills", `${skills.length} available`],
      ] as const;

      return [
        ...rows.map(
          ([label, value]) =>
            `${theme.fg("muted", label.padEnd(labelWidth))}${theme.fg("text", value)}`
        ),
        theme.fg("dim", "/capabilities to browse"),
      ].map((line) => truncateToWidth(line, width, "…"));
    },
  };
}

export default function capabilitiesExtension(pi: ExtensionAPI) {
  const widget = useSidebarService(pi).registerWidget({
    id: "capabilities:summary",
    title: "Tools & Shortcuts",
    order: 20,
    create: (_tui, theme) => createSummary(pi, theme),
  });
  pi.on("session_shutdown", () => widget.dispose());

  pi.registerCommand("capabilities", {
    description:
      "Browse tools, skills, prompt templates, and extension commands",
    handler: async (args, ctx) => {
      if (ctx.mode !== "tui") {
        ctx.ui.notify("/capabilities requires interactive mode.", "warning");
        return;
      }

      const entries = readCapabilities(pi);
      const command = await ctx.ui.custom<string | undefined>(
        (tui, theme, keybindings, done) =>
          createCapabilityPicker(
            entries,
            args.trim(),
            tui,
            theme,
            keybindings,
            done
          )
      );
      if (!command) return;
      if (
        ctx.ui.getEditorText().trim() &&
        !(await ctx.ui.confirm(
          "Replace the editor draft?",
          `Insert ${command} instead of the current draft.`
        ))
      )
        return;
      ctx.ui.setEditorText(`${command} `);
    },
  });
}
