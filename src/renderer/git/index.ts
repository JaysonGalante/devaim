export { GIT_GATEWAY, type GitGateway } from './application/ports.ts';
export { type GitData, type GitSources, changesQuery, diffQuery, gitTreeQuery, readChanges, readDiff } from './application/queries.ts';
export { default as GitTreeView } from './ui/GitTreeView.vue';
