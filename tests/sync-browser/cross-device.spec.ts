import { devices, expect, test as base, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { appConfig } from '../../config/app';
import type {
  ExchangePage,
  ExchangeRequest,
} from '../../src/data/sync-protocol';
import type {
  RecoveryCopy,
  SyncRow,
  SyncState,
} from '../../src/data/sync-state';
import { password, spaceName, startPssFixture } from './pss-fixture';

const test = base.extend<{
  service: Awaited<ReturnType<typeof startPssFixture>>;
  phone: Page;
}>({
  async service({ request }, use) {
    const service = await startPssFixture();
    try {
      await expect(await request.get(service.origin + '/healthz')).toBeOK();
      await use(service);
    } finally {
      await service.close();
    }
  },
  async phone({ browser }, use) {
    const context = await browser.newContext({
      ...devices['Pixel 7'],
    });
    try {
      await use(await context.newPage());
    } finally {
      await context.close();
    }
  },
});

const projectName = 'Website refresh';
const exchangePath = '/api/v1/apps/backlog/exchange';
const home = (origin: string) => origin + appConfig.basePath;
const panel = (page: Page) =>
  page.getByRole('region', { name: 'Household synchronization' });
const disclosure = (page: Page) =>
  panel(page).getByRole('button', { name: 'Household sync' });
const pending = (page: Page) => panel(page).getByTestId('pending-changes');
const sync = (page: Page) =>
  panel(page).getByRole('button', { name: 'Sync', exact: true });
const synced = (page: Page) => panel(page).getByText('Synced', { exact: true });
const project = (page: Page, name = projectName) =>
  page.getByRole('region', { name, exact: true });
const task = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true });

async function createProject(page: Page, name = projectName) {
  await page.getByRole('button', { name: 'Add Project' }).click();
  await page.getByLabel('Project name').fill(name);
  await page.getByRole('button', { name: 'Create Project' }).click();
  await expect(project(page, name)).toBeVisible();
}

async function addTask(page: Page, title: string, name = projectName) {
  const area = project(page, name);
  await area.getByRole('textbox', { name: 'Task title' }).fill(title);
  await area.getByRole('button', { name: 'Add task', exact: true }).click();
  await expect(
    area.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
}

async function editTask(page: Page, before: string, after: string) {
  const row = page.getByRole('listitem').filter({ has: task(page, before) });
  await row.getByRole('button', { name: `Edit ${before}` }).click();
  await row.getByRole('textbox', { name: 'Task title' }).fill(after);
  await row.getByRole('button', { name: 'Save task' }).click();
  await expect(task(page, after)).toBeVisible();
}

async function openPanel(page: Page) {
  if ((await disclosure(page).getAttribute('aria-expanded')) === 'false')
    await disclosure(page).click();
}

async function signIn(page: Page) {
  await openPanel(page);
  await panel(page).getByLabel('Household password').fill(password);
  await panel(page)
    .getByRole('button', { name: 'Sign in', exact: true })
    .click();
}

async function connect(page: Page) {
  await panel(page)
    .getByLabel('Sync space')
    .selectOption({ label: `${spaceName} (shared)` });
  await panel(page).getByRole('button', { name: 'Connect & sync' }).click();
  await expect(synced(page)).toBeVisible();
  await expect(pending(page)).toHaveText('0');
}

async function receive(page: Page) {
  const response = page.waitForResponse(
    (response) => response.url().endsWith(exchangePath) && response.ok(),
  );
  await sync(page).click();
  await response;
  await expect(synced(page)).toBeVisible();
}

async function controlledByPwa(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await navigator.serviceWorker.getRegistration())?.active?.state,
      ),
    )
    .toBe('activated');
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))))
    await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
    )
    .toContain(`${appConfig.basePath}sw.js`);
}

async function rows<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    async ({ name, store }) => {
      const open = indexedDB.open(name);
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const query = db.transaction(store).objectStore(store).getAll();
        return await new Promise((resolve, reject) => {
          query.onsuccess = () => resolve(query.result);
          query.onerror = () => reject(query.error);
        });
      } finally {
        db.close();
      }
    },
    { name: appConfig.databaseName, store },
  );
}

