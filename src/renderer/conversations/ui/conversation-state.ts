import type { InjectionKey, Ref } from 'vue';

// How many times an agent began to run. The main process gives a file of the conversation only while its agent runs, so what could not show
// before can show after.
export const AGENT_RUN_COUNT: InjectionKey<Readonly<Ref<number>>> = Symbol('AgentRunCount');

// Whether the user sees the conversation, for what is read again only while it shows.
export const IS_CONVERSATION_SHOWN: InjectionKey<Readonly<Ref<boolean>>> = Symbol('IsConversationShown');
