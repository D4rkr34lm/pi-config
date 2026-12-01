import type {
  AgentToolResult,
  ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";
import type {
  AskAnswer,
  AskParameters,
  AskQuestion,
  AskToolDetails,
} from "./schema";

type QuestionOutcome =
  | { status: "answered"; answer: AskAnswer }
  | { status: "cancelled" };

type CollectionOutcome = {
  status: "answered" | "cancelled";
  answers: AskAnswer[];
};

function questionTitle(question: AskQuestion, index: number, total: number) {
  const progress = total > 1 ? `Question ${index + 1} of ${total}\n` : "";
  return `${progress}${question.question}`;
}

async function askQuestion(
  question: AskQuestion,
  index: number,
  total: number,
  ui: Pick<ExtensionUIContext, "select" | "editor">,
  signal: AbortSignal | undefined
): Promise<QuestionOutcome> {
  if (signal?.aborted) {
    return { status: "cancelled" };
  }

  const title = questionTitle(question, index, total);

  if (!question.options) {
    const answer = await ui.editor(title, "");
    return answer === undefined || signal?.aborted
      ? { status: "cancelled" }
      : {
          status: "answered",
          answer: {
            id: question.id,
            answer: answer.trim(),
            custom: true,
          },
        };
  }

  const displayedOptions = question.options.map((option, optionIndex) => ({
    display: `${optionIndex + 1}. ${option.label}${
      option.description ? ` — ${option.description}` : ""
    }`,
    option,
  }));
  const customDisplay = `${displayedOptions.length + 1}. Other — Write a custom answer`;
  const choices =
    question.allowCustom === false
      ? displayedOptions.map(({ display }) => display)
      : [...displayedOptions.map(({ display }) => display), customDisplay];
  const selected = await ui.select(title, choices);

  if (selected === undefined || signal?.aborted) {
    return { status: "cancelled" };
  }

  if (selected === customDisplay && question.allowCustom !== false) {
    const answer = await ui.editor(`Custom answer\n${question.question}`, "");
    return answer === undefined || signal?.aborted
      ? { status: "cancelled" }
      : {
          status: "answered",
          answer: {
            id: question.id,
            answer: answer.trim(),
            custom: true,
          },
        };
  }

  const selectedOption = displayedOptions.find(
    ({ display }) => display === selected
  )?.option;

  return selectedOption
    ? {
        status: "answered",
        answer: {
          id: question.id,
          answer: selectedOption.label,
          selectedOption: selectedOption.label,
          custom: false,
        },
      }
    : { status: "cancelled" };
}

async function collectAnswers(
  questions: AskQuestion[],
  ui: Pick<ExtensionUIContext, "select" | "editor">,
  signal: AbortSignal | undefined,
  index = 0,
  answers: AskAnswer[] = []
): Promise<CollectionOutcome> {
  const question = questions[index];
  if (!question) {
    return { status: "answered", answers };
  }

  const outcome = await askQuestion(
    question,
    index,
    questions.length,
    ui,
    signal
  );

  return outcome.status === "cancelled"
    ? { status: "cancelled", answers }
    : collectAnswers(questions, ui, signal, index + 1, [
        ...answers,
        outcome.answer,
      ]);
}

function formatAnswers(answers: AskAnswer[]) {
  return answers
    .map(
      (answer) =>
        `- ${answer.id}: ${answer.custom ? "User wrote: " : "User selected: "}${
          answer.answer || "(empty response)"
        }`
    )
    .join("\n");
}

export async function executeAsk(
  params: AskParameters,
  hasUI: boolean,
  ui: Pick<ExtensionUIContext, "select" | "editor">,
  signal: AbortSignal | undefined
): Promise<AgentToolResult<AskToolDetails>> {
  if (!hasUI) {
    return {
      content: [
        {
          type: "text",
          text: "Cannot ask the user because interactive UI is unavailable in this mode.",
        },
      ],
      details: {
        status: "unavailable",
        questions: params.questions,
        answers: [],
      },
      isError: true,
    };
  }

  const duplicateId = params.questions.find(
    (question, index, questions) =>
      questions.findIndex((candidate) => candidate.id === question.id) !== index
  )?.id;

  if (duplicateId) {
    return {
      content: [
        {
          type: "text",
          text: `Cannot ask questions because the id ${JSON.stringify(
            duplicateId
          )} is duplicated. Use a unique id for each question.`,
        },
      ],
      details: {
        status: "invalid",
        questions: params.questions,
        answers: [],
      },
      isError: true,
    };
  }

  const result = await collectAnswers(params.questions, ui, signal);
  const answerText = formatAnswers(result.answers);

  return result.status === "cancelled"
    ? {
        content: [
          {
            type: "text",
            text: [
              "The user cancelled the clarification dialog.",
              answerText
                ? `Answers provided before cancellation:\n${answerText}`
                : "",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        ],
        details: {
          status: "cancelled",
          questions: params.questions,
          answers: result.answers,
        },
      }
    : {
        content: [
          {
            type: "text",
            text: `User answers:\n${answerText}`,
          },
        ],
        details: {
          status: "answered",
          questions: params.questions,
          answers: result.answers,
        },
      };
}
