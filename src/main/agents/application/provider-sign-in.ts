import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { ModelProviderList, ProviderOAuthAttempt, ProviderOAuthStatus, ProviderSignInMethod } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { validateFormAnswers } from '../domain/provider-sign-in.ts';
import { invalidateModelCatalog } from './model-catalog.ts';
import type { GoogleCloudGateway, ModelCatalogStore, OpencodeGateway, ProviderOAuthSession } from './ports.ts';
import { listModelProviders } from './provider-accounts.ts';

export interface ProviderSignInSessions {
  get(attemptId: string): ProviderOAuthSession | undefined;
  replace(session: ProviderOAuthSession): boolean;
  delete(attemptId: string): void;
  closeAll(): Promise<void>;
}

export interface ProviderSignInDependencies {
  settings: SettingsStore;
  googleCloud: GoogleCloudGateway;
  opencode: Pick<OpencodeGateway, 'listProviderAccounts' | 'fetchIntegrationMethods' | 'connectProviderWithKey' | 'startProviderOAuth'>;
  providerSignInSessions: ProviderSignInSessions;
  openBrowser(url: string): Promise<void>;
  savedModelCatalog: ModelCatalogStore;
}

export function createProviderSignInSessions(): ProviderSignInSessions {
  const activeSessions = new Map<string, ProviderOAuthSession>();
  let isClosed = false;

  const stopSession = (session: ProviderOAuthSession) => {
    session
      .cancel()
      .catch(() => {})
      .finally(() => session.close());
  };

  return {
    get: (attemptId) => activeSessions.get(attemptId),
    replace(session) {
      if (isClosed) {
        stopSession(session);
        return false;
      }
      for (const [existingId, existing] of activeSessions) {
        if (existing.attempt.providerId !== session.attempt.providerId) continue;
        activeSessions.delete(existingId);
        stopSession(existing);
      }
      activeSessions.set(session.attempt.attemptId, session);
      return true;
    },
    delete(attemptId) {
      activeSessions.delete(attemptId);
    },
    async closeAll() {
      isClosed = true;
      const sessions = [...activeSessions.values()];
      activeSessions.clear();
      await Promise.allSettled(
        sessions.map(async (session) => {
          try {
            await session.cancel();
          } finally {
            session.close();
          }
        }),
      );
    },
  };
}

export function fetchProviderSignInMethods(
  { opencode }: Pick<ProviderSignInDependencies, 'opencode'>,
  providerId: string,
): Promise<ProviderSignInMethod[]> {
  return opencode.fetchIntegrationMethods(providerId);
}

export async function connectProviderWithApiKey(
  dependencies: ProviderSignInDependencies,
  { providerId, key, answers = {} }: { providerId: string; key: string; answers?: Record<string, string> },
): Promise<ModelProviderList> {
  const trimmedKey = key.trim();
  if (!trimmedKey) throw new UserFacingError('errors.providers.invalidKey');
  const methods = await dependencies.opencode.fetchIntegrationMethods(providerId);
  const keyMethod = methods.find((method) => method.type === 'key');
  const validatedAnswers = keyMethod ? validateFormAnswers(keyMethod.form, answers) : answers;
  await dependencies.opencode.connectProviderWithKey(providerId, trimmedKey, validatedAnswers);
  invalidateModelCatalog(dependencies);
  return listModelProviders(dependencies);
}

export async function startProviderOAuthSignIn(
  dependencies: ProviderSignInDependencies,
  { providerId, methodId, answers = {} }: { providerId: string; methodId: string; answers?: Record<string, string> },
): Promise<ProviderOAuthAttempt> {
  const methods = await dependencies.opencode.fetchIntegrationMethods(providerId);
  const method = methods.find((candidate) => candidate.type === 'oauth' && candidate.id === methodId);
  const validatedAnswers = method ? validateFormAnswers(method.form, answers) : answers;
  const session = await dependencies.opencode.startProviderOAuth(providerId, methodId, validatedAnswers);
  if (!dependencies.providerSignInSessions.replace(session)) {
    throw new UserFacingError('errors.providers.noSignInAttempt');
  }
  if (isWebUrl(session.attempt.url)) {
    dependencies.openBrowser(session.attempt.url).catch(() => {});
  }
  return session.attempt;
}

export async function pollProviderOAuthSignIn(
  dependencies: Pick<ProviderSignInDependencies, 'providerSignInSessions' | 'savedModelCatalog'>,
  attemptId: string,
): Promise<ProviderOAuthStatus> {
  const { providerSignInSessions } = dependencies;
  const session = providerSignInSessions.get(attemptId);
  if (!session) throw new UserFacingError('errors.providers.noSignInAttempt');
  try {
    const status = await session.poll();
    if (status.status === 'complete') invalidateModelCatalog(dependencies);
    if (status.status !== 'pending') {
      providerSignInSessions.delete(attemptId);
      session.close();
    }
    return status;
  } catch (error) {
    providerSignInSessions.delete(attemptId);
    session.close();
    throw error;
  }
}

export async function completeProviderOAuthSignIn(
  dependencies: ProviderSignInDependencies,
  { attemptId, code }: { attemptId: string; code: string },
): Promise<ModelProviderList> {
  const session = dependencies.providerSignInSessions.get(attemptId);
  if (!session) throw new UserFacingError('errors.providers.noSignInAttempt');
  const trimmedCode = code.trim();
  if (!trimmedCode) throw new UserFacingError('errors.providers.missingAuthCode');
  await session.complete(trimmedCode);
  invalidateModelCatalog(dependencies);
  dependencies.providerSignInSessions.delete(attemptId);
  session.close();
  return listModelProviders(dependencies);
}

export async function cancelProviderOAuthSignIn(
  { providerSignInSessions }: Pick<ProviderSignInDependencies, 'providerSignInSessions'>,
  attemptId: string,
): Promise<void> {
  const session = providerSignInSessions.get(attemptId);
  if (!session) return;
  providerSignInSessions.delete(attemptId);
  try {
    await session.cancel();
  } finally {
    session.close();
  }
}

function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}
