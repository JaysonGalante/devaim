import fs from 'node:fs';
import path from 'node:path';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from '#e2e-support/project-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const FEATURE_ISSUE_TITLE = 'Bulk archive of board cards';
const AGENT_INPUT = '[id$="-panel-agent"] .xterm-helper-textarea';
const SHOWN_TERMINAL_INPUT = '.tab-panel:not([hidden]) > .terminal-panel .xterm-helper-textarea';

export const scenario: ReviewScenario = {
  issue: 56,
  title: 'Tab strips take one Tab stop each, with the arrow keys between tabs',
  setup: [
    'devaim starts on demo data with the setup command `exit 1`. A feature implementation is created from the issue #103: its setup fails, so its terminals strip keeps the **Setup** tab after **Agent** and **Shell**, and its documents strip has **Issue**, **Decisions**, **Git tree**, **Review** and **Changes**.',
    'The agent is the test double. **Start the agent anyway** starts it once the setup failed.',
    'The keys are pressed with the Playwright keyboard, as a user would.',
  ],
  notes: [],
  launch: { settings: { setupCommand: 'exit 1' } },
  accessibility: {
    label: 'a feature project with its two tab strips',
    open: openFeatureProject,
    selector: '.project-workspace:not([hidden])',
  },
  cases: [
    {
      name: 'Ctrl+Shift+Tab leaves the Shell terminal for the Shell tab',
      steps:
        'Create a feature project from the issue #103 and wait for the setup to fail. Click the **Shell** tab. With the focus in the shell, press Ctrl+Shift+Tab.',
      expected: 'The focus goes to the **Shell** tab, with its focus ring, not to **Setup**, the last tab of the strip.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
        await devaim.page.getByText('The setup failed. Read the Setup tab, then retry.').waitFor();
        await devaim.page.getByRole('tab', { name: 'Shell', exact: true }).click();
        await devaim.page.locator(SHOWN_TERMINAL_INPUT).focus();
        await devaim.page.keyboard.press('Control+Shift+Tab');
        await expectFocusOn(devaim, 'the Shell tab', () => document.activeElement?.textContent === 'Shell');
        await expectFocusRing(devaim);
        await capture('1-shell-terminal-left-for-the-shell-tab', devaim.page.getByRole('tablist', { name: 'Terminals' }));
      },
    },
    {
      name: 'Ctrl+Shift+Tab leaves the Agent terminal for the Agent tab',
      steps: 'Click **Start the agent anyway**. With the focus in the **Agent** terminal, press Ctrl+Shift+Tab.',
      expected: 'The focus goes to the **Agent** tab, with its focus ring, not to **Setup**, the last tab of the strip.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('button', { name: 'Start the agent anyway' }).click();
        await focusAgentTerminal(devaim);
        await devaim.page.keyboard.press('Control+Shift+Tab');
        await expectFocusOn(devaim, 'the Agent tab', () => document.activeElement?.textContent === 'Agent');
        await expectFocusRing(devaim);
        await capture('2-agent-terminal-left-for-the-agent-tab', devaim.page.getByRole('tablist', { name: 'Terminals' }));
      },
    },
    {
      name: 'The arrow keys move between the tabs and wrap around',
      steps: 'With the focus on the **Agent** tab, press Left, Right, then Right again.',
      expected:
        'The focus goes to **Setup** (Left wraps around to the last tab), back to **Agent** (Right wraps around to the first tab), then to **Shell**. Each tab reached opens its panel and keeps the focus: no terminal takes it on the way.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await recordFocusPath(devaim);
        for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowRight']) await devaim.page.keyboard.press(key);
        const focusPath = await readFocusPath(devaim);
        if (focusPath.join(', ') !== 'Setup, Agent, Shell') throw new Error(`The focus went to ${focusPath.join(', ')}.`);
        await expectSelectedTab(devaim, 'Shell');
        await expectFocusRing(devaim);
        await capture('3-arrow-keys-reach-the-shell-tab', devaim.page.getByRole('tablist', { name: 'Terminals' }));
      },
    },
    {
      name: 'Home and End reach the first and the last tab',
      steps: 'With the focus on the **Shell** tab, press End, then Home.',
      expected: 'End opens **Setup**, the last tab, and Home opens **Agent**, the first one. The focus follows, on the tab.',
      isIssueTest: true,
      async run({ devaim }) {
        await devaim.page.keyboard.press('End');
        await expectFocusOn(devaim, 'the Setup tab', () => document.activeElement?.textContent === 'Setup');
        await expectSelectedTab(devaim, 'Setup');
        await devaim.page.keyboard.press('Home');
        await expectFocusOn(devaim, 'the Agent tab', () => document.activeElement?.textContent === 'Agent');
        await expectSelectedTab(devaim, 'Agent');
      },
    },
    {
      name: 'A tab strip is one Tab stop, on its open tab',
      steps:
        'Click the **Git tree** tab of the documents. Move the focus to **Delete**, the control before the strip, and press Tab twice. Then press Shift+Tab.',
      expected:
        'The first Tab reaches **Git tree**, the open tab, not **Issue**. The second one leaves the strip for **Refresh**, the first control of the Git tree panel. Shift+Tab goes back to **Git tree**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('tab', { name: 'Git tree', exact: true }).click();
        await devaim.page.locator('.project-workspace:not([hidden])').getByRole('button', { name: 'Delete', exact: true }).focus();
        await devaim.page.keyboard.press('Tab');
        await expectFocusOn(devaim, 'the Git tree tab', () => document.activeElement?.textContent === 'Git tree');
        await expectFocusRing(devaim);
        await capture('4-tab-reaches-the-open-tab', devaim.page.getByRole('tablist', { name: 'Documents' }));
        await devaim.page.keyboard.press('Tab');
        await expectFocusOn(devaim, 'Refresh', () => document.activeElement?.ariaLabel?.startsWith('Refresh') === true);
        await devaim.page.keyboard.press('Shift+Tab');
        await expectFocusOn(devaim, 'the Git tree tab', () => document.activeElement?.textContent === 'Git tree');
      },
    },
    {
      name: 'Each tab names the panel it opens, and only the open tab is a Tab stop',
      steps: 'Read the roles, the ARIA links and the tab order of the tabs of the documents strip.',
      expected:
        'The **Git tree** tab controls a tab panel labelled by the tab, so a screen reader names the panel "Git tree". **Git tree** is the only tab in the Tab order.',
      isIssueTest: true,
      async run({ devaim }) {
        const strip = await devaim.page.getByRole('tablist', { name: 'Documents' }).evaluate((tablist) =>
          [...tablist.querySelectorAll('[role="tab"]')].map((tab) => {
            const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
            return {
              tab: tab.textContent,
              tabIndex: (tab as HTMLElement).tabIndex,
              panel: panel
                ? `${panel.getAttribute('role')} ${document.getElementById(panel.getAttribute('aria-labelledby') ?? '')?.textContent}`
                : null,
            };
          }),
        );
        const gitTree = strip.find((tab) => tab.tab === 'Git tree');
        if (gitTree?.panel !== 'tabpanel Git tree') throw new Error(`The Git tree tab controls ${gitTree?.panel}.`);
        const tabStops = strip.filter((tab) => tab.tabIndex === 0).map((tab) => tab.tab);
        if (tabStops.join(', ') !== 'Git tree') throw new Error(`The Tab stops of the strip are ${tabStops.join(', ')}.`);
      },
    },
    {
      name: 'A click on a tab still moves the focus into its terminal',
      steps: 'Click the **Shell** tab with the mouse.',
      expected: 'The Shell panel opens and the focus goes into the shell, so the user can type in it, as before.',
      async run({ devaim }) {
        await devaim.page.getByRole('tab', { name: 'Shell', exact: true }).click();
        await expectFocusOn(devaim, 'the shell', () =>
          Boolean(document.activeElement?.closest('.tab-panel:not([hidden]) > .terminal-panel .xterm')),
        );
      },
    },
    {
      name: 'Ctrl+Shift+Tab leaves a review session for its review',
      steps:
        'Open **Review** and click **Run** on the functional review, the first of four. With the focus in its session, press Ctrl+Shift+Tab.',
      expected:
        'The focus goes to **Session** of the functional review, the review whose session is open, with its focus ring, not to **Report** of the last review.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('tab', { name: 'Review', exact: true }).click();
        await devaim.page
          .locator('.review-row')
          .first()
          .getByRole('button', { name: /^Run(:|$)/ })
          .click();
        await devaim.page.locator('.review-row').first().getByText('Running', { exact: true }).waitFor();
        await devaim.page.locator('.review-viewer .xterm-helper-textarea').focus();
        await devaim.page.keyboard.press('Control+Shift+Tab');
        await expectFocusOn(
          devaim,
          'Session of the functional review',
          () =>
            document.activeElement?.textContent === 'Session' &&
            document.activeElement.closest('.review-row') === document.querySelector('.review-row:first-child'),
        );
        await expectFocusRing(devaim);
        await capture('5-review-session-left-for-its-session-button', devaim.page.locator('.review-panel'));
      },
    },
    {
      name: 'Ctrl+Tab still leaves a review session for the next control',
      steps: 'Move the focus back to the session and press Ctrl+Tab.',
      expected: 'The focus goes to the bar that resizes the panels, the next control, as before.',
      async run({ devaim }) {
        await devaim.page.locator('.review-viewer .xterm-helper-textarea').focus();
        await devaim.page.keyboard.press('Control+Tab');
        await expectFocusOn(
          devaim,
          'the bar between the panels',
          () => document.activeElement?.getAttribute('aria-label') === 'Resize the panels',
        );
        await expectFocusRing(devaim);
      },
    },
    {
      name: 'The help explains the arrow keys',
      steps: 'Open **Help → Getting started** and read **The window**.',
      expected: 'A line says that Tab stops on the open tab of each panel, and that the arrow keys, Home and End move between the tabs.',
      async run({ devaim, capture }) {
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Help', exact: true }).click();
        await devaim.page
          .getByRole('navigation', { name: 'Help pages' })
          .getByRole('button', { name: 'Getting started', exact: true })
          .click();
        const line = devaim.page.getByRole('listitem').filter({ hasText: 'Keyboard in the tabs' });
        const text = (await line.textContent()) ?? '';
        for (const words of ['open tab', 'arrow keys', 'Home', 'End'])
          if (!text.includes(words)) throw new Error(`The help line does not mention ${words}.`);
        await capture('6-help-explains-the-arrow-keys', line);
      },
    },
    {
      name: 'An end-to-end test covers both',
      steps: 'Read `test/e2e/terminals.e2e.test.ts` and `test/e2e/tab-strips.e2e.test.ts`.',
      expected:
        'They press Ctrl+Shift+Tab in the Agent terminal, the Shell terminal and a review session and check the tab or the review reached, and press the arrow keys, Home and End on a tab strip. The end-to-end suite below runs them.',
      isIssueTest: true,
      async run() {
        const terminalsTest = fs.readFileSync(path.join(process.cwd(), 'test', 'e2e', 'terminals.e2e.test.ts'), 'utf8');
        for (const expectation of [
          "name: 'Agent', review: null",
          "name: 'Shell', review: null",
          "name: 'Session', review: 'Functional review'",
        ])
          if (!terminalsTest.includes(expectation)) throw new Error(`The end-to-end test of the terminals has no ${expectation}.`);
        const tabStripsTest = fs.readFileSync(path.join(process.cwd(), 'test', 'e2e', 'tab-strips.e2e.test.ts'), 'utf8');
        for (const key of ["'ArrowRight'", "'ArrowLeft'", "'Home'", "'End'"])
          if (!tabStripsTest.includes(key)) throw new Error(`The end-to-end test of the tab strips has no ${key}.`);
      },
    },
  ],
};

