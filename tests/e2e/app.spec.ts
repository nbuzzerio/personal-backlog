import { test, expect } from '@playwright/test';
import { appConfig } from '../../config/app';
import { readFile } from 'node:fs/promises';

test('persists records, backs up and restores, routes deep links, works offline', async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  const unexpected: string[] = [];
  page.on('request', (request) => {
    if (
      new URL(request.url()).origin !== new URL(baseURL!).origin &&
      !request.url().startsWith('blob:')
    )
      unexpected.push(request.url());
  });
  await page.goto(appConfig.basePath);
  await expect(page).toHaveTitle('Backlog');
  await expect(
    page.getByRole('heading', { name: 'Backlog', exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('desktop.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: testInfo.outputPath('mobile.png'),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole('button', { name: 'Add Project' }).click();
  await page.getByLabel('Project name').fill('Website refresh');
  await page.getByRole('button', { name: 'Create Project' }).click();
  await page.getByRole('button', { name: 'Project settings' }).click();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('Archived projects (1)')).toBeVisible();
  await page.getByRole('link', { name: 'Sample journal' }).click();
  await page.getByLabel('What did you do?').fill('Evening walk');
  await page.getByLabel('Duration in minutes').fill('25');
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(
    page.getByRole('heading', { name: 'Evening walk' }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Evening walk' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Data & backups' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON backup' }).click();
  const download = await downloading;
  const path = await download.path();
  if (!path) throw new Error('Missing downloaded backup');
  // Use a fresh browser context to restore into an empty independent database.
  const other = await context.browser()!.newContext({ baseURL });
  const restored = await other.newPage();
  await restored.goto(`${appConfig.basePath}settings`);
  await restored.getByLabel('Choose a JSON backup').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/json',
    buffer: await readFile(path),
  });
  await expect(restored.getByRole('status')).toContainText('2 added');
  await restored.getByRole('link', { name: 'Home', exact: true }).click();
  await restored.getByText('Archived projects (1)').click();
  await restored.getByRole('button', { name: 'Project settings' }).click();
  await expect(restored.getByRole('button', { name: 'Restore' })).toBeVisible();
  await restored.getByRole('link', { name: 'Sample journal' }).click();
  await expect(
    restored.getByRole('heading', { name: 'Evening walk' }),
  ).toBeVisible();
  await other.close();
  await page.goto(`${appConfig.basePath}settings`);
  await expect(
    page.getByRole('heading', { name: 'Your data, in your hands.' }),
  ).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
    )
    .toContain(`${appConfig.basePath}sw.js`);
  const scope = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).scope,
  );
  expect(new URL(scope).pathname).toBe(appConfig.basePath);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Your data, in your hands.' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Sample journal' }).click();
  await page.getByLabel('What did you do?').fill('Offline yoga');
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(
    page.getByRole('heading', { name: 'Offline yoga' }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Offline yoga' }),
  ).toBeVisible();
  expect(unexpected).toEqual([]);
});

test('deletion marker survives reload', async ({ page }) => {
  await page.goto(`${appConfig.basePath}sample`);
  await page.getByLabel('What did you do?').fill('To delete');
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(page.getByRole('heading', { name: 'To delete' })).toBeVisible();
  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Delete To delete' }).click();
  await expect(page.getByRole('heading', { name: 'To delete' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'To delete' })).toHaveCount(0);
});

test('large backups expose every numbered part for explicit download', async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto(`${appConfig.basePath}settings`);
  await expect(
    page.getByRole('heading', { name: 'Your data, in your hands.' }),
  ).toBeVisible();
  await page.evaluate(async (name) => {
    const request = indexedDB.open(name);
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction('workouts', 'readwrite');
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    const now = new Date().toISOString();
    for (let i = 0; i < 20001; i++)
      transaction.objectStore('workouts').put({
        id: crypto.randomUUID(),
        title: 'Backup capacity',
        minutes: 1,
        createdAt: now,
        updatedAt: now,
        deletedAt: i % 2 ? now : null,
        revision: 1,
      });
    await done;
    database.close();
  }, appConfig.databaseName);
  await page.getByRole('button', { name: 'Download JSON backup' }).click();
  await expect(page.getByRole('status')).toContainText('2 parts');
  let total = 0,
    deleted = 0;
  const ids = new Set<string>();
  for (let part = 1; part <= 2; part++) {
    const downloading = page.waitForEvent('download');
    await page
      .getByRole('button', { name: `Download part ${part} of 2`, exact: true })
      .click();
    const download = await downloading;
    expect(download.suggestedFilename()).toContain(`part-${part}-of-2.json`);
    const records = JSON.parse(
      await readFile((await download.path())!, 'utf8'),
    ).records;
    total += records.length;
    for (const record of records) {
      ids.add(record.id);
      if (record.deletedAt) deleted++;
    }
  }
  expect(total).toBe(20001);
  expect(ids.size).toBe(20001);
  expect(deleted).toBe(10000);
});
