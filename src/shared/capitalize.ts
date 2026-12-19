// A word with its first letter in capitals, such as an effort or a plan that the main process names in lower case.
export function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
