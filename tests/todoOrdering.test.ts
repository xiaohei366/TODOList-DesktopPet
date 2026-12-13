import { describe, expect, test } from 'vitest';
import type { TodoItem } from '../src/shared/types';
import {
  buildTodoListUnits,
  captureTagLayout,
  flattenActiveUnitIds,
  flattenTodoUnits,
  moveTodoRelative,
  moveTodoStep,
  moveTodoUnitRelative,
  restoreTagLayout
} from '../src/renderer/src/todoOrdering';

function item(id: string, text = id, completed = false, date = '2026-05-11', tag?: string): TodoItem {
  return {
    id,
    date,
    text,
    completed,
    highlighted: false,
    overdue: false,
    sourceLine: 1,
    notes: '',
    deadline: undefined,
    tag,
    subTasks: []
  };
}

describe('todoOrdering', () => {
  test('puts suspended and completed todos at the end of their group and excludes them from reordering', () => {
    const paused = { ...item('paused', 'paused', false, '2026-05-11', 'work'), suspended: true };
    const done = item('done', 'done', true, '2026-05-11', 'work');
    const items = [done, paused, item('active', 'active', false, '2026-05-11', 'work'), item('plain')];
    const units = buildTodoListUnits(items);
    expect(units[0].type === 'tag-group' ? units[0].items.map((todo) => todo.id) : []).toEqual(['active', 'paused', 'done']);
    expect(flattenActiveUnitIds(units)).toEqual(['active', 'plain']);
    expect(moveTodoStep(items, 'paused', 'up')).toBe(items);
    expect(moveTodoRelative(items, 'active', 'paused', 'after')).toBe(items);
  });

  test('puts suspended untagged todos after active top-level units', () => {
    const items = [item('done', 'done', true), { ...item('paused'), suspended: true }, item('active')];
    expect(buildTodoListUnits(items).map((unit) => unit.id)).toEqual(['todo:active', 'todo:paused', 'todo:done']);
  });

  test('suspending the first or only active item changes its row, not the position of its tag', () => {
    const work = { ...item('first'), tag: 'work', suspended: true };
    const home = { ...item('other'), tag: 'home' };
    const sibling = { ...item('second'), tag: 'work' };
    for (const items of [[work, home, item('plain'), sibling], [work, home, item('plain')]]) {
      expect(buildTodoListUnits(items).map((unit) => unit.id)).toEqual(['tag:work', 'tag:home', 'todo:plain']);
    }
  });

  test('preserves tag slots across repeated status-sorted snapshots and honors a later manual move', () => {
    const first = { ...item('first'), tag: 'work' };
    const sibling = { ...item('sibling'), tag: 'work' };
    const done = { ...item('done'), tag: 'work', completed: true };
    const plain = item('plain');
    const home = { ...item('other'), tag: 'home' };
    const order = (items: TodoItem[]) => buildTodoListUnits(items).map((unit) => unit.id);
    const initial = [first, plain, home, sibling, done];
    const layout = captureTagLayout(buildTodoListUnits(initial), ['tag:work']);
    const paused = { ...first, suspended: true };
    const incoming = [plain, home, sibling, paused, done];
    const current = restoreTagLayout(incoming, layout);
    expect(order(current)).toEqual(order(initial));
    expect(current.map((row) => row.id)).toEqual(['sibling', 'first', 'done', 'plain', 'other']);
    const moved = moveTodoUnitRelative(buildTodoListUnits(current), 'tag:work', 'todo:plain', 'after');
    const saved = captureTagLayout(moved);
    expect(flattenActiveUnitIds(moved)).toEqual(['plain', 'sibling', 'other']);
    expect(restoreTagLayout([plain, sibling, home, paused, done], saved)).toEqual(flattenTodoUnits(moved));
  });

  test('restores multiple paused tags after reload, ignoring removed neighbors and completed groups', () => {
    const a = { ...item('a'), tag: 'a', suspended: true };
    const b = { ...item('b'), tag: 'b', suspended: true };
    const c = { ...item('c'), tag: 'c' };
    const plain = item('plain');
    const units = buildTodoListUnits([item('removed'), b, plain, a, c]);
    const saved = JSON.parse(JSON.stringify(captureTagLayout(units)));
    const reset = restoreTagLayout([plain, c, a, b], saved);
    expect(reset.map((row) => row.id)).toEqual(['b', 'plain', 'a', 'c']);
    const restored = restoreTagLayout([plain, c, { ...b, suspended: false }, a], saved);
    expect(restored.map((row) => row.id)).toEqual(['b', 'plain', 'a', 'c']);
    const finished = restoreTagLayout([plain, c, a, { ...b, suspended: false, completed: true }], saved);
    expect(finished.map((row) => row.id)).toEqual(['plain', 'a', 'c', 'b']);
  });

  test('moves a todo one step down without crossing completed todos', () => {
    const items = [item('a'), item('b'), item('c'), item('done', 'done', true)];

    expect(moveTodoStep(items, 'b', 'down').map((todo) => todo.id)).toEqual(['a', 'c', 'b', 'done']);
  });

  test('moves a todo one step up within active todos', () => {
    const items = [item('a'), item('b'), item('c')];

    expect(moveTodoStep(items, 'b', 'up').map((todo) => todo.id)).toEqual(['b', 'a', 'c']);
  });

  test('can drag a todo after the last active todo', () => {
    const items = [item('a'), item('b'), item('c'), item('done', 'done', true)];

    expect(moveTodoRelative(items, 'a', 'c', 'after').map((todo) => todo.id)).toEqual(['b', 'c', 'a', 'done']);
  });

  test('does not reorder completed todos through priority helpers', () => {
    const items = [item('a'), item('done', 'done', true), item('b')];

    expect(moveTodoStep(items, 'done', 'up')).toBe(items);
    expect(moveTodoRelative(items, 'a', 'done', 'after')).toBe(items);
  });

  test('moves visible active todos across different dates', () => {
    const items = [item('old', 'old', false, '2026-05-12'), item('today', 'today', false, '2026-05-13')];

    expect(moveTodoStep(items, 'today', 'up').map((todo) => todo.id)).toEqual(['today', 'old']);
    expect(moveTodoRelative(items, 'today', 'old', 'after').map((todo) => todo.id)).toEqual(['old', 'today']);
  });

  test('groups todos with the same tag as a top-level unit', () => {
    const items = [item('a', 'a', false, '2026-05-11', 'work'), item('b'), item('c', 'c', false, '2026-05-11', 'work')];
    const units = buildTodoListUnits(items);

    expect(units.map((unit) => unit.id)).toEqual(['tag:work', 'todo:b']);
    expect(units[0].type === 'tag-group' ? units[0].items.map((todo) => todo.id) : []).toEqual(['a', 'c']);
  });

  test('moves a tag group as one top-level unit against untagged todos', () => {
    const items = [item('a', 'a', false, '2026-05-11', 'work'), item('b'), item('c', 'c', false, '2026-05-11', 'work')];
    const nextUnits = moveTodoUnitRelative(buildTodoListUnits(items), 'tag:work', 'todo:b', 'after');

    expect(flattenActiveUnitIds(nextUnits)).toEqual(['b', 'a', 'c']);
  });

  test('moves tagged todos only within their tag group', () => {
    const items = [
      item('a', 'a', false, '2026-05-11', 'work'),
      item('b'),
      item('c', 'c', false, '2026-05-11', 'work'),
      item('d', 'd', false, '2026-05-11', 'life')
    ];

    expect(moveTodoStep(items, 'c', 'up').map((todo) => todo.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(moveTodoRelative(items, 'a', 'd', 'after')).toBe(items);
  });

  test('moves untagged todos across tag groups as top-level units', () => {
    const items = [item('a', 'a', false, '2026-05-11', 'work'), item('b'), item('c', 'c', false, '2026-05-11', 'work')];

    expect(moveTodoStep(items, 'b', 'up').map((todo) => todo.id)).toEqual(['b', 'a', 'c']);
  });
});
