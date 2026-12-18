export { GIT_GATEWAY, type GitGateway } from './application/ports.ts';
export {
  type GitData,
  type GitSources,
  changesQuery,
  diffQuery,
  gitTreeQuery,
  readChanges,
  readDiff,
  readGitTree,
} from './application/queries.ts';
