import type { TodoItem } from './types';

export function isTodoActive(item: TodoItem): boolean {
  return todoStatusOrder(item) === 0;
}

export function todoStatusOrder(item: TodoItem): number {
  return item.suspended ? 1 : item.completed ? 2 : 0;
}

export function compareTodoStatus(left: TodoItem, right: TodoItem): number {
  return todoStatusOrder(left) - todoStatusOrder(right);
}
