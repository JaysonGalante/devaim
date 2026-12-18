import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const SCHEDULING_METHODS = [
  'listTasks',
  'createTask',
  'updateTask',
  'deleteTask',
  'runTask',
  'readTaskLog',
  'onTaskUpdated',
] as const;

export type SchedulingGateway = Pick<DevaimApi, (typeof SCHEDULING_METHODS)[number]>;

export const SCHEDULING_GATEWAY: InjectionKey<SchedulingGateway> = Symbol('SchedulingGateway');
