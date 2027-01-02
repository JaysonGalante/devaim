<!-- The product landing page for devaim (EN and FR): compact hero with primary Download CTA, interactive tabbed
showcase, trust bar, Overview + BYO providers bento, structured workflows with the annotated bug dashboard, live
Coming soon roadmap banner, developer FAQ, and bottom CTA. Data comes from .generated/home.json. -->
<script setup lang="ts">
import { useData } from 'vitepress';
import { computed, ref, useId } from 'vue';
import rawData from '../../../.generated/home.json';
import type { Language } from '../../../scripts/content-map.ts';
import { type HomeData, moveTabIndex } from '../../../scripts/home-data.ts';
import DocImage from './DocImage.vue';

const data = rawData as HomeData;
const { lang } = useData();
const language = computed<Language>(() => (lang.value.startsWith('fr') ? 'fr' : 'en'));
const content = computed(() => data.languages[language.value]);

const id = useId();
const activeTabIndex = ref(0);
const tabElements = new Map<string, HTMLButtonElement>();

function registerTabButton(tabId: string, element: unknown): void {
  if (element instanceof HTMLButtonElement) tabElements.set(tabId, element);
  else tabElements.delete(tabId);
}

function selectTab(index: number): void {
  activeTabIndex.value = index;
}

function handleTabKeydown(event: KeyboardEvent, index: number): void {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const next = moveTabIndex(index, content.value.tabs.length, event.key);
  if (next === null) return;
  event.preventDefault();
  activeTabIndex.value = next;
  const nextTab = content.value.tabs[next];
  if (nextTab !== undefined) tabElements.get(nextTab.id)?.focus();
}
</script>

