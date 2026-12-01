import type {
  ExtensionAPI,
  ExtensionToolContext,
  ExtensionUIContext,
  ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import askExtension from "./index";
import {
  askParametersSchema,
  type AskToolDetails,
  type AskParameters,
} from "./schema";

function registeredAskTool() {
  let registered:
    | ToolDefinition<typeof askParametersSchema, AskToolDetails>
    | undefined;

  askExtension({
    registerTool: (
      tool: ToolDefinition<typeof askParametersSchema, AskToolDetails>
    ) => {
      registered = tool;
    },
  } as unknown as ExtensionAPI);

  if (!registered) {
    throw new Error("Ask extension did not register its tool");
  }

  return registered;
}

function toolContext(
  options: {
    hasUI?: boolean;
    mode?: "tui" | "rpc" | "json" | "print";
    select?: ExtensionUIContext["select"];
    editor?: ExtensionUIContext["editor"];
  } = {}
) {
  const select = vi.fn<ExtensionUIContext["select"]>(
    options.select ?? (async () => undefined)
  );
  const editor = vi.fn<ExtensionUIContext["editor"]>(
    options.editor ?? (async () => undefined)
  );

  return {
    context: {
      hasUI: options.hasUI ?? true,
      mode: options.mode ?? "tui",
      ui: { select, editor },
    } as unknown as ExtensionToolContext,
    select,
    editor,
  };
}

async function executeAsk(
  params: AskParameters,
  context: ExtensionToolContext
) {
  return registeredAskTool().execute(
    "ask-call",
    params,
    undefined,
    undefined,
    context
  );
}

describe("ask extension", () => {
  it("registers an interactive model-only tool that runs sequentially", () => {
    const tool = registeredAskTool();

    expect(tool).toMatchObject({
      name: "ask",
      exposure: "model-only",
      executionMode: "sequential",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    });
  });

  it("returns an option selection and allows Pi's normal follow-up", async () => {
    const { context, select, editor } = toolContext({
      mode: "rpc",
      select: async (_title, options) => options[1],
    });

    const result = await executeAsk(
      {
        questions: [
          {
            id: "scope",
            question: "Which scope should be used?",
            options: [
              { label: "Minimal", description: "Only required changes" },
              { label: "Complete", description: "Include related cleanup" },
            ],
            allowCustom: false,
          },
        ],
      },
      context
    );

    expect(select).toHaveBeenCalledWith("Which scope should be used?", [
      "1. Minimal — Only required changes",
      "2. Complete — Include related cleanup",
    ]);
    expect(editor).not.toHaveBeenCalled();
    expect(result.details).toEqual({
      status: "answered",
      questions: expect.any(Array),
      answers: [
        {
          id: "scope",
          answer: "Complete",
          selectedOption: "Complete",
          custom: false,
        },
      ],
    });
    expect(result.content).toEqual([
      { type: "text", text: "User answers:\n- scope: User selected: Complete" },
    ]);
    expect(result).not.toHaveProperty("terminate");
  });

  it("collects a custom answer from an options question", async () => {
    const { context, editor } = toolContext({
      select: async (_title, options) => options.at(-1),
      editor: async () => "  Keep the existing terminology  ",
    });

    const result = await executeAsk(
      {
        questions: [
          {
            id: "naming",
            question: "Which naming convention should be used?",
            options: [{ label: "Rename everything" }],
          },
        ],
      },
      context
    );

    expect(editor).toHaveBeenCalledWith(
      "Custom answer\nWhich naming convention should be used?",
      ""
    );
    expect(result.details.answers).toEqual([
      {
        id: "naming",
        answer: "Keep the existing terminology",
        custom: true,
      },
    ]);
  });

  it("collects batched free-form and option answers", async () => {
    const { context, select, editor } = toolContext({
      mode: "rpc",
      editor: async () => "No external dependencies",
      select: async (_title, options) => options[0],
    });

    const result = await executeAsk(
      {
        questions: [
          {
            id: "constraints",
            question: "Are there additional constraints?",
          },
          {
            id: "compatibility",
            question: "Which compatibility target is required?",
            options: [
              { label: "Current release" },
              { label: "Legacy releases" },
            ],
          },
        ],
      },
      context
    );

    expect(editor).toHaveBeenCalledWith(
      "Question 1 of 2\nAre there additional constraints?",
      ""
    );
    expect(select).toHaveBeenCalledWith(
      "Question 2 of 2\nWhich compatibility target is required?",
      [
        "1. Current release",
        "2. Legacy releases",
        "3. Other — Write a custom answer",
      ]
    );
    expect(result.details.answers).toEqual([
      {
        id: "constraints",
        answer: "No external dependencies",
        custom: true,
      },
      {
        id: "compatibility",
        answer: "Current release",
        selectedOption: "Current release",
        custom: false,
      },
    ]);
  });

  it("stops after cancellation and retains earlier answers", async () => {
    const select = vi
      .fn<ExtensionUIContext["select"]>()
      .mockResolvedValueOnce("1. Existing module")
      .mockResolvedValueOnce(undefined);
    const { context } = toolContext({ select });

    const result = await executeAsk(
      {
        questions: [
          {
            id: "location",
            question: "Where should this live?",
            options: [{ label: "Existing module" }, { label: "New module" }],
            allowCustom: false,
          },
          {
            id: "priority",
            question: "Which priority should be used?",
            options: [{ label: "Normal" }, { label: "Urgent" }],
            allowCustom: false,
          },
          {
            id: "follow-up",
            question: "Should another change be included?",
            options: [{ label: "Yes" }, { label: "No" }],
            allowCustom: false,
          },
        ],
      },
      context
    );

    expect(select).toHaveBeenCalledTimes(2);
    expect(result.details).toMatchObject({
      status: "cancelled",
      answers: [
        {
          id: "location",
          answer: "Existing module",
          selectedOption: "Existing module",
          custom: false,
        },
      ],
    });
    expect(result.content[0]).toMatchObject({
      type: "text",
      text: expect.stringContaining("Answers provided before cancellation"),
    });
  });

  it("returns promptly with an error when interactive UI is unavailable", async () => {
    const { context, select, editor } = toolContext({
      hasUI: false,
      mode: "print",
    });

    const result = await executeAsk(
      {
        questions: [{ id: "scope", question: "What should be done?" }],
      },
      context
    );

    expect(select).not.toHaveBeenCalled();
    expect(editor).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      isError: true,
      details: { status: "unavailable", answers: [] },
    });
  });

  it("rejects duplicate question identifiers before opening a dialog", async () => {
    const { context, select, editor } = toolContext();

    const result = await executeAsk(
      {
        questions: [
          { id: "scope", question: "First question?" },
          { id: "scope", question: "Second question?" },
        ],
      },
      context
    );

    expect(select).not.toHaveBeenCalled();
    expect(editor).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      isError: true,
      details: { status: "invalid", answers: [] },
    });
  });
});
