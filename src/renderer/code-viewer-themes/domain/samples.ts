import { filterByQuery } from '#shared/filter-by-query.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import angular from './samples/angular.diff?raw';
import aspnet from './samples/aspnet.diff?raw';
import axum from './samples/axum.diff?raw';
import cpp from './samples/cpp.diff?raw';
import csharp from './samples/csharp.diff?raw';
import css from './samples/css.diff?raw';
import django from './samples/django.diff?raw';
import docker from './samples/docker.diff?raw';
import express from './samples/express.diff?raw';
import fastapi from './samples/fastapi.diff?raw';
import flask from './samples/flask.diff?raw';
import flutter from './samples/flutter.diff?raw';
import gin from './samples/gin.diff?raw';
import go from './samples/go.diff?raw';
import html from './samples/html.diff?raw';
import java from './samples/java.diff?raw';
import json from './samples/json.diff?raw';
import kotlin from './samples/kotlin.diff?raw';
import ktor from './samples/ktor.diff?raw';
import kubernetes from './samples/kubernetes.diff?raw';
import laravel from './samples/laravel.diff?raw';
import nestjs from './samples/nestjs.diff?raw';
import nextjs from './samples/nextjs.diff?raw';
import nuxt from './samples/nuxt.diff?raw';
import php from './samples/php.diff?raw';
import python from './samples/python.diff?raw';
import qt from './samples/qt.diff?raw';
import rails from './samples/rails.diff?raw';
import react from './samples/react.diff?raw';
import ruby from './samples/ruby.diff?raw';
import rust from './samples/rust.diff?raw';
import sass from './samples/sass.diff?raw';
import shell from './samples/shell.diff?raw';
import spring from './samples/spring.diff?raw';
import sql from './samples/sql.diff?raw';
import swift from './samples/swift.diff?raw';
import symfony from './samples/symfony.diff?raw';
import terraform from './samples/terraform.diff?raw';
import typescript from './samples/typescript.diff?raw';
import vue from './samples/vue.diff?raw';

// A small change to preview a theme on, in a language or with a framework. The path tells its language.
export interface CodeSample {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  // With every line of the file.
  readonly diff: string;
}

export interface SampleGroup {
  readonly id: string;
  readonly label: Text;
  readonly samples: readonly CodeSample[];
}