<template>
  <main class="home-landing">
    <section class="home-hero">
      <div class="home-container home-hero__inner">
        <p class="home-eyebrow">
          <span class="home-eyebrow__dot" aria-hidden="true" />
          {{ content.eyebrow }}
        </p>
        <h1 class="home-hero__title">
          {{ content.headlineStart }}<span class="home-hero__accent">{{ content.headlineAccent }}</span>
        </h1>
        <p class="home-hero__lead">{{ content.lead }}</p>
        <div class="home-actions">
          <a class="VPButton brand" :href="data.downloadUrl">{{ content.downloadLabel }}</a>
          <a class="VPButton alt" :href="content.guideLink">{{ content.guideLabel }}</a>
          <a class="VPButton alt" :href="data.githubUrl">{{ content.githubLabel }}</a>
        </div>
        <ul class="home-meta">
          <li v-for="item in content.meta" :key="item">{{ item }}</li>
        </ul>
      </div>
    </section>

    <div class="home-container home-showcase-section">
      <div class="home-tabs-bar">
        <div class="home-tabs" role="tablist" :aria-label="content.showcaseLabel">
          <button
            v-for="(tab, index) in content.tabs"
            :id="`${id}-tab-${tab.id}`"
            :key="tab.id"
            :ref="(element) => registerTabButton(tab.id, element)"
            type="button"
            role="tab"
            class="home-tab"
            :class="{ 'home-tab--active': activeTabIndex === index }"
            :aria-selected="activeTabIndex === index"
            :aria-controls="`${id}-panel-${tab.id}`"
            :tabindex="activeTabIndex === index ? 0 : -1"
            @click="selectTab(index)"
            @keydown="handleTabKeydown($event, index)"
          >
            {{ tab.label }}
          </button>
        </div>
      </div>
      <div
        v-for="(tab, index) in content.tabs"
        :id="`${id}-panel-${tab.id}`"
        :key="tab.id"
        class="home-window-frame"
        role="tabpanel"
        :aria-labelledby="`${id}-tab-${tab.id}`"
        :hidden="activeTabIndex !== index"
      >
        <DocImage :src="tab.src" :alt="tab.alt" :eager="index === 0" />
      </div>

      <ul class="home-trust-bar">
        <li v-for="item in content.trustItems" :key="item.title" class="home-trust-item">
          <strong>{{ item.title }}</strong>
          <span>{{ item.detail }}</span>
        </li>
      </ul>
    </div>

    <div class="home-container home-bento">
      <section class="home-card" :aria-labelledby="`${id}-overview`">
        <p class="home-kicker">{{ content.overviewKicker }}</p>
        <h2 :id="`${id}-overview`" class="home-card__title">{{ content.overviewTitle }}</h2>
        <p class="home-card__body">{{ content.overviewBody }}</p>
        <div class="home-card__media">
          <DocImage :src="content.overviewImage.src" :alt="content.overviewImage.alt" />
        </div>
      </section>

      <section class="home-card" :aria-labelledby="`${id}-providers`">
        <p class="home-kicker">{{ content.providersKicker }}</p>
        <h2 :id="`${id}-providers`" class="home-card__title">{{ content.providersTitle }}</h2>
        <p class="home-card__body">{{ content.providersBody }}</p>
        <ul class="home-providers">
          <li v-for="provider in content.providers" :key="provider.name" class="home-provider">
            <span>{{ provider.name }}</span>
            <span class="home-provider__method">{{ provider.method }}</span>
          </li>
        </ul>
        <div class="home-keychain">
          <h3 class="home-keychain__title">{{ content.keychainTitle }}</h3>
          <p class="home-keychain__body">{{ content.keychainBody }}</p>
        </div>
      </section>
    </div>

    <section class="home-container home-section" :aria-labelledby="`${id}-workflows`">
      <div class="home-section-head">
        <p class="home-kicker">{{ content.workflowsKicker }}</p>
        <h2 :id="`${id}-workflows`" class="home-section-title">{{ content.workflowsTitle }}</h2>
        <p class="home-section-sub">{{ content.workflowsSub }}</p>
      </div>
      <ul class="home-workflows">
        <li v-for="workflow in content.workflows" :key="workflow.type" class="home-workflow">
          <div class="home-workflow__head">
            <svg :class="`project-type project-type--${workflow.type}`" width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="10" r="7" />
            </svg>
            <h3 class="home-workflow__title">{{ workflow.title }}</h3>
          </div>
          <p class="home-workflow__body">{{ workflow.description }}</p>
          <a class="home-workflow__link" :href="workflow.link" :aria-label="`${content.readGuideLabel} — ${workflow.title}`">
            {{ content.readGuideLabel }} <span aria-hidden="true">→</span>
          </a>
        </li>
      </ul>

      <div class="home-annotated">
        <h3 class="home-annotated__title">{{ content.annotatedTitle }}</h3>
        <DocImage :src="content.annotatedImage.src" :alt="content.annotatedImage.alt" :markers="content.annotatedImage.markers" />
      </div>
    </section>

    <section class="home-container home-section" :aria-labelledby="`${id}-coming-soon`">
      <div class="home-coming-soon">
        <div class="home-coming-soon__copy">
          <h2 :id="`${id}-coming-soon`" class="home-coming-soon__title">{{ content.comingSoonTitle }}</h2>
          <p class="home-coming-soon__body">{{ content.comingSoonBody }}</p>
          <ul v-if="content.comingSoonTopics.length > 0" class="home-topics" :lang="language === 'fr' ? 'en' : undefined">
            <li v-for="topic in content.comingSoonTopics" :key="topic" class="home-topic">{{ topic }}</li>
          </ul>
        </div>
        <a class="VPButton alt" :href="content.comingSoonLink">{{ content.comingSoonCta }}</a>
      </div>
    </section>

    <section class="home-container home-section" :aria-labelledby="`${id}-faq`">
      <div class="home-section-head">
        <p class="home-kicker">{{ content.faqKicker }}</p>
        <h2 :id="`${id}-faq`" class="home-section-title">{{ content.faqTitle }}</h2>
      </div>
      <ul class="home-faq">
        <li v-for="item in content.faq" :key="item.question" class="home-faq__item">
          <h3 class="home-faq__question">{{ item.question }}</h3>
          <p class="home-faq__answer">{{ item.answer }}</p>
        </li>
      </ul>
    </section>

    <section class="home-container home-section" :aria-labelledby="`${id}-cta`">
      <div class="home-cta">
        <h2 :id="`${id}-cta`" class="home-cta__title">{{ content.ctaTitle }}</h2>
        <p class="home-cta__body">{{ content.ctaBody }}</p>
        <div class="home-actions">
          <a class="VPButton brand" :href="data.downloadUrl">{{ content.ctaDownload }}</a>
          <a class="VPButton alt" :href="content.guideLink">{{ content.ctaGuide }}</a>
          <a class="VPButton alt" :href="data.explorerLink">{{ content.ctaExplorer }}</a>
        </div>
      </div>
    </section>
  </main>
</template>
