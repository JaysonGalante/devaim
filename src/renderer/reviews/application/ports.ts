import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const REVIEW_METHODS = ['fetchFunctionalReviewPublication', 'publishFunctionalReview', 'createFunctionalReviewImage'] as const;

export type ReviewGateway = Pick<DevaimApi, (typeof REVIEW_METHODS)[number]>;

export const REVIEW_GATEWAY: InjectionKey<ReviewGateway> = Symbol('ReviewGateway');
