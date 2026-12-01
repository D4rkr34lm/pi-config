import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { executeAsk } from "./execute";
import { renderAskCall, renderAskResult } from "./rendering";
import { askParametersSchema, type AskToolDetails } from "./schema";

export default function askExtension(pi: ExtensionAPI) {
  pi.registerTool<typeof askParametersSchema, AskToolDetails>({
    name: "ask",
    label: "Ask User",
    description:
      "Ask the user one to four focused clarification questions and wait for their answers before continuing the task. Use only after exploration and reasoning cannot resolve ambiguity that would materially change the outcome. Prefer concrete choices with useful tradeoffs; omit options only when a free-form answer is necessary.",
    promptSnippet:
      "Ask the user for necessary clarification without ending the turn",
    parameters: askParametersSchema,
    exposure: "model-only",
    executionMode: "sequential",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    execute: async (_toolCallId, params, signal, _onUpdate, ctx) =>
      executeAsk(params, ctx.hasUI, ctx.ui, signal),
    renderCall: renderAskCall,
    renderResult: (result, _options, theme, context) =>
      renderAskResult(result, theme, context),
  });
}
