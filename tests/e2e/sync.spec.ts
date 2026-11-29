import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type Route,
} from '@playwright/test';
import { appConfig } from '../../config/app';
import { expectNoHorizontalOverflow } from '../helpers/geometry';
import type {
  ExchangePage,
  ExchangeRequest,
  ServerSnapshot,
} from '../../src/data/sync-protocol';

const owner = '10000000-0000-4000-8000-000000000001';
const space = {
  id: '10000000-0000-4000-8000-000000000002',
  name: 'Household',
  kind: 'shared',
  archived: false,
};
const archived = {
  ...space,
  id: '10000000-0000-4000-8000-000000000003',
  name: 'Old household space',
  archived: true,
};
const password = 'qa-household-password';
const timestamp = '2026-01-20T12:00:00.000Z';

async function mockPss(context: BrowserContext) {
  let generation = 0;
  let signedIn = false;
  let inFlight = 0;
  let peakInFlight = 0;
  let restores = 0;
  let logouts = 0;
  const history: ServerSnapshot[] = [];
  const exchanges: ExchangeRequest[] = [];
  const accepted = new Map<string, string>();
  let failure: { status: number; after?: Promise<void> } | undefined;
  const cookie = () => `pss=fixture-${generation}`;
  const csrfToken = () => `fixture-csrf-${generation}`;
  const session = () => ({
    principalId: owner,
    csrfToken: csrfToken(),
    expiresAt: Date.now() + 60 * 60 * 1000,
  });
  const fail = (route: Route, status: number, code: string) =>
    route.fulfill({ status, json: { error: { code } } });

  await context.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const { pathname } = url;
    const method = request.method();
    if (pathname === '/api/v1/auth/household-login' && method === 'POST') {
      const body = request.postDataJSON();
      expect(Object.keys(body)).toEqual(['password']);
      if (body.password !== password)
        return fail(route, 401, 'INVALID_CREDENTIALS');
      signedIn = true;
      generation++;
      return route.fulfill({
        headers: {
          'Set-Cookie': cookie() + '; Path=/api/v1; HttpOnly; SameSite=Strict',
        },
        json: session(),
      });
    }
    if (pathname === '/api/v1/auth/session') restores++;
    if (!signedIn || !(await request.headerValue('cookie'))?.includes(cookie()))
      return fail(route, 401, 'UNAUTHENTICATED');
    if (
      method === 'POST' &&
      (await request.headerValue('x-csrf-token')) !== csrfToken()
    )
      return fail(route, 403, 'CSRF_REQUIRED');
    if (pathname === '/api/v1/auth/session' && method === 'GET')
      return route.fulfill({ json: session() });
    if (pathname === '/api/v1/auth/logout' && method === 'POST') {
      expect(request.postDataJSON()).toEqual({});
      signedIn = false;
      logouts++;
      return route.fulfill({
        status: 204,
        headers: { 'Set-Cookie': 'pss=; Path=/api/v1; HttpOnly; Max-Age=0' },
      });
    }
    if (pathname === '/api/v1/spaces' && method === 'GET') {
      return route.fulfill({
        json: url.searchParams.has('after')
          ? { items: [archived], hasMore: false, after: null }
          : { items: [space], hasMore: true, after: space.id },
      });
    }
    if (pathname === `/api/v1/spaces/${space.id}` && method === 'GET')
      return route.fulfill({ json: space });
    if (pathname !== '/api/v1/apps/backlog/exchange' || method !== 'POST')
      return fail(route, 404, 'NOT_FOUND');

    const body: ExchangeRequest = request.postDataJSON();
    expect(body).toMatchObject({
      protocolVersion: 1,
      appId: 'backlog',
      spaceId: space.id,
    });
    exchanges.push(body);
    inFlight++;
    peakInFlight = Math.max(peakInFlight, inFlight);
    try {
      if (failure && body.changes.length) {
        const { status, after } = failure;
        failure = undefined;
        await after;
        if (status === 401) signedIn = false;
        return await fail(
          route,
          status,
          status === 401 ? 'UNAUTHENTICATED' : 'SERVICE_UNAVAILABLE',
        );
      }
      const results = body.changes.map((operation) => {
        const serverVersion =
          accepted.get(operation.operationId) ??
          String(Number(operation.baseServerVersion) + 1);
        if (!accepted.has(operation.operationId)) {
          accepted.set(operation.operationId, serverVersion);
          history.push({
            kind: operation.kind,
            recordId: operation.recordId,
            serverVersion,
            schemaVersion: 1,
            value: operation.type === 'put' ? operation.value : null,
            people: operation.type === 'put' ? operation.people : [],
            deleted: operation.type === 'delete',
            createdAt: timestamp,
            updatedAt: timestamp,
            updatedBy: owner,
            deviceId: body.deviceId,
          });
        }
        return {
          operationId: operation.operationId,
          status: 'accepted' as const,
          serverVersion,
        };
      });
      const index = Number(body.cursor?.split(':')[1] ?? 0);
      const changes = history.slice(index, index + body.limit);
      const next = index + changes.length;
      const response: ExchangePage = {
        protocolVersion: 1,
        results,
        acceptedOperationIds: results.map((result) => result.operationId),
        conflicts: [],
        rejected: [],
        changes,
        hasMore: next < history.length,
        cursor: `fixture:${next}`,
      };
      await route.fulfill({ json: response });
    } finally {
      inFlight--;
    }
  });

  return {
    exchanges,
    get restores() {
      return restores;
    },
    get logouts() {
      return logouts;
    },
    get peakInFlight() {
      return peakInFlight;
    },
    failNextWrite(status: number, after?: Promise<void>) {
      failure = { status, after };
    },
    async rotateCookie() {
      const origin = new URL(context.pages()[0].url()).origin;
      generation++;
      await context.addCookies([
        {
          name: 'pss',
          value: `fixture-${generation}`,
          domain: new URL(origin).hostname,
          path: '/api/v1',
          httpOnly: true,
          sameSite: 'Strict',
        },
      ]);
    },
    addRemoteProject(name: string) {
      const id = crypto.randomUUID();
      history.push({
        kind: 'project',
        recordId: id,
        serverVersion: '1',
        schemaVersion: 1,
        value: {
          id,
          name,
          revision: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
          archivedAt: null,
        },
        deleted: false,
        people: [],
        createdAt: timestamp,
        updatedAt: timestamp,
        updatedBy: owner,
        deviceId: crypto.randomUUID(),
      });
    },
  };
}