export const SAMPLE_GROUPS: readonly SampleGroup[] = [
  {
    id: 'web',
    label: text('settings.codeThemes.group.web'),
    samples: [
      { id: 'typescript', name: 'TypeScript', path: 'find-theme.ts', diff: typescript },
      { id: 'react', name: 'React', path: 'ThemeList.tsx', diff: react },
      { id: 'nextjs', name: 'Next.js', path: 'page.tsx', diff: nextjs },
      { id: 'angular', name: 'Angular', path: 'theme-list.component.html', diff: angular },
      { id: 'vue', name: 'Vue', path: 'SendButton.vue', diff: vue },
      { id: 'nuxt', name: 'Nuxt', path: '[id].vue', diff: nuxt },
      { id: 'nestjs', name: 'NestJS', path: 'themes.controller.ts', diff: nestjs },
      { id: 'express', name: 'Express', path: 'server.js', diff: express },
    ],
  },
  {
    id: 'python',
    label: rawText('Python'),
    samples: [
      { id: 'python', name: 'Python', path: 'find_theme.py', diff: python },
      { id: 'fastapi', name: 'FastAPI', path: 'main.py', diff: fastapi },
      { id: 'django', name: 'Django', path: 'models.py', diff: django },
      { id: 'flask', name: 'Flask', path: 'app.py', diff: flask },
    ],
  },
  {
    id: 'jvm',
    label: text('settings.codeThemes.group.jvm'),
    samples: [
      { id: 'java', name: 'Java', path: 'Themes.java', diff: java },
      { id: 'spring', name: 'Spring Boot', path: 'ThemeController.java', diff: spring },
      { id: 'kotlin', name: 'Kotlin', path: 'Themes.kt', diff: kotlin },
      { id: 'ktor', name: 'Ktor', path: 'Routing.kt', diff: ktor },
    ],
  },
  {
    id: 'dotnet',
    label: rawText('C#'),
    samples: [
      { id: 'csharp', name: 'C#', path: 'Themes.cs', diff: csharp },
      { id: 'aspnet', name: 'ASP.NET Core', path: 'Program.cs', diff: aspnet },
    ],
  },
  {
    id: 'php',
    label: rawText('PHP'),
    samples: [
      { id: 'php', name: 'PHP', path: 'find-theme.php', diff: php },
      { id: 'laravel', name: 'Laravel', path: 'ThemeController.php', diff: laravel },
      { id: 'symfony', name: 'Symfony', path: 'ThemeController.php', diff: symfony },
    ],
  },
  {
    id: 'ruby',
    label: rawText('Ruby'),
    samples: [
      { id: 'ruby', name: 'Ruby', path: 'find_theme.rb', diff: ruby },
      { id: 'rails', name: 'Rails', path: 'themes_controller.rb', diff: rails },
    ],
  },
  {
    id: 'go',
    label: rawText('Go'),
    samples: [
      { id: 'go', name: 'Go', path: 'theme.go', diff: go },
      { id: 'gin', name: 'Gin', path: 'main.go', diff: gin },
    ],
  },
  {
    id: 'rust',
    label: rawText('Rust'),
    samples: [
      { id: 'rust', name: 'Rust', path: 'theme.rs', diff: rust },
      { id: 'axum', name: 'Axum', path: 'main.rs', diff: axum },
    ],
  },
  {
    id: 'cpp',
    label: rawText('C++'),
    samples: [
      { id: 'cpp', name: 'C++', path: 'theme.cpp', diff: cpp },
      { id: 'qt', name: 'Qt', path: 'theme-window.cpp', diff: qt },
    ],
  },
  {
    id: 'mobile',
    label: text('settings.codeThemes.group.mobile'),
    samples: [
      { id: 'swift', name: 'Swift', path: 'Theme.swift', diff: swift },
      { id: 'flutter', name: 'Flutter', path: 'theme_tile.dart', diff: flutter },
    ],
  },
  {
    id: 'infrastructure',
    label: text('settings.codeThemes.group.infrastructure'),
    samples: [
      { id: 'terraform', name: 'Terraform', path: 'main.tf', diff: terraform },
      { id: 'docker', name: 'Docker', path: 'Dockerfile', diff: docker },
      { id: 'kubernetes', name: 'Kubernetes', path: 'service.yaml', diff: kubernetes },
      { id: 'shell', name: 'Shell', path: 'build.sh', diff: shell },
    ],
  },
  {
    id: 'data',
    label: text('settings.codeThemes.group.data'),
    samples: [
      { id: 'sql', name: 'SQL', path: 'themes.sql', diff: sql },
      { id: 'json', name: 'JSON', path: 'theme.json', diff: json },
      { id: 'html', name: 'HTML', path: 'preview.html', diff: html },
      { id: 'css', name: 'CSS', path: 'preview.css', diff: css },
      { id: 'sass', name: 'Sass', path: 'preview.scss', diff: sass },
    ],
  },
];

const SAMPLES = SAMPLE_GROUPS.flatMap(({ samples }) => samples);
const FIRST_SAMPLE_ID = 'typescript';

// The first one stands for a sample that this version of devaim does not have.
export function findSample(id: string | null): CodeSample {
  const sample = SAMPLES.find((candidate) => candidate.id === id) ?? SAMPLES.find((candidate) => candidate.id === FIRST_SAMPLE_ID);
  if (!sample) throw new Error('devaim ships no sample of code.');
  return sample;
}

// The samples whose name, or the name of their group, holds the query: "python" finds its frameworks too.
export function searchSamples(query: string, render: (label: Text) => string): SampleGroup[] {
  return SAMPLE_GROUPS.map((group) => ({
    ...group,
    samples: filterByQuery(group.samples, query, ({ name }) => `${name} ${render(group.label)}`),
  })).filter(({ samples }) => samples.length > 0);
}