test('PC and phone preserve local records through a PWA update and first sync, then exchange project and task changes', async ({
  page: pc,
  phone,
  service,
}, info) => {
  await service.servePreviousRelease();
  await pc.goto(home(service.origin));
  await createProject(pc);
  await addTask(pc, 'Review header');
  await controlledByPwa(pc);
  const idbVersion = () =>
    pc.evaluate(
      async (name) =>
        (await indexedDB.databases()).find((db) => db.name === name)?.version,
      appConfig.databaseName,
    );
  expect(await idbVersion()).toBe(40);

  service.serveCandidate();
  await pc.evaluate(async () =>
    (await navigator.serviceWorker.ready).update().then(() => undefined),
  );
  await pc.getByRole('button', { name: 'Reload to update' }).click();
  await expect(disclosure(pc)).toBeVisible();
  await expect(task(pc, 'Review header')).toBeVisible();
  expect(await idbVersion()).toBe(50);

  await phone.goto(home(service.origin));
  await expect(project(phone)).toHaveCount(0);
  await createProject(phone, 'Phone notes');
  await addTask(phone, 'Check narrow layout', 'Phone notes');
  await expect(project(pc, 'Phone notes')).toHaveCount(0);

  const exchangesBeforeConsent: string[] = [];
  const trackExchange = (url: string) => {
    if (url.endsWith(exchangePath)) exchangesBeforeConsent.push(url);
  };
  pc.on('request', (request) => trackExchange(request.url()));
  await signIn(pc);
  await expect(
    panel(pc).getByLabel('Sync space').locator('option'),
  ).toContainText([spaceName]);
  expect(exchangesBeforeConsent).toHaveLength(0);
  const session = await pc.request.get(service.origin + '/api/v1/auth/session');
  await expect(session).toBeOK();
  await expect(
    await pc.request.get(service.origin + '/api/v1/readyz'),
  ).toBeOK();
  const missing = await pc.request.post(service.origin + exchangePath, {
    headers: {
      Origin: service.origin,
      'X-CSRF-Token': (await session.json()).csrfToken,
    },
    data: {
      protocolVersion: 1,
      appId: 'backlog',
      deviceId: randomUUID(),
      spaceId: service.spaceId,
      cursor: null,
      changes: [],
    },
  });
  expect(missing.status()).toBe(404);
  expect(await missing.json()).toMatchObject({
    error: { code: 'APP_NOT_FOUND' },
  });
  service.enrollBacklog();
  await connect(pc);
  await signIn(phone);
  await connect(phone);
  await expect(task(phone, 'Review header')).toBeVisible();
  await expect(task(phone, 'Check narrow layout')).toBeVisible();
  await receive(pc);
  await expect(task(pc, 'Check narrow layout')).toBeVisible();

  const [pcBinding] = await rows<SyncState>(pc, 'syncState');
  const [phoneBinding] = await rows<SyncState>(phone, 'syncState');
  expect(pcBinding.spaceId).toBe(service.spaceId);
  expect(phoneBinding.spaceId).toBe(service.spaceId);
  expect(pcBinding.deviceId).not.toBe(phoneBinding.deviceId);
  for (const [device, localName] of [
    [pc, projectName],
    [phone, 'Phone notes'],
  ] as const) {
    const cookie = (await device.context().cookies()).find(
      ({ name }) => name === 'pss',
    );
    expect(cookie).toMatchObject({
      httpOnly: true,
      sameSite: 'Strict',
      path: '/api/v1',
    });
    const [recovery] = await rows<RecoveryCopy>(device, 'syncRecovery');
    expect(recovery.backupParts.map((part) => JSON.parse(part))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          appId: 'backlog',
          projects: [expect.objectContaining({ name: localName })],
        }),
      ]),
    );
    expect(
      await device.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }

  await addTask(pc, 'QA phone handoff');
  await expect(synced(pc)).toBeVisible();
  await receive(phone);
  await expect(task(phone, 'QA phone handoff')).toBeVisible();
  await editTask(phone, 'QA phone handoff', 'QA phone handoff reviewed');
  await expect(synced(phone)).toBeVisible();
  await receive(pc);
  await expect(task(pc, 'QA phone handoff reviewed')).toBeVisible();
  for (const [device, label] of [
    [pc, 'pc'],
    [phone, 'phone'],
  ] as const) {
    await device.screenshot({
      path: info.outputPath(`${label}-sync.png`),
      fullPage: true,
    });
  }

  await project(phone)
    .getByRole('button', { name: 'Project settings' })
    .click();
  await project(phone).getByRole('button', { name: 'Rename' }).click();
  await project(phone).getByLabel('Project name').fill('Website launch');
  await project(phone).getByRole('button', { name: 'Save Name' }).click();
  await expect(project(phone, 'Website launch')).toBeVisible();
  await expect(synced(phone)).toBeVisible();
  await receive(pc);
  const renamed = project(pc, 'Website launch');
  await expect(renamed).toBeVisible();
  await renamed.getByRole('button', { name: 'Project settings' }).click();
  await renamed.getByRole('button', { name: 'Archive', exact: true }).click();
  const archives = (device: Page) =>
    device.getByRole('button', { name: 'Archived projects (1)' });
  await expect(archives(pc)).toBeVisible();
  await expect(synced(pc)).toBeVisible();
  await receive(phone);
  await expect(archives(phone)).toBeVisible();
  await expect(project(phone, 'Website launch')).toHaveCount(0);
  await archives(phone).click();
  await expect(task(phone, 'QA phone handoff reviewed')).toBeVisible();
  const archived = project(phone, 'Website launch');
  await archived.getByRole('button', { name: 'Project settings' }).click();
  await archived.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(archives(phone)).toHaveCount(0);
  await expect(synced(phone)).toBeVisible();
  await phone.getByRole('button', { name: 'Active projects' }).click();
  await receive(pc);
  await expect(renamed).toBeVisible();
  const [{ recordId }] = (await rows<SyncRow>(phone, 'syncRows')).filter(
    ({ remote }) =>
      remote?.value &&
      'title' in remote.value &&
      remote.value.title === 'QA phone handoff reviewed',
  );
  phone.once('dialog', (dialog) => void dialog.accept());
  await phone
    .getByRole('button', { name: 'Delete QA phone handoff reviewed' })
    .click();
  await expect(task(phone, 'QA phone handoff reviewed')).toHaveCount(0);
  await expect(synced(phone)).toBeVisible();
  await receive(pc);
  await expect(task(pc, 'QA phone handoff reviewed')).toHaveCount(0);
  expect(service.recordHistory(recordId).slice(-2)).toMatchObject([
    { deleted: false, value: { deletedAt: expect.any(String) } },
    { deleted: true, value: null },
  ]);
});