const panel = (page: Page) =>
  page.getByRole('region', { name: 'Household synchronization' });
const pending = (page: Page) => panel(page).getByTestId('pending-changes');
const sync = (page: Page) =>
  panel(page).getByRole('button', { name: 'Sync', exact: true });
const synced = (page: Page) => panel(page).getByText('Synced', { exact: true });
const toggle = (page: Page) =>
  panel(page).getByRole('button', { name: 'Household sync' });
const passwordField = (page: Page) =>
  panel(page).getByLabel('Household password');

async function createProject(page: Page) {
  await page.getByRole('button', { name: 'Add Project' }).click();
  await page.getByLabel('Project name').fill('Website refresh');
  await page.getByRole('button', { name: 'Create Project' }).click();
  await expect(
    page.getByRole('button', { name: 'Website refresh', exact: true }),
  ).toBeVisible();
}

async function addTask(page: Page, title: string) {
  const project = page.getByRole('region', { name: 'Website refresh' });
  await project.getByRole('textbox', { name: 'Task title' }).fill(title);
  await project.getByRole('button', { name: 'Add task', exact: true }).click();
  await expect(project.getByText(title, { exact: true })).toBeVisible();
}

async function signIn(page: Page, secret = password) {
  await passwordField(page).fill(secret);
  await panel(page)
    .getByRole('button', { name: 'Sign in', exact: true })
    .click();
}

