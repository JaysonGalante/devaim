import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import type { ReviewScenario } from '../review-kit.ts';

export const scenario: ReviewScenario = {
  issue: 13,
  title: 'The help pages cannot be scrolled with the keyboard',
  setup: ['devaim starts on demo data, in its usual window size, so the **Getting started** page is longer than the window.'],
  notes: [],
  launch: {},
  accessibility: { label: 'Help → Getting started', open: openGettingStarted, selector: '.island-view:not([hidden]) .settings-view' },
  cases: [
    {
      name: 'The keyboard reaches the help page as a named region',
      steps: 'Open **Help**, focus **Getting started** in the list, press Enter, then press Tab until the focus leaves the list.',
      expected:
        'Enter keeps the focus on **Getting started**. The next stop after the list is the page, a region named **Getting started**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openGettingStarted(devaim);
        await findPageButton(devaim, 'Getting started').focus();
        await devaim.page.keyboard.press('Enter');
        await expectFocusOn(devaim, 'the Getting started entry', () => document.activeElement?.textContent === 'Getting started');
        const entriesAfter = await devaim.page.evaluate(() => {
          const buttons = [...document.querySelectorAll('.island-view:not([hidden]) .settings-nav-item')];
          return buttons.length - 1 - buttons.findIndex((button) => button === document.activeElement);
        });
        for (let press = 0; press <= entriesAfter; press += 1) await devaim.page.keyboard.press('Tab');
        await expectFocusOn(devaim, 'the page region', () => {
          const element = document.activeElement;
          return (
            element?.getAttribute('role') === 'region' &&
            element.getAttribute('tabindex') === '0' &&
            element.getAttribute('aria-label') === 'Getting started'
          );
        });
        await capture('1-help-page-focused');
      },
    },
    {
      name: 'The arrow keys scroll the help page',
      steps: 'With the focus on the page, press the down arrow five times, then Page Down.',
      expected: 'The page scrolls down, and the focus stays on it.',
      isIssueTest: true,
      async run({ devaim }) {
        for (let press = 0; press < 5; press += 1) await devaim.page.keyboard.press('ArrowDown');
        await devaim.page.keyboard.press('PageDown');
        await devaim.page.waitForFunction(
          () => (document.querySelector('.island-view:not([hidden]) .settings-content')?.scrollTop ?? 0) > 0,
        );
        await expectFocusOn(devaim, 'the page region', () => document.activeElement?.getAttribute('role') === 'region');
      },
    },
    {
      name: 'Choosing a page with the keyboard keeps the focus in the list',
      steps: 'Focus **Notifications** in the list of help pages and press Enter.',
      expected: 'The focus stays on **Notifications**, the page region is named **Notifications**, and the page opens at its top.',
      async run({ devaim }) {
        await findPageButton(devaim, 'Notifications').focus();
        await devaim.page.keyboard.press('Enter');
        await devaim.page.getByRole('region', { name: 'Notifications', exact: true }).waitFor();
        await expectFocusOn(devaim, 'the Notifications entry', () => document.activeElement?.textContent === 'Notifications');
        const scrollTop = await devaim.page.evaluate(
          () => document.querySelector('.island-view:not([hidden]) .settings-content')?.scrollTop,
        );
        if (scrollTop !== 0) throw new Error(`The page opens scrolled by ${scrollTop} pixels.`);
      },
    },
    {
      name: 'The settings keep their tab order',
      steps: 'Open **Settings**, focus **Notifications** in its list, press Enter, then press Tab until the focus leaves the list.',
      expected: 'The first stop after the list is the first switch: the settings area is not a tab stop.',
      async run({ devaim }) {
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
        const sections = devaim.page.getByRole('navigation', { name: 'Settings sections' });
        await sections.getByRole('button', { name: 'Notifications' }).focus();
        await devaim.page.keyboard.press('Enter');
        for (let press = 0; press < 20; press += 1) {
          await devaim.page.keyboard.press('Tab');
          if (await devaim.page.evaluate(() => document.activeElement?.closest('.settings-content') !== null)) break;
        }
        const focusedRole = await devaim.page.evaluate(() => document.activeElement?.getAttribute('role'));
        if (focusedRole !== 'switch') throw new Error(`The first stop after the list has the role ${focusedRole}.`);
      },
    },
  ],
};

async function openGettingStarted(devaim: DevaimSession): Promise<void> {
  await devaim.page.locator('.sidebar').getByRole('button', { name: 'Help', exact: true }).click();
  await findPageButton(devaim, 'Getting started').click();
  await devaim.page.getByRole('heading', { name: 'Getting started', level: 1 }).waitFor();
}

function findPageButton(devaim: DevaimSession, label: string) {
  return devaim.page.getByRole('navigation', { name: 'Help pages' }).getByRole('button', { name: label, exact: true });
}

async function expectFocusOn(devaim: DevaimSession, target: string, isFocused: () => boolean): Promise<void> {
  if (!(await devaim.page.evaluate(isFocused))) {
    const focused = await devaim.page.evaluate(() => `${document.activeElement?.tagName}.${document.activeElement?.className}`);
    throw new Error(`The focus is on ${focused}, not on ${target}.`);
  }
}
