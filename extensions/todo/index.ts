import {
  ExtensionAPI,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  executeWriteTodo,
  WriteTodosReturnDetails,
  writeTodosSchema,
} from "./tools/write";
import {
  executeReadTodo,
  ReadTodosReturnDetails,
  readTodosSchema,
} from "./tools/read";
import {
  CompleteTodoReturnDetails,
  completeTodoSchema,
  executeCompleteTodo,
} from "./tools/complete";
import {
  executeAbortTodo,
  abortTodoSchema,
  AbortTodoReturnDetails,
} from "./tools/abort";
import { renderWriteTodoCall, renderWriteTodoResult } from "./rendering/write";
import { renderReadTodoCall, renderReadTodoResult } from "./rendering/read";
import {
  renderCompleteTodoCall,
  renderCompleteTodoResult,
} from "./rendering/complete";
import { renderAbortTodoCall, renderAbortTodoResult } from "./rendering/abort";
import { type Todo, useTodoService } from "./service";
import { createLatestTodoListWidget } from "./sidebar";
import { useSidebarService } from "../sidebar/service";

const todoArgsSchema = Type.Union([
  writeTodosSchema,
  readTodosSchema,
  completeTodoSchema,
  abortTodoSchema,
]);

type ToolActionNotFoundReturnDetails = {
  success: false;
  action: "unknown";
};

export type TodoToolReturnDetails =
  | WriteTodosReturnDetails
  | ReadTodosReturnDetails
  | CompleteTodoReturnDetails
  | AbortTodoReturnDetails
  | ToolActionNotFoundReturnDetails;

export default function (pi: ExtensionAPI) {
  let latestTodos: Todo[] = [];
  const sidebarWidget = useSidebarService(pi).registerWidget({
    id: "todo:active",
    title: "Todos",
    order: 100,
    create: (_tui, theme) => createLatestTodoListWidget(latestTodos, theme),
  });

  const refreshSidebar = (ctx: Pick<ExtensionContext, "sessionManager">) => {
    latestTodos = useTodoService({
      appendEntry: pi.appendEntry.bind(pi),
      getEntries: ctx.sessionManager.getBranch.bind(ctx.sessionManager),
    }).listLatestTodos();
    sidebarWidget.refresh();
  };

  pi.on("session_start", (_event, ctx) => refreshSidebar(ctx));
  pi.on("session_tree", (_event, ctx) => refreshSidebar(ctx));
  pi.on("session_shutdown", () => sidebarWidget.dispose());

  pi.registerTool<typeof todoArgsSchema, TodoToolReturnDetails>({
    name: "todo",
    label: "Todo",
    description:
      "Read and write to your todo list or mark todos as completed or aborted.",
    parameters: todoArgsSchema,
    renderCall: (args, theme, context) => {
      switch (args.action) {
        case "write":
          return renderWriteTodoCall(args, theme, context);
        case "read":
          return renderReadTodoCall(args, theme, context);
        case "complete":
          return renderCompleteTodoCall(args, theme, context);
        case "abort":
          return renderAbortTodoCall(args, theme, context);
        default:
          throw new Error(
            `No renderCall implementation for action ${(args as { action: string }).action}`,
          );
      }
    },
    renderResult: (result, _, theme, context) => {
      const details = result.details;
      switch (details.action) {
        case "write":
          return renderWriteTodoResult(details, theme, context);
        case "read":
          return renderReadTodoResult(details, theme, context);
        case "complete":
          return renderCompleteTodoResult(details, theme, context);
        case "abort":
          return renderAbortTodoResult(details, theme, context);
        default:
          throw new Error(
            `No renderResult implementation for action ${(details as { action: string }).action}`,
          );
      }
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const todoService = useTodoService({
        appendEntry: pi.appendEntry.bind(pi),
        getEntries: ctx.sessionManager.getBranch.bind(ctx.sessionManager),
      });
      const result = (() => {
        switch (params.action) {
          case "write":
            return executeWriteTodo(params, todoService);
          case "read":
            return executeReadTodo(params, todoService);
          case "complete":
            return executeCompleteTodo(params, todoService);
          case "abort":
            return executeAbortTodo(params, todoService);
          default:
            return {
              content: [
                {
                  type: "text" as const,
                  text: `Unknown action`,
                },
              ],
              details: { action: "unknown" as const, success: false as const },
            };
        }
      })();

      refreshSidebar(ctx);
      return result;
    },
  });
}
