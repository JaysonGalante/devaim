import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const MEMORY_METHODS = ['listMemories', 'readMemory', 'writeMemory', 'createMemory', 'deleteMemory'] as const;

export type MemoryGateway = Pick<DevaimApi, (typeof MEMORY_METHODS)[number]>;

export const MEMORY_GATEWAY: InjectionKey<MemoryGateway> = Symbol('MemoryGateway');
