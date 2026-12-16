import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildResumedSessionModel, buildSessionModel } from './session-model.ts';

const MODELS = [
  { id: 'google-vertex/claude-opus-5-5@default', name: 'Claude Opus 5.5', providerId: 'google-vertex', variants: ['low', 'high', 'max'] },
  { id: 'anthropic/claude-opus-4-5', name: 'Claude Opus 4.5', providerId: 'anthropic', variants: ['low', 'medium', 'high'] },
];

describe('buildSessionModel', () => {
  itParam(
    'gives ${value.expected} for ${value.label}',
    [
      {
        label: 'a project with a saved model and an offered effort',
        project: { model: 'google-vertex/claude-opus-5-5@default', variant: 'max' },
        expected: { providerID: 'google-vertex', id: 'claude-opus-5-5@default', variant: 'max' },
      },
      {
        label: 'a project with a saved model and the default effort',
        project: { model: 'anthropic/claude-opus-4-5', variant: 'default' },
        expected: { providerID: 'anthropic', id: 'claude-opus-4-5' },
      },
      {
        label: 'a project with a saved model and no effort',
        project: { model: 'anthropic/claude-opus-4-5', variant: null },
        expected: { providerID: 'anthropic', id: 'claude-opus-4-5' },
      },
      {
        label: 'a project at an effort that its model no longer offers',
        project: { model: 'anthropic/claude-opus-4-5', variant: 'max' },
        expected: { providerID: 'anthropic', id: 'claude-opus-4-5' },
      },
      {
        label: 'a project on the OpenCode default',
        project: { model: null, variant: null },
        expected: null,
      },
    ],
    ({ project, expected }) => {
      assert.deepEqual(buildSessionModel(project, MODELS), expected);
    },
  );
});

describe('buildResumedSessionModel', () => {
  itParam(
    'gives ${value.expected} for ${value.label}',
    [
      {
        label: 'a project whose model changed since the last prompt',
        current: { providerID: 'anthropic', id: 'claude-opus-4-5', variant: 'high' },
        project: { model: 'google-vertex/claude-opus-5-5@default', variant: 'max' },
        expected: { providerID: 'google-vertex', id: 'claude-opus-5-5@default', variant: 'max' },
      },
      {
        label: 'a project whose session already runs its model',
        current: { providerID: 'anthropic', id: 'claude-opus-4-5', variant: 'high' },
        project: { model: 'anthropic/claude-opus-4-5', variant: 'high' },
        expected: null,
      },
      {
        label: 'a project at an effort that its model no longer offers',
        current: { providerID: 'anthropic', id: 'claude-opus-4-5', variant: 'high' },
        project: { model: 'anthropic/claude-opus-4-5', variant: 'max' },
        expected: { providerID: 'anthropic', id: 'claude-opus-4-5' },
      },
      {
        label: 'a project on the OpenCode default, with an OpenCode 1 session on a renamed provider',
        current: { providerID: 'google-vertex-anthropic', id: 'claude-opus-5-5@default', variant: 'high' },
        project: { model: null, variant: null },
        expected: { providerID: 'google-vertex', id: 'claude-opus-5-5@default', variant: 'high' },
      },
      {
        label: 'a project on the OpenCode default, with a session that OpenCode 2 runs as it is',
        current: { providerID: 'anthropic', id: 'claude-opus-4-5', variant: 'default' },
        project: { model: null, variant: null },
        expected: null,
      },
      {
        label: 'a project on the OpenCode default, with a session that has no model',
        current: null,
        project: { model: null, variant: null },
        expected: null,
      },
    ],
    ({ current, project, expected }) => {
      const model = buildResumedSessionModel(current, project, MODELS);

      assert.deepEqual(model, expected);
    },
  );
});