async function connect(page: Page) {
  const spaces = panel(page).getByLabel('Sync space');
  await spaces.selectOption({ label: 'Household (shared)' });
  await panel(page).getByRole('button', { name: 'Connect & sync' }).click();
  await expect(synced(page)).toBeVisible();
}

async function openConnectedBacklog(page: Page) {
  await page.goto(appConfig.basePath);
  await createProject(page);
  await toggle(page).click();
  await signIn(page);
  await connect(page);
}

test('household sign in requires space consent, restores the session and signs out on mobile', async ({
  page,
  context,
}) => {
  const service = await mockPss(context);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(appConfig.basePath);
  await createProject(page);
  await toggle(page).click();
  await expect(pending(page)).toHaveText('1');
  await expect(panel(page).getByText('Never')).toBeVisible();
  await signIn(page, 'qa-try-again');
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Incorrect household password. Try again.',
  );
  await expect(passwordField(page)).toHaveValue('');
  await signIn(page);
  const spaces = panel(page).getByLabel('Sync space');
  await expect(spaces.locator('option')).toHaveText([
    'Choose a space',
    'Household (shared)',
  ]);
  expect(service.exchanges).toHaveLength(0);
  await connect(page);
  await expect(pending(page)).toHaveText('0');
  await expect(panel(page).locator('time')).toHaveAttribute(
    'datetime',
    /^\d{4}-/,
  );
  await expectNoHorizontalOverflow(page);
  expect(
    (await context.cookies()).find((entry) => entry.name === 'pss')?.httpOnly,
  ).toBe(true);

  let before = service.exchanges.length;
  await page.reload();
  await expect.poll(() => service.exchanges.length).toBeGreaterThan(before);
  await expect(synced(page)).toBeVisible();
  await toggle(page).click();
  await expect(panel(page).locator('time')).toBeVisible();
  before = service.exchanges.length;
  await sync(page).click();
  await expect.poll(() => service.exchanges.length).toBeGreaterThan(before);
  await expect(synced(page)).toBeVisible();

  await panel(page).getByRole('button', { name: 'Sign out' }).click();
  await expect(panel(page).getByText('Sign in required')).toBeVisible();
  expect(service.logouts).toBe(1);
  expect((await context.cookies()).some((entry) => entry.name === 'pss')).toBe(
    false,
  );
  before = service.exchanges.length;
  await page.reload();
  await expect(panel(page).getByText('Sign in required')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Website refresh', exact: true }),
  ).toBeVisible();
  expect(service.exchanges).toHaveLength(before);
});

test('offline saves survive reload and reconnect coalesces edits while retrying the same operation', async ({
  page,
  context,
}) => {
  const service = await mockPss(context);
  await openConnectedBacklog(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(synced(page)).toBeVisible();
  await toggle(page).click();
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
    )
    .toContain('/apps/backlog/sw.js');
  const lastSuccess = await panel(page)
    .locator('time')
    .getAttribute('datetime');
  await context.setOffline(true);
  await expect(panel(page).getByText('Offline · saved locally')).toBeVisible();
  await addTask(page, 'Review offline notes');
  await expect(pending(page)).toHaveText('1');
  const first = service.exchanges.length;
  await page.reload();
  await toggle(page).click();
  await expect(
    page.getByText('Review offline notes', { exact: true }),
  ).toBeVisible();
  await expect(pending(page)).toHaveText('1');
  await expect(panel(page).locator('time')).toHaveAttribute(
    'datetime',
    lastSuccess!,
  );
  await expect(sync(page)).toBeDisabled();
  expect(service.exchanges).toHaveLength(first);

  const { promise, resolve } = Promise.withResolvers<void>();
  service.failNextWrite(503, promise);
  try {
    await context.setOffline(false);
    await expect
      .poll(
        () =>
          service.exchanges
            .slice(first)
            .find((request) => request.changes.length)?.changes.length,
      )
      .toBe(1);
    await expect(sync(page)).toBeDisabled();
    await addTask(page, 'Write retry notes');
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(pending(page)).toHaveText('2');
  } finally {
    resolve();
  }
  await expect(panel(page).getByRole('alert')).toContainText(
    'Local changes are safe',
  );
  await expect(panel(page).locator('time')).toHaveAttribute(
    'datetime',
    lastSuccess!,
  );
  await expect(pending(page)).toHaveText('0');
  await expect(synced(page)).toBeVisible();
  const attempts = service.exchanges
    .slice(first)
    .filter((request) => request.changes.length);
  expect(attempts).toHaveLength(2);
  expect(attempts[1].changes).toContainEqual(attempts[0].changes[0]);
  expect(attempts[1].changes).toHaveLength(2);
  expect(service.peakInFlight).toBe(1);
});