async function openFeatureProject(devaim: DevaimSession): Promise<void> {
  await findSidebarProject(devaim, FEATURE_ISSUE_TITLE).click();
  await devaim.page.getByRole('tab', { name: 'Agent', exact: true }).click();
}

async function focusAgentTerminal(devaim: DevaimSession): Promise<void> {
  await devaim.page.locator('[id$="-panel-agent"] .xterm').getByText('Looking at the code paths that send the invitations…').waitFor();
  await devaim.page.locator(AGENT_INPUT).focus();
}

async function recordFocusPath(devaim: DevaimSession): Promise<void> {
  await devaim.page.evaluate(() => {
    const focusPath: string[] = [];
    Object.assign(window, { focusPath });
    document.addEventListener('focusin', (event) => {
      const control = event.target as Element;
      focusPath.push(control.getAttribute('aria-label') ?? control.textContent ?? '');
    });
  });
}

function readFocusPath(devaim: DevaimSession): Promise<string[]> {
  return devaim.page.evaluate(() => (window as unknown as { focusPath: string[] }).focusPath);
}

async function expectSelectedTab(devaim: DevaimSession, label: string): Promise<void> {
  const selectedTab = await devaim.page.getByRole('tablist', { name: 'Terminals' }).locator('[aria-selected="true"]').textContent();
  const isPanelShown = await devaim.page.getByRole('tabpanel', { name: label, exact: true }).isVisible();
  if (selectedTab !== label || !isPanelShown) throw new Error(`The selected tab is ${selectedTab}, and the ${label} panel is hidden.`);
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
