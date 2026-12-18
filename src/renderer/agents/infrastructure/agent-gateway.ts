import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { AGENT_METHODS, type AgentGateway } from '../application/ports.ts';

export function createAgentGateway(devaim: DevaimApi = window.devaim): AgentGateway {
  return pickDevaimMethods(devaim, AGENT_METHODS);
}
