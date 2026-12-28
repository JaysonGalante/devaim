import { describe, expect, it } from 'vitest';
import { findCodeLanguage, nameCodeLanguage } from './code-language.ts';

describe('the language of a file', () => {
  it.each([
    { path: 'src/main.ts', name: 'TypeScript' },
    { path: 'src/App.vue', name: 'Vue' },
    { path: 'app/[id]/page.tsx', name: 'TSX' },
    { path: 'src/theme.component.html', name: 'Angular' },
    { path: 'src/component.html', name: 'HTML' },
    { path: 'infra/main.tf', name: 'Terraform' },
    { path: 'infra/dev.tfvars', name: 'Terraform' },
    { path: 'docker/Dockerfile', name: 'Dockerfile' },
    { path: 'Gemfile', name: 'Ruby' },
    { path: 'infra/modules.hcl', name: 'Terraform' },
    { path: 'ios/AppDelegate.m', name: 'Objective-C' },
    { path: 'app.log.1', name: undefined },
    { path: 'setup.cfg', name: undefined },
    { path: 'report.xquery', name: undefined },
    { path: 'page.textile', name: undefined },
    { path: 'src.ts/LICENSE', name: undefined },
    { path: '.gitignore', name: undefined },
  ])('of $path is $name', ({ path, name }) => {
    expect([findCodeLanguage(path)?.name, nameCodeLanguage(path)]).toEqual([name, name ?? null]);
  });

  it('loads the grammar of the templates of Angular', async () => {
    const support = await findCodeLanguage('theme.component.html')?.load();

    expect(support?.language.name).toBe('angular');
  });
});
