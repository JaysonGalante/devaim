import fs from 'node:fs';
import path from 'node:path';
import { readAccessibleDescription } from '#e2e-support/accessibility-tree.ts';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from '#e2e-support/project-steps.ts';
import { openSettingsSection } from '#e2e-support/settings-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const FEATURE_ISSUE_TITLE = 'Bulk archive of board cards';
const AGENT_INPUT = '[id$="-panel-agent"] .xterm-helper-textarea';
const LEAVE_HINT = 'Press Ctrl+Tab or Ctrl+Shift+Tab to leave the terminal.';

export const scenario: ReviewScenario = {
  issue: 43,
  title: 'Keyboard users cannot leave a terminal',
  setup: [
    'devaim starts on demo data. A feature implementation is created from the issue #103, so it has the Agent and Shell terminals and four reviews.',
    'The agent is the test double: it prints each line it reads, so the review sees what reaches the program.',
    'The keys are pressed with the Playwright keyboard, as a user would, with the focus in the terminal input.',
  ],
  notes: ['The input of each terminal is named "Terminal input" by xterm.js, in English even when devaim is in French.'],
  launch: {},
  accessibility: {
    label: 'a feature project with its Agent terminal',
    open: focusAgentTerminal,
    selector: '.project-workspace:not([hidden])',
  },
  cases: [
    {
      name: 'Ctrl+Tab leaves the Agent terminal for the next control',
      steps: 'Create a feature project from the issue #103. With the focus in the **Agent** terminal, press Ctrl+Tab.',
      expected:
        'The focus leaves the terminal. The Agent terminal is the last control of the window, so the focus goes back to the top, on the bell, as Tab does at the end of the window. The bell shows its focus ring.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
        await focusAgentTerminal(devaim);
        await devaim.page.keyboard.press('Control+Tab');
        await expectFocusOn(devaim, 'the bell', () => document.activeElement?.getAttribute('aria-label') === 'Notifications');
        await expectFocusRing(devaim);
        await capture('1-agent-terminal-left-for-the-bell');
      },
    },
    {
      name: 'Ctrl+Shift+Tab leaves the Agent terminal for the previous control',
      steps: 'Move the focus back to the **Agent** terminal and press Ctrl+Shift+Tab.',
      expected: 'The focus goes to the **Agent** tab, the tab of the terminal. Its focus ring shows whole, not cut by the tab strip.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await focusAgentTerminal(devaim);
        await devaim.page.keyboard.press('Control+Shift+Tab');
        await expectFocusOn(devaim, 'the Agent tab', () => document.activeElement?.textContent === 'Agent');
        await expectFocusRing(devaim);
        const isRingInsideTheStrip = await devaim.page.evaluate(() => {
          const tab = document.activeElement as HTMLElement;
          const strip = tab.closest('.tab-strip') as HTMLElement;
          const style = getComputedStyle(tab);
          const reach = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
          const tabBox = tab.getBoundingClientRect();
          const stripTop = strip.getBoundingClientRect().top + strip.clientTop;
          return tabBox.top - reach >= stripTop && tabBox.bottom + reach <= stripTop + strip.clientHeight;
        });
        if (!isRingInsideTheStrip) throw new Error('The tab strip cuts the focus ring of the Agent tab.');
        await capture('2-agent-terminal-left-for-the-agent-tab', devaim.page.getByRole('tablist', { name: 'Terminals' }));
      },
    },
    {
      name: 'The terminal tells screen readers how to leave it',
      steps: 'Read the accessibility tree of the **Agent** terminal input, as a screen reader does.',
      expected: 'The input "Terminal input" has the description "Press Ctrl+Tab or Ctrl+Shift+Tab to leave the terminal."',
      isIssueTest: true,
      async run({ devaim }) {
        const description = await readAccessibleDescription(
          devaim.page.getByRole('tabpanel', { name: 'Agent' }).getByRole('textbox', { name: 'Terminal input' }),
        );
        if (description !== LEAVE_HINT) throw new Error(`The description is ${description}.`);
      },
    },
    {
      name: 'A line under the terminal shows the keys while it has the focus',
      steps: 'With the focus in the **Agent** terminal, look under its last line. Then press Ctrl+Tab.',
      expected: `A muted line says "${LEAVE_HINT}" under the last line, without covering it. It disappears once the focus leaves, and the terminal keeps its number of rows.`,
      isIssueTest: true,
      async run({ devaim, capture }) {
        await focusAgentTerminal(devaim);
        const hint = devaim.page.locator('[id$="-panel-agent"]').getByText(LEAVE_HINT);
        const rows = devaim.page.locator('[id$="-panel-agent"] .xterm-rows > div');
        const rowCount = await rows.count();
        if (!(await hint.isVisible())) throw new Error('The line is hidden while the terminal has the focus.');
        const isBelowTheRows = await hint.evaluate(
          (line) =>
            line.getBoundingClientRect().top >=
            (line.closest('.terminal-panel')?.querySelector('.xterm-screen')?.getBoundingClientRect().bottom ?? Infinity),
        );
        if (!isBelowTheRows) throw new Error('The line covers the last line of the terminal.');
        await capture('3-hint-under-the-agent-terminal', devaim.page.locator('[id$="-panel-agent"]'));
        await devaim.page.keyboard.press('Control+Tab');
        if (await hint.isVisible()) throw new Error('The line stays once the focus left the terminal.');
        if ((await rows.count()) !== rowCount) throw new Error('The terminal changed its number of rows.');
      },
    },
    {
      name: 'Tab still reaches the program',
      steps: 'In the **Agent** terminal, type `left`, press Tab, type `right`, then press Enter.',
      expected: 'The agent prints `> left`, a tab and `right`, and the focus stays in the terminal.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await focusAgentTerminal(devaim);
        await devaim.page.keyboard.type('left');
        await devaim.page.keyboard.press('Tab');
        await devaim.page.keyboard.type('right');
        await devaim.page.keyboard.press('Enter');
        await devaim.page
          .locator('[id$="-panel-agent"] .xterm-rows')
          .getByText(/^> left\s+right$/)
          .waitFor();
        await expectFocusOn(devaim, 'the Agent terminal', () => Boolean(document.activeElement?.closest('[id$="-panel-agent"] .xterm')));
        await capture('4-tab-reaches-the-agent', devaim.page.locator('[id$="-panel-agent"] .xterm'));
      },
    },
    {
      name: 'Ctrl+Tab does not reach the program',
      steps: 'In the **Agent** terminal, type `x`, press Ctrl+Tab, move the focus back to the terminal, type `y`, then press Enter.',
      expected: 'The agent prints exactly `> xy`: Ctrl+Tab sent nothing to the program.',
      async run({ devaim }) {
        await focusAgentTerminal(devaim);
        await devaim.page.keyboard.type('x');
        await devaim.page.keyboard.press('Control+Tab');
        await devaim.page.locator(AGENT_INPUT).focus();
        await devaim.page.keyboard.type('y');
        await devaim.page.keyboard.press('Enter');
        const echoedLine = devaim.page.locator('[id$="-panel-agent"] .xterm-rows > div').filter({ hasText: /^> x/ });
        await echoedLine.waitFor();
        const text = await echoedLine.textContent();
        if (text !== '> xy') throw new Error(`The agent printed "${text}".`);
      },
    },
    {
      name: 'Escape still reaches the program',
      steps: 'In the **Agent** terminal, type `esc`, press Escape, then press Enter.',
      expected:
        'The terminal echoes `esc^[`: the Escape key went to the program, which the OpenCode interface needs. The focus stays in the terminal.',
      async run({ devaim }) {
        await focusAgentTerminal(devaim);
        await devaim.page.keyboard.type('esc');
        await devaim.page.keyboard.press('Escape');
        await devaim.page.keyboard.press('Enter');
        await devaim.page.locator('[id$="-panel-agent"] .xterm-rows').getByText('esc^[', { exact: true }).waitFor();
        await expectFocusOn(devaim, 'the Agent terminal', () => Boolean(document.activeElement?.closest('[id$="-panel-agent"] .xterm')));
      },
    },
    {
      name: 'Ctrl+Shift+Tab leaves the Shell terminal',
      steps: 'Open the **Shell** tab. With the focus in the shell, press Ctrl+Shift+Tab.',
      expected: 'The focus goes to the **Shell** tab, with its focus ring.',
      isIssueTest: true,
      async run({ devaim }) {
        await devaim.page.getByRole('tab', { name: 'Shell' }).click();
        await devaim.page.locator('.tab-panel:not([hidden]) > .terminal-panel .xterm-helper-textarea').focus();
        await devaim.page.keyboard.press('Control+Shift+Tab');
        await expectFocusOn(devaim, 'the Shell tab', () => document.activeElement?.textContent === 'Shell');
        await expectFocusRing(devaim);
      },
    },
    {
      name: 'Ctrl+Tab and Ctrl+Shift+Tab leave a review session',
      steps:
        'Open **Review** and click **Run** on the functional review. With the focus in its session, press Ctrl+Tab. Move the focus back to the session and press Ctrl+Shift+Tab.',
      expected:
        'Ctrl+Tab moves the focus to the bar that resizes the panels, the next control. Ctrl+Shift+Tab moves it to **Session** of the functional review, the review whose session is open. Each shows its focus ring.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('tab', { name: 'Review' }).click();
        await devaim.page
          .locator('.review-row')
          .first()
          .getByRole('button', { name: /^Run(:|$)/ })
          .click();
        await devaim.page.locator('.review-row').first().getByText('Running', { exact: true }).waitFor();
        const sessionInput = devaim.page.locator('.review-viewer .xterm-helper-textarea');
        await sessionInput.focus();
        await devaim.page.keyboard.press('Control+Tab');
        await expectFocusOn(
          devaim,
          'the bar between the panels',
          () => document.activeElement?.getAttribute('aria-label') === 'Resize the panels',
        );
        await expectFocusRing(devaim);
        await capture('5-review-session-left-for-the-bar');
        await sessionInput.focus();
        await devaim.page.keyboard.press('Control+Shift+Tab');
        await expectFocusOn(
          devaim,
          'Session of the functional review',
          () =>
            document.activeElement?.textContent === 'Session' &&
            document.activeElement.closest('.review-row') === document.querySelector('.review-row:first-child'),
        );
        await expectFocusRing(devaim);
      },
    },
    {
      name: 'Ctrl+Tab leaves a terminal of Settings',
      steps:
        'Open **Settings → Model providers** and click **Sign in** on the ChatGPT card. When the command ends, with the focus in its terminal, press Ctrl+Tab.',
      expected: 'The focus goes to **Restart**, the next control, under the terminal, and shows its focus ring.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openSettingsSection(devaim, 'Model providers');
        await devaim.page
          .locator('.provider-card', { has: devaim.page.getByRole('heading', { name: 'ChatGPT', exact: true }) })
          .getByRole('button', { name: 'Sign in to ChatGPT', exact: true })
          .click();
        const settingsTerminal = devaim.page.locator('.inline-terminal-block:not([hidden])');
        await settingsTerminal.getByText('The process ended with code 0.').waitFor();
        await settingsTerminal.locator('.xterm-helper-textarea').focus();
        await devaim.page.keyboard.press('Control+Tab');
        await expectFocusOn(devaim, 'Restart', () => document.activeElement?.textContent === 'Restart');
        await expectFocusRing(devaim);
        await capture('6-settings-terminal-left-for-restart', settingsTerminal);
      },
    },
    {
      name: 'The help explains the key',
      steps: 'Open **Help → Getting started** and read **The window**.',
      expected: 'A line says that Tab goes to the program, and that Ctrl+Tab and Ctrl+Shift+Tab leave the terminal, in every terminal.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Help', exact: true }).click();
        await devaim.page
          .getByRole('navigation', { name: 'Help pages' })
          .getByRole('button', { name: 'Getting started', exact: true })
          .click();
        const line = devaim.page.getByRole('listitem').filter({ hasText: 'Keyboard in a terminal' });
        const text = (await line.textContent()) ?? '';
        for (const key of ['Ctrl+Tab', 'Ctrl+Shift+Tab', 'Settings'])
          if (!text.includes(key)) throw new Error(`The help line does not mention ${key}.`);
        await capture('7-help-explains-the-key', line);
      },
    },
    {
      name: 'An end-to-end test leaves a terminal with the keyboard',
      steps: 'Read `test/e2e/terminals.e2e.test.ts`.',
      expected:
        'It presses Ctrl+Tab and Ctrl+Shift+Tab in a review session and checks where the focus goes, checks that Tab reaches the program and reads the description of the input. The end-to-end suite below runs it.',
      isIssueTest: true,
      async run() {
        const test = fs.readFileSync(path.join(process.cwd(), 'test', 'e2e', 'terminals.e2e.test.ts'), 'utf8');
        for (const step of ["press('Control+Tab')", "press('Control+Shift+Tab')", "press('Tab')", 'readAccessibleDescription('])
          if (!test.includes(step)) throw new Error(`The end-to-end test has no ${step}.`);
      },
    },
  ],
};

async function focusAgentTerminal(devaim: DevaimSession): Promise<void> {
  await findSidebarProject(devaim, FEATURE_ISSUE_TITLE).click();
  await devaim.page.getByRole('tab', { name: 'Agent' }).click();
  await devaim.page.locator('[id$="-panel-agent"] .xterm').getByText('Looking at the code paths that send the invitations…').waitFor();
  await devaim.page.locator(AGENT_INPUT).focus();
}

async function expectFocusRing(devaim: DevaimSession): Promise<void> {
  if (!(await devaim.page.evaluate(() => document.activeElement?.matches(':focus-visible'))))
    throw new Error('The focused control shows no focus ring.');
}

async function expectFocusOn(devaim: DevaimSession, target: string, isFocused: () => boolean): Promise<void> {
  if (!(await devaim.page.evaluate(isFocused))) {
    const focused = await devaim.page.evaluate(() => `${document.activeElement?.tagName}.${document.activeElement?.className}`);
    throw new Error(`The focus is on ${focused}, not on ${target}.`);
  }
}
