import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ANNOTATIONS } from '../annotations.ts';
import { LANGUAGES, type Language } from './content-map.ts';
import { buildHomeData, moveTabIndex, pickRoadmapTopics } from './home-data.ts';
import { REPOSITORY_ROOT } from './paths.ts';
import { ASSET_PREFIX, GITHUB_URL, SITE_BASE } from './repository.ts';
import { parseRoadmap } from './roadmap.ts';
import { SITE_TEXTS } from './site-texts.ts';

const LOCALES = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(fs.readFileSync(path.join(REPOSITORY_ROOT, 'src', 'shared', 'i18n', 'locales', `${language}.json`), 'utf8')) as Record<
      string,
      string
    >,
  ]),
) as Record<Language, Record<string, string>>;

describe('pickRoadmapTopics', () => {
  it('picks distinct upcoming topics from roadmap phases up to the limit', () => {
    const phases = [
      {
        id: 'next',
        name: 'Next',
        title: 'Smarter loop',
        intro: '',
        rows: [
          { what: 'Background jobs', idea: '', issues: [428] },
          { what: 'Git tree topology', idea: '', issues: [375] },
          { what: 'Background jobs', idea: '', issues: [429] },
        ],
      },
      {
        id: 'later',
        name: 'Later',
        title: 'Scale',
        intro: '',
        rows: [
          { what: 'GitLab support', idea: '', issues: [342] },
          { what: 'Remote agents', idea: '', issues: [158] },
        ],
      },
    ];

    const topics = pickRoadmapTopics(phases, 3);

    assert.deepEqual(topics, ['Background jobs', 'Git tree topology', 'GitLab support']);
  });
});

describe('moveTabIndex', () => {
  it('wraps right and left arrows and jumps to Home and End', () => {
    const results = {
      right: moveTabIndex(0, 4, 'ArrowRight'),
      wrapRight: moveTabIndex(3, 4, 'ArrowRight'),
      left: moveTabIndex(2, 4, 'ArrowLeft'),
      wrapLeft: moveTabIndex(0, 4, 'ArrowLeft'),
      home: moveTabIndex(2, 4, 'Home'),
      end: moveTabIndex(1, 4, 'End'),
      ignored: moveTabIndex(1, 4, 'Enter'),
      empty: moveTabIndex(0, 0, 'ArrowRight'),
    };

    assert.deepEqual(results, {
      right: 1,
      wrapRight: 0,
      left: 1,
      wrapLeft: 3,
      home: 0,
      end: 3,
      ignored: null,
      empty: null,
    });
  });
});

describe('buildHomeData', () => {
  it('builds complete EN and FR landing data pointing to existing repository screenshots', () => {
    const roadmap = fs.readFileSync(path.join(REPOSITORY_ROOT, 'ROADMAP.md'), 'utf8');
    const phases = parseRoadmap(roadmap, ['Next', 'Later']);

    const data = buildHomeData({
      version: '0.11.0',
      siteBase: SITE_BASE,
      assetPrefix: ASSET_PREFIX,
      githubUrl: GITHUB_URL,
      locales: LOCALES,
      roadmapPhases: phases,
      firstGuidePage: { en: 'getting-started', fr: 'getting-started' },
      bugShowcaseAlt: { en: 'Bug investigation in English', fr: 'Investigation en français' },
    });

    const assetPrefix = `${SITE_BASE}${ASSET_PREFIX}/`;
    const missingAssets: string[] = [];
    const missingPages: string[] = [];
    assert.equal(data.githubUrl, GITHUB_URL);
    assert.equal(data.explorerLink, `${SITE_BASE}design-system`);
    for (const language of LANGUAGES) {
      const page = data.languages[language];
      const guidePrefix = `${SITE_BASE}${language === 'en' ? '' : `${language}/`}guide/`;
      assert.ok(page.eyebrow.includes('v0.11.0'), `${language} eyebrow should contain version`);
      assert.ok(page.headlineStart.length > 0 && page.headlineAccent.length > 0, `${language} tagline should split into two parts`);
      assert.equal(page.headlineStart + page.headlineAccent, LOCALES[language]['app.shell.tagline']);
      assert.equal(page.guideLink, `${guidePrefix}getting-started`);
      assert.equal(page.comingSoonLink, `${SITE_BASE}coming-soon`);
      assert.equal(page.tabs.length, 4, `${language} should have 4 showcase tabs`);
      assert.ok(
        page.tabs[2]?.src.includes(`/images/${language}/bug-dashboard.png`),
        `${language} bug tab should use ${language} screenshot`,
      );
      assert.ok(
        page.tabs[3]?.src.includes(`/images/${language}/dri-dashboard.png`),
        `${language} dri tab should use ${language} screenshot`,
      );
      assert.ok(page.annotatedImage.src.includes(`/images/${language}/bug-dashboard.png`));
      assert.ok(page.annotatedImage.markers in ANNOTATIONS, `${language} annotated markers should exist in ANNOTATIONS`);
      assert.equal(page.trustItems.length, 4, `${language} should have 4 trust items`);
      assert.equal(page.providers.length, 8, `${language} should list 8 providers`);
      assert.equal(page.providers.find((provider) => provider.name === 'OpenRouter')?.method, 'OAuth');
      assert.equal(page.workflows.length, 4, `${language} should list 4 workflows`);
      for (const workflow of page.workflows) {
        assert.equal(workflow.title, LOCALES[language][`domain.projectTypes.${workflow.type}.label`]);
        assert.equal(workflow.description, LOCALES[language][`domain.projectTypes.${workflow.type}.description`]);
        assert.ok(workflow.link.startsWith(guidePrefix), `${workflow.link} should start with ${guidePrefix}`);
        const slug = workflow.link.slice(guidePrefix.length);
        if (!fs.existsSync(path.join(REPOSITORY_ROOT, 'docs', 'help', language, `${slug}.md`))) {
          missingPages.push(`${language}/${slug}.md`);
        }
      }
      if (language === 'fr') {
        assert.ok(page.comingSoonBody.includes(SITE_TEXTS.fr.inEnglish));
        assert.ok(page.comingSoonCta.includes(SITE_TEXTS.fr.inEnglish));
        assert.ok(page.ctaExplorer.includes(SITE_TEXTS.fr.inEnglish));
      }
      assert.equal(page.faq.length, 4, `${language} should have 4 FAQ items`);
      assert.equal(page.readGuideLabel, SITE_TEXTS[language].readGuide);
      assert.equal(page.annotatedTitle, SITE_TEXTS[language].showcase);
      assert.ok(page.comingSoonTopics.length > 0 && page.comingSoonTopics.length <= 4, `${language} should include 1..4 roadmap topics`);
      for (const src of [...page.tabs.map((tab) => tab.src), page.overviewImage.src, page.annotatedImage.src]) {
        const rel = src.startsWith(assetPrefix) ? src.slice(assetPrefix.length) : src;
        if (!fs.existsSync(path.join(REPOSITORY_ROOT, rel))) missingAssets.push(rel);
      }
    }
    assert.deepEqual(missingAssets, []);
    assert.deepEqual(missingPages, []);
  });
});
