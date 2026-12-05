// Screenshots of Gitea's main screens for VisualCI (fork only).
// Run alone: `make test-e2e GITEA_TEST_E2E_FLAGS="--project=chromium tests/e2e/visualci-screenshots.test.ts"`.
// Saves visualci-out/screenshots/<screen>/<width>-<theme>.png.
import {env} from 'node:process';
import {mkdirSync} from 'node:fs';
import {test} from '@playwright/test';
import type {APIRequestContext, Page} from '@playwright/test';
import {apiHeaders, apiCreatePR, baseUrl, login} from './utils.ts';

const out = env.VISUALCI_OUT || 'visualci-out';
const owner = env.GITEA_TEST_E2E_USER;
const repo = 'recipes';
// Fixed dates and author keep commit hashes the same on every run.
const date = '2026-11-28T10:00:00Z';
const now = new Date('2026-12-01T09:00:00Z');
const signature = {name: 'Ada Example', email: 'ada@example.com'};

const files: Record<string, string> = {
  'README.md': '# Recipes\n\nA small collection of recipes, used to show Gitea\'s screens.\n\n## Contents\n\n- [Pancakes](pancakes.md)\n- [Tomato soup](soup.md)\n\n```go\nfunc main() {\n\tfmt.Println("hello")\n}\n```\n',
  'pancakes.md': '# Pancakes\n\n1. Mix 200 g flour, 2 eggs and 300 ml milk.\n2. Rest for 20 minutes.\n3. Cook in a hot pan.\n',
  'soup.md': '# Tomato soup\n\nRoast the tomatoes, then blend with stock.\n',
  'main.go': 'package main\n\nimport "fmt"\n\n// main prints the recipe index.\nfunc main() {\n\tfor _, r := range []string{"Pancakes", "Tomato soup"} {\n\t\tfmt.Println(r)\n\t}\n}\n',
};

async function api(request: APIRequestContext, method: 'post' | 'patch', path: string, data: unknown) {
  const res = await request[method](`${baseUrl()}/api/v1${path}`, {headers: apiHeaders(), data});
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
}

async function changeFiles(request: APIRequestContext, message: string, changes: Record<string, string>, {branch, newBranch, update}: {branch?: string; newBranch?: string; update?: boolean} = {}) {
  await api(request, 'post', `/repos/${owner}/${repo}/contents`, {
    message, branch, new_branch: newBranch, author: signature, committer: signature, dates: {author: date, committer: date},
    files: Object.entries(changes).map(([path, content]) => ({operation: update ? 'update' : 'create', path, content: Buffer.from(content).toString('base64')})),
  });
}

async function seed(request: APIRequestContext) {
  await api(request, 'post', '/user/repos', {name: repo, description: 'Family recipes', auto_init: false, default_branch: 'main'});
  await changeFiles(request, 'Add the first recipes', files, {newBranch: 'main'});
  await changeFiles(request, 'Add maple syrup', {'pancakes.md': `${files['pancakes.md']}4. Serve with maple syrup.\n`}, {branch: 'main', newBranch: 'syrup', update: true});
  for (const [name, color] of [['bug', '#ee0701'], ['enhancement', '#84b6eb']]) {
    await api(request, 'post', `/repos/${owner}/${repo}/labels`, {name, color});
  }
  const issues = [
    ['Soup is too thin', 'Use less stock: 500 ml is plenty for 1 kg of tomatoes.'],
    ['Add a gluten-free pancake option', 'Buckwheat flour works well.'],
    ['Metric and imperial units', 'Show cups next to grams.'],
  ];
  for (const [title, body] of issues) await api(request, 'post', `/repos/${owner}/${repo}/issues`, {title, body});
  await api(request, 'post', `/repos/${owner}/${repo}/issues/1/comments`, {body: 'Agreed. I\'ll update the recipe.'});
  await apiCreatePR(request, owner, repo, 'syrup', 'main', 'Serve pancakes with maple syrup');
}

async function steady(page: Page) {
  // Every relative time reads "3 days ago" against a frozen clock; no animations or caret; the footer's version and
  // page timings (they change on every commit and request) are removed, not just hidden: on a phone the footer is
  // centred, so their varying width would move "Powered by Gitea".
  await page.evaluate((iso) => {
    for (const el of document.querySelectorAll('relative-time')) el.setAttribute('datetime', iso);
  }, new Date(now.getTime() - 3 * 24 * 3600 * 1000).toISOString());
  await page.addStyleTag({content: '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; } .page-footer .left-links > span { display: none !important; }'});
  await page.waitForTimeout(200);
}

const screens: Array<[string, string]> = [
  ['repository', `/${owner}/${repo}`],
  ['file', `/${owner}/${repo}/src/branch/main/main.go`],
  ['commits', `/${owner}/${repo}/commits/branch/main`],
  ['issues', `/${owner}/${repo}/issues`],
  ['issue', `/${owner}/${repo}/issues/1`],
  ['pull-request', `/${owner}/${repo}/pulls/4`],
  ['pull-request-files', `/${owner}/${repo}/pulls/4/files`],
  ['explore', '/explore/repos'],
  ['profile', `/${owner}`],
  ['site-administration', '/-/admin/users'],
];

test('VisualCI screenshots', async ({page, request}) => {
  test.setTimeout(5 * 60 * 1000);
  await seed(request);
  await login(page);
  await page.clock.setFixedTime(now);
  for (const theme of ['light', 'dark']) {
    await api(request, 'patch', '/user/settings', {theme: `gitea-${theme}`});
    for (const width of [1440, 390]) {
      await page.setViewportSize({width, height: width > 500 ? 900 : 844});
      for (const [name, path] of screens) {
        await page.goto(path, {waitUntil: 'load'});
        await page.evaluate(() => document.fonts.ready);
        await steady(page);
        mkdirSync(`${out}/screenshots/${name}`, {recursive: true});
        await page.screenshot({path: `${out}/screenshots/${name}/${width}-${theme}.png`});
      }
    }
  }
});
