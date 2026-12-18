import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const ISSUE_METHODS = ['fetchIssuePreview', 'buildTitlePreview', 'suggestBranches', 'fetchAssignedIssues'] as const;

export type IssueGateway = Pick<DevaimApi, (typeof ISSUE_METHODS)[number]>;

export const ISSUE_GATEWAY: InjectionKey<IssueGateway> = Symbol('IssueGateway');
