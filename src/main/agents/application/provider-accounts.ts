import type { SettingsStore } from '../../settings/application/ports.ts';
import { buildProviderEnvironment } from '../domain/provider-environment.ts';

export function fetchProviderEnvironment({ settings }: { settings: SettingsStore }): Record<string, string> {
  const { vertexProjectId, vertexLocation } = settings.fetch();
  return buildProviderEnvironment({
    vertex: { projectId: vertexProjectId, location: vertexLocation },
    apiKeys: settings.fetchProviderKeys(),
  });
}
