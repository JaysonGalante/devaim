import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const MIGRATION_METHODS = ['scanImport', 'applyImport'] as const;

export type MigrationGateway = Pick<DevaimApi, (typeof MIGRATION_METHODS)[number]>;

export const MIGRATION_GATEWAY: InjectionKey<MigrationGateway> = Symbol('MigrationGateway');
