import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const DESIGN_METHODS = ['listFigmaLinks', 'fetchFigmaMockups'] as const;

export type DesignGateway = Pick<DevaimApi, (typeof DESIGN_METHODS)[number]>;

export const DESIGN_GATEWAY: InjectionKey<DesignGateway> = Symbol('DesignGateway');
