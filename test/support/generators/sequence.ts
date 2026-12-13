let lastNumber = 0;

export function generateNumber(): number {
  lastNumber += 1;
  return lastNumber;
}
