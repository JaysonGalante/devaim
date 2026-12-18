import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { ISSUE_METHODS, type IssueGateway } from '../application/ports.ts';

export function createIssueGateway(devaim: DevaimApi = window.devaim): IssueGateway {
  return pickDevaimMethods(devaim, ISSUE_METHODS);
}
