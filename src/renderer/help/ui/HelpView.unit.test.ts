import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import type { Language } from '#shared/i18n/languages.ts';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { HelpView } from '../index.ts';

const PAGES: Array<{ id: string; en: string; fr: string }> = [
  { id: 'getting-started', en: 'Getting started', fr: 'Bien démarrer' },
  { id: 'projects', en: 'Projects', fr: 'Projets' },
  { id: 'overview', en: 'Overview', fr: "Vue d'ensemble" },
  { id: 'bug-investigation', en: 'Bug investigation', fr: 'Investigation de bug' },
  { id: 'dri-project', en: 'DRI project', fr: 'Projet DRI' },
  { id: 'feature-implementation', en: 'Feature implementation', fr: 'Développement de fonctionnalité' },
  { id: 'free-project', en: 'Free project', fr: 'Projet libre' },
  { id: 'quick-prompts', en: 'Quick prompts', fr: 'Questions rapides' },
  { id: 'scheduled-tasks', en: 'Scheduled tasks', fr: 'Tâches planifiées' },
  { id: 'notifications', en: 'Notifications', fr: 'Notifications' },
  { id: 'settings', en: 'Settings', fr: 'Paramètres' },
  { id: 'troubleshooting', en: 'Troubleshooting', fr: 'Dépannage' },
];

interface DrawnHelp {
  readonly host: HTMLElement;
  readonly devaim: FakeDevaim;
  // The pages the user picked, as the view reports them.
  readonly picked: string[];
}

// Mounts Help as the shell does: it keeps the page the user picks.
async function drawHelp({ section = null, language = 'en' }: { section?: string | null; language?: Language } = {}): Promise<DrawnHelp> {
  const devaim = createFakeDevaim({ openExternal: () => Promise.resolve(), openLogFolder: () => Promise.resolve() });
  const app = createScreenApp({ devaim, language });
  const picked: string[] = [];
  const buildProps = (current: string | null) => ({
    section: current,
    'onUpdate:section': (pageId: string) => {
      picked.push(pageId);
      mounted.update(buildProps(pageId));
    },
  });
  const { host, mounted } = await app.mountScreen(HelpView, buildProps(section));
  return { host, devaim, picked };
}

function readCurrentPages(): Array<string | null> {
  return screen.getAllByRole('button', { current: 'page' }).map((button) => button.textContent);
}

// The titles of the pages that show: the first heading of each.
function readPageTitles(): Array<string | null> {
  return within(screen.getByRole('region'))
    .getAllByRole('heading', { level: 1 })
    .map((heading) => heading.textContent);
}

describe('HelpView', () => {
  it('shows its title, what it is for, and the names of its pages in the navigation', async () => {
    const { host } = await drawHelp({ language: 'fr' });

    const navigation = screen.getByRole('navigation', { name: "Pages d'aide" });

    expect({
      title: screen.getAllByRole('heading', { level: 1 })[0]?.textContent,
      description: host.querySelector('header p')?.textContent,
      pages: within(navigation)
        .getAllByRole('button')
        .map((button) => button.textContent),
    }).toEqual({ title: 'Aide', description: 'Comment utiliser devaim, page par page.', pages: PAGES.map(({ fr }) => fr) });
  });

  it.each([
    { section: null, label: 'none yet' },
    { section: 'usage', label: 'one that no longer exists' },
  ])('shows its first page when the shell holds $label', async ({ section }) => {
    const { picked } = await drawHelp({ section });

    expect({ picked, current: readCurrentPages(), titles: readPageTitles() }).toEqual({
      picked: [],
      current: ['Getting started'],
      titles: ['Getting started'],
    });
  });

  it.each(
    PAGES.flatMap(({ id, en, fr }) => [
      { id, language: 'en' as const, name: en },
      { id, language: 'fr' as const, name: fr },
    ]),
  )(
    'shows the page $name the shell holds, in the language of the window ($language), in a region the keyboard can scroll',
    async ({ id, language, name }) => {
      await drawHelp({ section: id, language });

      const region = screen.getByRole('region', { name });
      // The title of Notifications is the same in both languages: the address of its image tells them apart.
      const imageUrls = within(region)
        .queryAllByRole<HTMLImageElement>('img')
        .map((image) => image.src);

      expect({
        current: readCurrentPages(),
        titles: readPageTitles(),
        tabIndex: region.tabIndex,
        imagesOfAnotherLanguage: imageUrls.filter((url) => !url.includes(`/images/${language}/`)),
      }).toEqual({
        current: [name],
        titles: [name],
        tabIndex: 0,
        imagesOfAnotherLanguage: [],
      });
    },
  );

  // The styles read these classes: the background around the page, its sheet, and the border of its images.
  it('draws the page as a sheet of paper', async () => {
    await drawHelp({ section: 'projects' });

    const article = within(screen.getByRole('region')).getByRole('article');

    expect([article.parentElement?.className, article.parentElement?.parentElement?.className]).toEqual(['doc-page', 'help-page']);
  });

  it('reports the page the user picks, and shows it alone', async () => {
    const { picked } = await drawHelp({ section: 'projects' });

    await userEvent.click(screen.getByRole('button', { name: 'Troubleshooting' }));

    expect({ picked, current: readCurrentPages(), titles: readPageTitles() }).toEqual({
      picked: ['troubleshooting'],
      current: ['Troubleshooting'],
      titles: ['Troubleshooting'],
    });
  });

  it('loads the images of a page from the help of its language', async () => {
    await drawHelp({ section: 'notifications', language: 'fr' });

    const images = screen.getAllByRole<HTMLImageElement>('img').map((image) => image.src);

    expect(images).toEqual(['http://localhost:3000/docs/help/images/fr/notifications.png']);
  });

  it('opens a web link of a page in the browser', async () => {
    const { devaim } = await drawHelp({ section: 'getting-started' });
    const [link] = screen.getAllByRole('link', { name: 'latest release' });

    if (link) await userEvent.click(link);

    expect(devaim.openExternal.mock.calls).toEqual([['https://github.com/JaysonGalante/devaim/releases/latest']]);
  });

  it.each<{ language: Language; name: string }>([
    { language: 'en', name: 'Open the log folder' },
    { language: 'fr', name: 'Ouvrir le dossier du journal' },
  ])('opens the folder of the log from any page ($language)', async ({ language, name }) => {
    const { devaim, picked } = await drawHelp({ section: 'projects', language });

    await userEvent.click(screen.getByRole('button', { name }));

    expect({ calls: devaim.openLogFolder.mock.calls, picked }).toEqual({ calls: [[]], picked: [] });
  });

  it('has no accessibility violations', async () => {
    const { host } = await drawHelp({ section: 'troubleshooting' });

    expect(await listAxeViolations(host)).toEqual([]);
  });
});
