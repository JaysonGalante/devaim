const MAX_CAUSES = 5;

// What the log says of a value: a text as it is, and an error with its stack and its causes. An object is only named by
// its type, since it can hold anything, such as a document. So are the other fields of an error, such as the parameters
// of a UserFacingError.
export function describeForLog(value: unknown): string {
  if (value instanceof Error) return listCauses(value).map(describeOneError).join('\ncaused by: ');
  if (typeof value === 'function' || (typeof value === 'object' && value !== null)) return `[${typeof value}]`;
  return String(value);
}

function describeOneError(error: unknown): string {
  if (!(error instanceof Error)) return describeForLog(error);
  const description = error.stack || `${error.name}: ${error.message}`;
  if (!(error instanceof AggregateError)) return description;
  // Such as each address of a server that refuses the connection: the error itself says nothing of them.
  return [description, ...error.errors.map((each: unknown) => `- ${each instanceof Error ? each.message : describeForLog(each)}`)].join(
    '\n',
  );
}

function listCauses(error: Error): unknown[] {
  const causes: unknown[] = [error];
  let last: unknown = error;
  while (last instanceof Error && last.cause !== undefined && causes.length <= MAX_CAUSES) {
    last = last.cause;
    causes.push(last);
  }
  return causes;
}
