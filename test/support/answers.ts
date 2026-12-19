import { type Mock, vi } from 'vitest';

export interface HeldAnswer<Answer> {
  resolve(answer: Answer): void;
  reject(error: unknown): void;
}

// A call of the main process that answers when the test says so, in the order the test chooses: each call adds its
// answer to answers, to resolve or reject.
export function answerWhenTold<CallParameters extends unknown[], Answer>(): {
  call: Mock<(...parameters: CallParameters) => Promise<Answer>>;
  answers: Array<HeldAnswer<Answer>>;
} {
  const answers: Array<HeldAnswer<Answer>> = [];
  const call = vi.fn<(...parameters: CallParameters) => Promise<Answer>>(
    () =>
      new Promise<Answer>((resolve, reject) => {
        answers.push({ resolve, reject });
      }),
  );
  return { call, answers };
}
