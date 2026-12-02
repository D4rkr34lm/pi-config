import { Parse } from "typebox/value";
import { SimpleSessionPersistenceApi } from "../../utils/types";
import { Todo, todoSchema } from "./service";
import { hasValue } from "../../utils/type-guards";
import { groupBy, last } from "lodash-es";

export function useTodoRepository(api: SimpleSessionPersistenceApi) {
  function writeTodo(todo: Todo) {
    api.appendEntry("todo", todo);
  }

  function readTodoHistory(): Todo[] {
    return api
      .getEntries()
      .map((entry) => {
        if (entry.type === "custom" && entry.customType === "todo") {
          return Parse(todoSchema, entry.data);
        }
        return null;
      })
      .filter(hasValue);
  }

  function readTodos(): Todo[] {
    const history = readTodoHistory();
    const historiesByTodoId = groupBy(history, (todo) => todo.id);

    return [...new Set(history.map((todo) => todo.id))]
      .map((id) => last(historiesByTodoId[id] ?? []))
      .filter(hasValue);
  }

  function readLatestTodoList(): Todo[] {
    const history = readTodoHistory();
    const latestListId = last([...new Set(history.map((todo) => todo.listId))]);

    return latestListId
      ? readTodos().filter((todo) => todo.listId === latestListId)
      : [];
  }

  return {
    writeTodo,
    readTodos,
    readLatestTodoList,
  };
}
