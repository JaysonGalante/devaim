import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { RECOMMENDED_CONNECTORS, findRecommendedConnector } from './recommended-connectors.ts';

describe('RECOMMENDED_CONNECTORS', () => {
  itParam(
    'pins the package version of ${value.id}, so an update upstream never changes what runs',
    RECOMMENDED_CONNECTORS,
    ({ config }) => {
      const packageName = config.type === 'local' ? config.command.at(-1) : undefined;

      assert.match(packageName ?? '', /@\d+\.\d+\.\d+$/);
    },
  );
});

describe('findRecommendedConnector', () => {
  it('finds a connector by its id', () => {
    const connector = findRecommendedConnector('playwright');

    assert.equal(connector.name, 'domain.recommendedConnectors.playwright.name');
  });

  it('refuses an unknown connector', () => {
    const act = () => findRecommendedConnector('unknown');

    assert.throws(act);
  });
});
