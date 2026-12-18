import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { REVIEW_METHODS, type ReviewGateway } from '../application/ports.ts';

export function createReviewGateway(devaim: DevaimApi = window.devaim): ReviewGateway {
  return pickDevaimMethods(devaim, REVIEW_METHODS);
}
