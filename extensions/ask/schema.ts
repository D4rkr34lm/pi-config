import { Type, type Static } from "typebox";

const askOptionSchema = Type.Object({
  label: Type.String({
    minLength: 1,
    description: "Short display label for this choice",
  }),
  description: Type.Optional(
    Type.String({
      minLength: 1,
      description: "Tradeoff or consequence that helps the user choose",
    })
  ),
});

const askQuestionSchema = Type.Object({
  id: Type.String({
    minLength: 1,
    description: "Short unique identifier used to associate the answer",
  }),
  question: Type.String({
    minLength: 1,
    description: "Focused question whose answer materially affects the task",
  }),
  options: Type.Optional(
    Type.Array(askOptionSchema, {
      minItems: 1,
      maxItems: 6,
      description:
        "Concrete choices. Omit to request a free-form written answer.",
    })
  ),
  allowCustom: Type.Optional(
    Type.Boolean({
      description:
        "Whether an options question allows a written answer (default: true)",
    })
  ),
});

export const askParametersSchema = Type.Object({
  questions: Type.Array(askQuestionSchema, {
    minItems: 1,
    maxItems: 4,
    description:
      "One to four necessary clarification questions, ordered by importance",
  }),
});

export type AskParameters = Static<typeof askParametersSchema>;
export type AskQuestion = AskParameters["questions"][number];

export type AskAnswer = {
  id: string;
  answer: string;
  selectedOption?: string;
  custom: boolean;
};

export type AskToolDetails = {
  status: "answered" | "cancelled" | "unavailable" | "invalid";
  questions: AskQuestion[];
  answers: AskAnswer[];
};
