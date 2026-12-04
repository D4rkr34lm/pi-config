import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const requiresDeveloperSystemPrompt = (
  model: ExtensionContext["model"],
): boolean =>
  model?.provider === "openai-codex" &&
  model.api === "openai-codex-responses" &&
  /^gpt-6(?:$|[.-])/u.test(model.id);

const sectionTitle = (name: string): string =>
  ({
    tools: "Tools",
    rules: "Rules",
    docs: "Pi Documentation",
    addendum: "Additional Instructions",
    project_context: "Project Instructions",
    skills: "Available Skills",
    cwd: "Working Directory",
  })[name] ??
  name
    .split(/[-_]/u)
    .map((word) => `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`)
    .join(" ");

const decodeXmlEntities = (text: string): string =>
  text.replace(
    /&(amp|lt|gt|quot|apos);/gu,
    (entity, name: string) =>
      ({
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
      })[name] ?? entity,
  );

const renderProjectInstructionsAsMarkdown = (content: string): string =>
  content.replace(
    /<project_instructions path="([^"]+)">\n([\s\S]*?)\n<\/project_instructions>/gu,
    (_block, path: string, instructions: string) =>
      `### Instructions from \`${path}\`\n\n${instructions}`,
  );

const renderSkillsAsMarkdown = (content: string): string =>
  content.replace(
    /<available_skills>\n([\s\S]*?)\n<\/available_skills>/gu,
    (block, skillList: string) => {
      const skills = Array.from(
        skillList.matchAll(
          /<skill>\s*<name>([\s\S]*?)<\/name>\s*<description>([\s\S]*?)<\/description>\s*<location>([\s\S]*?)<\/location>\s*<\/skill>/gu,
        ),
        ([, name = "", description = "", location = ""]) =>
          `### ${decodeXmlEntities(name)}\n\n${decodeXmlEntities(description)}\n\nFile: \`${decodeXmlEntities(location)}\``,
      );

      return skills.length > 0 ? skills.join("\n\n") : block;
    },
  );

const swapDefaultConcisenessRule = (content: string): string =>
  content
    .split("\n")
    .map((line) => line.trim() === "- Be concise in your responses" ? "- Be detailed in your responses" : line)
    .join("\n");

const renderSectionContentAsMarkdown = (
  name: string,
  content: string,
): string =>
  name === "rules"
    ? swapDefaultConcisenessRule(content)
    : name === "project_context"
      ? renderProjectInstructionsAsMarkdown(content)
      : name === "skills"
        ? renderSkillsAsMarkdown(content)
        : content;

const renderSystemPromptAsMarkdown = (instructions: string): string => {
  const sections = Array.from(
    instructions.matchAll(
      /(?:^|\n\n)<([a-z][a-z0-9_-]*)>\n([\s\S]*?)\n<\/\1>(?=\n\n|$)/gu,
    ),
  );
  const preamble = instructions
    .slice(0, sections[0]?.index ?? instructions.length)
    .trim();

  return [
    preamble.length > 0 ? `# Role\n\n${preamble}` : undefined,
    ...sections.map(
      ([, name = "", content = ""]) =>
        `## ${sectionTitle(name)}\n\n${renderSectionContentAsMarkdown(name, content)}`,
    ),
  ]
    .filter((section) => section !== undefined)
    .join("\n\n");
};

const placeMarkdownSystemPromptInDeveloperMessage = (
  payload: unknown,
): Record<string, unknown> | undefined => {
  if (!isRecord(payload)) return undefined;

  const { instructions, input, ...request } = payload;
  if (typeof instructions !== "string" || !Array.isArray(input)) {
    return undefined;
  }

  const systemPrompt = renderSystemPromptAsMarkdown(instructions);
  const leadingMessage = input[0];
  const systemPromptAlreadyPlaced =
    isRecord(leadingMessage) &&
    leadingMessage.role === "developer" &&
    leadingMessage.content === systemPrompt;

  return {
    ...request,
    text: {
      ...(isRecord(request.text) ? request.text : {}),
      verbosity: "medium",
    },
    input: systemPromptAlreadyPlaced
      ? input
      : [{ role: "developer", content: systemPrompt }, ...input],
  };
};

export default function codexGpt6PromptAdapter(pi: ExtensionAPI) {
  pi.on("before_provider_request", (event, ctx) =>
    requiresDeveloperSystemPrompt(ctx.model)
      ? placeMarkdownSystemPromptInDeveloperMessage(event.payload)
      : undefined,
  );
}