test('offline changes survive reload and concurrent edits preserve both copies for review', async ({
  page: pc,
  phone,
  service,
}) => {
  service.enrollBacklog();
  await pc.goto(home(service.origin));
  await createProject(pc);
  await addTask(pc, 'Review release notes');
  await signIn(pc);
  await connect(pc);
  await phone.goto(home(service.origin));
  await signIn(phone);
  await connect(phone);
  await expect(task(phone, 'Review release notes')).toBeVisible();
  await controlledByPwa(phone);

  await pc.context().setOffline(true);
  await phone.context().setOffline(true);
  await editTask(pc, 'Review release notes', 'PC release notes');
  await editTask(phone, 'Review release notes', 'Phone release notes');
  await addTask(phone, 'Review offline notes');
  await expect(pending(phone)).toHaveText('2');
  await phone.reload();
  await openPanel(phone);
  await expect(panel(phone).getByText('Offline · saved locally')).toBeVisible();
  await expect(task(phone, 'Phone release notes')).toBeVisible();
  await expect(task(phone, 'Review offline notes')).toBeVisible();
  await expect(pending(phone)).toHaveText('2');

  await pc.context().setOffline(false);
  await expect(task(pc, 'PC release notes')).toBeVisible();
  await expect(synced(pc)).toBeVisible();
  const conflictResponse = phone.waitForResponse(
    async (response) =>
      response.url().endsWith(exchangePath) &&
      response.ok() &&
      ((await response.json()) as ExchangePage).conflicts.length > 0,
  );
  await phone.context().setOffline(false);
  const conflict: ExchangePage = await (await conflictResponse).json();
  expect(conflict.conflicts).toMatchObject([
    {
      code: 'VERSION_CONFLICT',
      current: { value: { title: 'PC release notes' } },
    },
  ]);
  await expect(panel(phone).getByText('Needs attention')).toBeVisible();
  await expect(panel(phone).getByText(/1 record needs review/)).toBeVisible();
  await expect(pending(phone)).toHaveText('1');
  await expect(task(phone, 'Phone release notes')).toBeVisible();
  const phoneRows = await rows<SyncRow>(phone, 'syncRows');
  expect(phoneRows.find((row) => row.conflict)).toMatchObject({
    dirty: 1,
    remote: { value: { title: 'PC release notes' } },
  });
  await receive(pc);
  await expect(task(pc, 'Review offline notes')).toBeVisible();
  await expect(task(pc, 'PC release notes')).toBeVisible();
  await expect(task(pc, 'Phone release notes')).toHaveCount(0);
});

