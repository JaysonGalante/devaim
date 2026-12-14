import { type TestOptions, it } from 'node:test';

const VALUE_PLACEHOLDER = /\$\{value((?:\.\w+)*)\}/g;

export function itParam<Value>(
  title: string,
  values: readonly Value[],
  run: (value: Value) => void | Promise<void>,
  options: TestOptions = {},
): void {
  for (const value of values) it(formatTitle(title, value), options, () => run(value));
}

function formatTitle(title: string, value: unknown): string {
  return title.replace(VALUE_PLACEHOLDER, (_placeholder, fieldPath: string) => describeValue(readFieldPath(value, fieldPath)));
}

function readFieldPath(value: unknown, fieldPath: string): unknown {
  return fieldPath
    .split('.')
    .filter(Boolean)
    .reduce<unknown>((current, field) => (current as Record<string, unknown> | null | undefined)?.[field], value);
}

function describeValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}
