import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { parseClaudeSupportedEfforts } from './claude-efforts.ts';

describe('parseClaudeSupportedEfforts', () => {
  itParam(
    'extracts ${value.expected} from ${value.label}',
    [
      {
        label: 'Commander choices format without xhigh',
        helpText: [
          'Options:',
          '  --model <model>       Model for the current session',
          '  --effort <level>      Effort level for the current session (choices: "low",',
          '                        "medium", "high", "max")',
          '  --verbose             Enable verbose output',
        ].join('\n'),
        expected: ['low', 'medium', 'high', 'max'],
      },
      {
        label: 'Commander choices ignoring effort words in surrounding prose',
        helpText: '  --effort <level>      Controls max thinking budget (choices: "low", "medium", "high")\n  --help   Show help',
        expected: ['low', 'medium', 'high'],
      },
      {
        label: 'parenthetical effort list ignoring prose after the parentheses',
        helpText: '  --effort <level>   Effort level (low, medium, high, max). Use none to disable.\n  --help   Show help',
        expected: ['low', 'medium', 'high', 'max'],
      },
      {
        label: 'parenthetical effort list including future effort levels',
        helpText: '  --effort <level>   Effort level (low, medium, high, xhigh, ultra, max)\n  --help   Show help',
        expected: ['low', 'medium', 'high', 'xhigh', 'ultra', 'max'],
      },
      {
        label: 'prose mentioning effort words without a choices list',
        helpText: '  --effort <level>   Trade low latency for high accuracy\n  --help             Show help',
        expected: null,
      },
      {
        label: 'help output that does not list effort choices',
        helpText: '  --effort <level>   Set reasoning depth\n  --help             Show help',
        expected: null,
      },
      {
        label: 'help output without an --effort flag',
        helpText: 'Options:\n  --help   Show help',
        expected: null,
      },
    ],
    ({ helpText, expected }) => {
      assert.deepEqual(parseClaudeSupportedEfforts(helpText), expected);
    },
  );
});
