import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const CONFLUENCE_METHODS = [
  'syncConfluence',
  'readConfluenceTree',
  'readConfluencePage',
  'pushConfluencePage',
  'discardConfluenceChanges',
] as const;

export type ConfluenceGateway = Pick<DevaimApi, (typeof CONFLUENCE_METHODS)[number]>;

export const CONFLUENCE_GATEWAY: InjectionKey<ConfluenceGateway> = Symbol('ConfluenceGateway');
