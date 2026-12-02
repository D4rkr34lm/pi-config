import type {
  KeybindingsManager,
  SlashCommandInfo,
  Theme,
} from "@earendil-works/pi-coding-agent";
import {
  Input,
  SelectList,
  stripTerminalSequences,
  truncateToWidth,
  wrapTextWithAnsi,
  type Component,
  type Focusable,
  type TUI,
} from "@earendil-works/pi-tui";

export interface Capability {
  readonly name: string;
  readonly category: string;
  readonly description?: string;
  readonly sourceInfo: SlashCommandInfo["sourceInfo"];
  readonly insert?: string;
}

const navigationBindings = [
  "tui.select.up",
  "tui.select.down",
  "tui.select.pageUp",
  "tui.select.pageDown",
] as const;

function displayText(text: string): string {
  return stripTerminalSequences(text).replace(/\s+/g, " ").trim();
}

function wrapPreview(text: string, width: number, maxLines: number): string[] {
  const lines = wrapTextWithAnsi(text, width);
  return lines.length <= maxLines
    ? lines
    : [
        ...lines.slice(0, maxLines - 1),
        truncateToWidth(`${lines[maxLines - 1]}…`, width, "…"),
      ];
}

export function createCapabilityPicker(
  entries: readonly Capability[],
  initialQuery: string,
  tui: TUI,
  theme: Theme,
  keybindings: KeybindingsManager,
  done: (command: string | undefined) => void
): Component & Focusable {
  const search = new Input({
    prompt: "Search: ",
    placeholder: "name, description, or source",
    placeholderStyle: (text) => theme.fg("dim", text),
  });
  search.setValue(initialQuery);

  const items = entries.map((entry, index) => {
    const label = displayText(entry.name);
    const description = displayText(entry.description ?? "");
    const { source, scope, path } = entry.sourceInfo;
    const provenance = displayText(
      `Source: ${source} · ${scope}${source === path ? "" : ` · ${path}`}`
    );
    return {
      value: String(index),
      label,
      description: entry.category,
      detail: description || "No description provided.",
      provenance,
      insert: entry.insert,
      searchable:
        `${label} ${entry.category} ${description} ${provenance}`.toLowerCase(),
    };
  });
  const listTheme = {
    selectedPrefix: (text: string) => theme.fg("accent", text),
    selectedText: (text: string) => theme.fg("accent", text),
    description: (text: string) => theme.fg("muted", text),
    scrollInfo: (text: string) => theme.fg("dim", text),
    noMatch: () => theme.fg("muted", "  No matching capabilities"),
  };
  const filterList = (query: string) => {
    const terms = query.toLowerCase().trim().split(/\s+/);
    return new SelectList(
      items.filter(({ searchable }) =>
        terms.every((term) => searchable.includes(term))
      ),
      6,
      listTheme
    );
  };
  let list = filterList(initialQuery);

  const selection = () => {
    const item = list.getSelectedItem();
    return item ? items[Number(item.value)] : undefined;
  };
  const cancelKey = keybindings.getKeys("tui.select.cancel")[0] ?? "escape";
  const confirmKey = keybindings.getKeys("tui.select.confirm")[0] ?? "enter";

  return {
    capturesViewportInput: true,
    get focused() {
      return search.focused;
    },
    set focused(focused) {
      search.focused = focused;
    },
    invalidate() {
      search.invalidate();
      list.invalidate();
    },
    render(width) {
      if (width <= 0) return [];
      const selected = selection();
      const details = selected
        ? [
            "",
            theme.bold(`${selected.label} · ${selected.description}`),
            ...wrapPreview(selected.detail, width, 3).map((line) =>
              theme.fg("muted", line)
            ),
            ...wrapPreview(selected.provenance, width, 2).map((line) =>
              theme.fg("dim", line)
            ),
          ]
        : [];
      const hint = selected?.insert
        ? `${confirmKey} insert · ${cancelKey} close`
        : `${cancelKey} close`;
      return [
        theme.fg("accent", theme.bold("Tools & Shortcuts")),
        ...search.render(width),
        ...list.render(width),
        ...details,
        theme.fg("dim", hint),
      ].map((line) => truncateToWidth(line, width, "…"));
    },
    handleInput(data) {
      if (keybindings.matches(data, "tui.select.cancel")) {
        done(undefined);
        return;
      }
      if (keybindings.matches(data, "tui.select.confirm")) {
        const command = selection()?.insert;
        if (command) done(command);
        return;
      }
      if (
        navigationBindings.some((binding) => keybindings.matches(data, binding))
      ) {
        list.handleInput(data);
      } else {
        const before = search.getValue();
        search.handleInput(data);
        if (search.getValue() !== before) list = filterList(search.getValue());
      }
      tui.requestRender();
    },
  };
}