test('the same operation survives an interrupted write and lost reply, and sign-in resumes an expired session', async ({
  page: pc,
  phone,
  service,
}) => {
  service.enrollBacklog();
  await pc.goto(home(service.origin));
  await createProject(pc);
  await signIn(pc);
  await connect(pc);
  await phone.goto(home(service.origin));
  await signIn(phone);
  await connect(phone);

  const attempts: ExchangeRequest['changes'][] = [];
  let receipt: ExchangePage | undefined;
  const historyBeforeSend: unknown[][] = [];
  await pc.context().route('**' + exchangePath, async (route) => {
    const { changes }: ExchangeRequest = route.request().postDataJSON();
    if (!changes.length) return route.continue();
    attempts.push(changes);
    if (attempts.length === 1) {
      historyBeforeSend.push(service.recordHistory(changes[0].recordId));
      return route.abort('connectionreset');
    }
    if (attempts.length === 2) {
      const committed = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
      receipt = await committed.json();
      return route.abort('connectionreset');
    }
    return route.continue();
  });
  await addTask(pc, 'Retry release checklist');
  await expect(panel(pc).getByRole('alert')).toContainText(
    'Local changes are safe',
  );
  await expect(pending(pc)).toHaveText('1');
  await expect(synced(pc)).toBeVisible({ timeout: 10_000 });
  expect(attempts).toHaveLength(3);
  expect(attempts[1]).toEqual(attempts[0]);
  expect(attempts[2]).toEqual(attempts[0]);
  expect(historyBeforeSend).toEqual([[]]);
  const [operation] = attempts[0];
  expect(receipt?.acceptedOperationIds).toEqual([operation.operationId]);
  expect(service.recordHistory(operation.recordId)).toMatchObject([
    { serverVersion: '1', value: { title: 'Retry release checklist' } },
  ]);
  await receive(phone);
  await expect(task(phone, 'Retry release checklist')).toHaveCount(1);

  const cookie = (await phone.context().cookies()).find(
    ({ name }) => name === 'pss',
  );
  expect(service.expireSession(cookie!.value)).toBe(1);
  const expiredResponse = phone.waitForResponse(
    (response) =>
      response.url().startsWith(service.origin + '/api/v1/') &&
      response.status() === 401,
  );
  await addTask(phone, 'Save after session expiry');
  expect(await (await expiredResponse).json()).toMatchObject({
    error: { code: 'UNAUTHENTICATED' },
  });
  await expect(panel(phone).getByText('Sign in required')).toBeVisible();
  await expect(pending(phone)).toHaveText('1');
  await expect(sync(phone)).toBeDisabled();
  await receive(pc);
  await expect(task(pc, 'Save after session expiry')).toHaveCount(0);
  await signIn(phone);
  await expect(synced(phone)).toBeVisible();
  await expect(pending(phone)).toHaveText('0');
  await receive(pc);
  await expect(task(pc, 'Save after session expiry')).toBeVisible();
});
