import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const MOCKUP_METHODS = ['listFigmaLinks', 'fetchFigmaMockups'] as const;

export type MockupGateway = Pick<DevaimApi, (typeof MOCKUP_METHODS)[number]>;

export const MOCKUP_GATEWAY: InjectionKey<MockupGateway> = Symbol('MockupGateway');
