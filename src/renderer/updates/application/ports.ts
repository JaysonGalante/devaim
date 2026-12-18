import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const UPDATE_METHODS = ['fetchUpdateState', 'checkForUpdate', 'downloadUpdate', 'onUpdateChecked'] as const;

export type UpdateGateway = Pick<DevaimApi, (typeof UPDATE_METHODS)[number]>;

export const UPDATE_GATEWAY: InjectionKey<UpdateGateway> = Symbol('UpdateGateway');
