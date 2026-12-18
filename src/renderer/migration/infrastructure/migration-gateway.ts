import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { MIGRATION_METHODS, type MigrationGateway } from '../application/ports.ts';

export function createMigrationGateway(devaim: DevaimApi = window.devaim): MigrationGateway {
  return pickDevaimMethods(devaim, MIGRATION_METHODS);
}