test('expired sessions keep pending edits and a rotated cookie recovers stale CSRF', async ({
  page,
  context,
}) => {
  const service = await mockPss(context);
  await openConnectedBacklog(page);
  const first = service.exchanges.length;
  service.failNextWrite(401);
  await addTask(page, 'Pack release checklist');
  await expect(panel(page).getByText('Sign in required')).toBeVisible();
  await expect(panel(page).getByRole('alert')).toContainText(
    'Pending changes are saved here',
  );
  await expect(pending(page)).toHaveText('1');
  await expect(sync(page)).toBeDisabled();
  await signIn(page);
  await expect(synced(page)).toBeVisible();
  const attempts = service.exchanges
    .slice(first)
    .filter((request) => request.changes.length);
  expect(attempts).toHaveLength(2);
  expect(attempts[1].changes).toEqual(attempts[0].changes);

  const restoreCount = service.restores;
  await service.rotateCookie();
  await addTask(page, 'Send release notes');
  await expect.poll(() => service.restores).toBeGreaterThan(restoreCount);
  await expect(pending(page)).toHaveText('0');
  await expect(synced(page)).toBeVisible();
});

test('returning to Backlog fetches shared changes', async ({
  page,
  context,
}) => {
  const service = await mockPss(context);
  await openConnectedBacklog(page);
  service.addRemoteProject('Remote release prep');
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await expect(
    page.getByRole('button', { name: 'Remote release prep', exact: true }),
  ).toBeVisible();
  await expect(synced(page)).toBeVisible();
});

test('hosted Backlog keeps records local until the user connects a household space', async ({
  page,
  context,
  baseURL,
}) => {
  const hostedOrigin = 'https://backlog-release.invalid';
  const service = await mockPss(context);
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== hostedOrigin) return route.abort();
    if (url.pathname.startsWith('/api/v1/')) return route.fallback();
    // Serve the production bundle under a non-loopback hostname without a
    // public request. The preview's service worker is covered separately.
    if (url.pathname.endsWith('/sw.js')) return route.abort();
    const response = await route.fetch({
      url: new URL(url.pathname, baseURL).href,
      maxRedirects: 0,
    });
    await route.fulfill({ response });
  });
  await page.goto(hostedOrigin + appConfig.basePath);
  await expect(toggle(page)).toBeVisible();
  await createProject(page);
  const title = 'Review release notes';
  await addTask(page, title);
  await page.reload();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await toggle(page).click();
  await signIn(page);
  await expect(panel(page).getByLabel('Sync space')).toBeVisible();
  expect(service.exchanges).toHaveLength(0);
  await connect(page);
  const changes = service.exchanges.flatMap((request) => request.changes);
  expect(changes).toContainEqual(
    expect.objectContaining({
      type: 'put',
      kind: 'task',
      value: expect.objectContaining({ title }),
    }),
  );
  await expect(page.getByText(title, { exact: true })).toBeVisible();
});
