import type { AgentToolResult, Theme } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import type { AskParameters, AskToolDetails } from "./schema";

type AskRenderContext = {
  isPartial: boolean;
  expanded: boolean;
};

export function renderAskCall(
  args: AskParameters,
  theme: Theme,
  context: AskRenderContext
) {
  const count = args.questions?.length ?? 0;
  const summary = context.isPartial
    ? "Preparing clarification"
    : `Asking user · ${count} question${count === 1 ? "" : "s"}`;

  return new Text(`${theme.fg("accent", "?")} ${theme.bold(summary)}`, 0, 0);
}

export function renderAskResult(
  result: AgentToolResult<AskToolDetails>,
  theme: Theme,
  context: AskRenderContext
) {
  const { details } = result;

  if (details.status === "unavailable" || details.status === "invalid") {
    const text = result.content.find((content) => content.type === "text");
    return new Text(
      `${theme.fg("error", "✗")} ${
        text?.type === "text" ? text.text : "Could not ask the user"
      }`,
      0,
      0
    );
  }

  const answerLines = details.answers.flatMap((answer) => {
    const answerLine = `  ${theme.fg("accent", answer.id)}: ${
      answer.custom ? theme.fg("muted", "(wrote) ") : ""
    }${answer.answer || theme.fg("dim", "(empty response)")}`;
    const question = details.questions.find(
      (candidate) => candidate.id === answer.id
    )?.question;

    return context.expanded && question
      ? [`  ${theme.fg("dim", question)}`, answerLine]
      : [answerLine];
  });

  const heading =
    details.status === "cancelled"
      ? `${theme.fg("warning", "!")} ${theme.bold("Clarification cancelled")}`
      : `${theme.fg("success", "✓")} ${theme.bold(
          `User answered ${details.answers.length} question${
            details.answers.length === 1 ? "" : "s"
          }`
        )}`;

  return new Text([heading, ...answerLines].join("\n"), 0, 0);
}
