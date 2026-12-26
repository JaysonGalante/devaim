import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const GIT_METHODS = ['fetchChanges', 'fetchDiff', 'fetchGitTree'] as const;

export type GitGateway = Pick<DevaimApi, (typeof GIT_METHODS)[number]>;

export const GIT_GATEWAY: InjectionKey<GitGateway> = Symbol('GitGateway');
