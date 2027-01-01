import { shallowRef } from 'vue';

const NEXT_ANSWER_MS = 500;

// The next request can take the previous one's place under the pointer. A double click must answer only one.
export function useAnswerGuard() {
  const isAnswering = shallowRef(false);
  return { isAnswering, answerOnce };

  async function answerOnce(tryAnswer: () => Promise<boolean>): Promise<void> {
    if (isAnswering.value) return;
    isAnswering.value = true;
    try {
      if (await tryAnswer()) await new Promise((resolve) => setTimeout(resolve, NEXT_ANSWER_MS));
    } finally {
      isAnswering.value = false;
    }
  }
}
