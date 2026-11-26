import { test, expect, type Locator, type Page } from '@playwright/test';
import { appConfig } from '../../config/app';

const themeKey = `${appConfig.basePath}theme`;

test('preserves light colors and follows browser appearance changes', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(appConfig.basePath);

  const root = page.locator('html');
  const home = page.getByRole('link', { name: 'Home', exact: true });
  const moon = page.getByRole('button', { name: 'Switch to dark mode' });
  const sun = page.getByRole('button', { name: 'Switch to light mode' });
  await expect(root).toHaveCSS('color-scheme', 'light');
  await expect(moon).toBeVisible();
  await expect(root).toHaveCSS('background-color', 'rgb(246, 245, 239)');
  await expect(page.locator('.card')).toHaveCSS(
    'background-color',
    'rgb(255, 254, 250)',
  );
  await expect(home).toHaveCSS('color', 'rgb(23, 75, 59)');

  await page.getByRole('link', { name: 'Sample journal' }).click();
  const title = page.getByLabel('What did you do?');
  await title.fill('Evening walk');
  await expect(title).toHaveCSS('background-color', 'rgb(255, 254, 250)');
  await expect(page.getByRole('button', { name: 'Save workout' })).toHaveCSS(
    'background-color',
    'rgb(23, 75, 59)',
  );

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveCSS('color-scheme', 'dark');
  await expect(sun).toBeVisible();
  await expect(title).toHaveCSS('background-color', 'rgb(23, 34, 27)');
  await expect(title).toHaveValue('Evening walk');

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveCSS('color-scheme', 'light');
  await expect(moon).toBeVisible();
  await expect(title).toHaveCSS('background-color', 'rgb(255, 254, 250)');
  expect(
    await page.evaluate((key) => localStorage.getItem(key), themeKey),
  ).toBe(null);
});

test('switches themes with the keyboard and preserves the selection offline', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(appConfig.basePath);

  const root = page.locator('html');
  const moon = page.getByRole('button', { name: 'Switch to dark mode' });
  const sun = page.getByRole('button', { name: 'Switch to light mode' });
  await expect(moon).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(moon).toBeFocused();
  await expect(moon).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Space');
  await expect(root).toHaveCSS('background-color', 'rgb(21, 29, 24)');
  await expect(sun).toBeFocused();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), themeKey),
  ).toBe('dark');

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.keyboard.press('Enter');
  await expect(root).toHaveCSS('background-color', 'rgb(246, 245, 239)');
  await expect(moon).toBeFocused();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), themeKey),
  ).toBe('light');

  await page.getByRole('link', { name: 'Data & backups' }).click();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
    )
    .toContain(`${appConfig.basePath}sw.js`);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Restore a backup' }),
  ).toBeVisible();
  await expect(root).toHaveCSS('color-scheme', 'light');
  await expect(moon).toBeVisible();
});

test('applies a saved theme before the application bundle loads', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(
    (key) => localStorage.setItem(key, 'dark'),
    themeKey,
  );
  await page.route('**/assets/*.js', (route) => route.abort());
  await page.goto(`${appConfig.basePath}sample`);

  await expect(page.locator('#root')).toBeEmpty();
  await expect(page.locator('html')).toHaveCSS(
    'background-color',
    'rgb(21, 29, 24)',
  );
});

test.describe('touch theme toggle', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test('switches themes by touch and restores the dark preference on reload', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(appConfig.basePath);

    const header = page.getByRole('banner');
    const moon = header.getByRole('button', { name: 'Switch to dark mode' });
    const sun = header.getByRole('button', { name: 'Switch to light mode' });
    await expect(moon).toHaveCSS('width', '44px');
    await expect(moon).toHaveCSS('height', '44px');

    await page.getByRole('link', { name: 'Sample journal' }).click();
    const title = page.getByLabel('What did you do?');
    const minutes = page.getByLabel('Duration in minutes');
    await title.fill('Evening walk');
    await minutes.fill('25');
    await moon.tap();
    await expect(page.locator('.card')).toHaveCSS(
      'background-color',
      'rgb(29, 41, 33)',
    );
    await expect(title).toHaveValue('Evening walk');
    await expect(minutes).toHaveValue('25');
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Log a workout' }),
    ).toBeVisible();
    await expect(sun).toBeVisible();
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await sun.tap();
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await expect(moon).toBeVisible();
  });
});

function luminance(color: string) {
  const rgb = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  if (!rgb) throw new Error(`Expected an opaque sRGB color, got ${color}`);
  const [red, green, blue] = rgb.slice(1).map((channel) => {
    const value = Number(channel) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

async function expectContrast(
  foreground: Locator,
  background: Locator,
  {
    property = 'color',
    pseudo = '',
    backgroundPseudo = '',
    minimum = 4.5,
  } = {},
) {
  const [ink, surface] = await Promise.all([
    foreground.evaluate(
      (element, [property, pseudo]) =>
        getComputedStyle(element, pseudo).getPropertyValue(property),
      [property, pseudo],
    ),
    background.evaluate(
      (element, pseudo) => getComputedStyle(element, pseudo).backgroundColor,
      backgroundPseudo,
    ),
  ]);
  const a = luminance(ink);
  const b = luminance(surface);
  expect(
    (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
    `${foreground}${pseudo} ${property} (${ink}) against ${background}${backgroundPseudo} (${surface})`,
  ).toBeGreaterThanOrEqual(minimum);
}

async function expectFocus(control: Locator, background: Locator) {
  await expect(control).toBeFocused();
  await expect(control).toHaveCSS('outline-style', 'solid');
  await expect(control).toHaveCSS('outline-width', '3px');
  await expectContrast(control, background, {
    property: 'outline-color',
    minimum: 3,
  });
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width}px theme qualification`, () => {
    test.use({ viewport });

    for (const theme of ['light', 'dark'] as const) {
      test(`keeps ${theme} readable through Home, Sample journal and Data & backups`, async ({
        page,
      }, testInfo) => {
        const systemTheme = theme === 'light' ? 'dark' : 'light';
        await page.emulateMedia({ colorScheme: systemTheme });
        await page.goto(appConfig.basePath);

        const root = page.locator('html');
        const navigation = page.getByRole('navigation', { name: 'Main' });
        const home = navigation.getByRole('link', { name: 'Home' });
        const journal = navigation.getByRole('link', {
          name: 'Sample journal',
        });
        const settings = navigation.getByRole('link', {
          name: 'Data & backups',
        });
        const switchToTheme = page.getByRole('button', {
          name: `Switch to ${theme} mode`,
        });
        const switchBack = page.getByRole('button', {
          name: `Switch to ${systemTheme} mode`,
        });
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await expect(switchToTheme).toBeFocused();
        await page.keyboard.press('Space');
        await expect(root).toHaveCSS('color-scheme', theme);
        await expectFocus(switchBack, root);
        await expectContrast(switchBack, switchBack, { minimum: 3 });
        await expectContrast(switchBack, root, {
          property: 'border-top-color',
          minimum: 3,
        });

        const card = page.locator('.card');
        const addProject = page.getByRole('button', {
          name: 'Add Project',
        });
        await expect(
          page.getByRole('heading', { name: 'Projects', exact: true }),
        ).toBeVisible();
        await expect(home).toHaveAttribute('aria-current', 'page');
        await expectContrast(home, root, {
          property: 'border-bottom-color',
          minimum: 3,
        });
        await expectContrast(journal, root);
        await expectContrast(page.getByText('On this device'), root);
        await expectContrast(page.getByRole('contentinfo'), root);
        await expectContrast(card.locator('p'), card);
        await expectContrast(addProject, addProject);
        const controls = page.getByRole('search', {
          name: 'Projects and tasks',
        });
        const search = controls.getByRole('searchbox', { name: 'Search' });
        const statusFilter = controls.getByRole('combobox', { name: 'Status' });
        const hideDone = controls.getByRole('checkbox', { name: 'Hide Done' });
        const activeProjects = page.getByRole('button', {
          name: 'Active projects',
        });
        const archivedProjects = page.getByRole('button', {
          name: 'Archived projects (0)',
        });
        await expectContrast(search, search, { pseudo: '::placeholder' });
        await expectContrast(search, controls, {
          property: 'border-top-color',
          minimum: 3,
        });
        await expectContrast(controls.getByText('Hide Done'), controls);
        await expect(hideDone).toBeChecked();
        await expectContrast(activeProjects, activeProjects);
        await expectContrast(archivedProjects, root);
        await addProject.press('Tab');
        await expectFocus(search, controls);
        if (viewport.width < 760) {
          const filterToggle = controls.getByRole('button', {
            name: 'Filter & sort',
          });
          await expect(statusFilter).toBeHidden();
          await search.press('Tab');
          await expectFocus(filterToggle, controls);
          await filterToggle.press('Enter');
          await expect(filterToggle).toHaveAttribute('aria-expanded', 'true');
          await expectContrast(filterToggle, controls);
        }
        await hideDone.press('Tab');
        await expectFocus(statusFilter, controls);
        await expectContrast(statusFilter, statusFilter);
        await expectNoHorizontalOverflow(page);
        await page.screenshot({
          path: testInfo.outputPath('home.png'),
          fullPage: true,
        });

        await journal.click();
        await expect(journal).toHaveAttribute('aria-current', 'page');
        const title = page.getByLabel('What did you do?');
        const minutes = page.getByLabel('Duration in minutes');
        const save = page.getByRole('button', { name: 'Save workout' });
        await expect(minutes).toHaveValue('30');
        await expectContrast(page.getByText('What did you do?'), card);
        await expectContrast(title, title, { pseudo: '::placeholder' });
        await expectContrast(title, card, {
          property: 'border-top-color',
          minimum: 3,
        });
        await expectContrast(minutes, minutes);
        await expectContrast(save, save);
        await expect(
          page.getByRole('heading', { name: 'Start where you are.' }),
        ).toBeVisible();
        await expectNoHorizontalOverflow(page);

        await title.fill('Evening walk');
        await expectContrast(title, title);
        await title.press('Tab');
        await expectFocus(minutes, card);
        await minutes.fill('25');
        await page.screenshot({
          path: testInfo.outputPath('journal.png'),
          fullPage: true,
        });
        await save.hover();
        await expectContrast(save, save);
        await save.click();
        const notice = page.getByRole('status');
        await expect(notice).toHaveText('Workout saved on this device.');
        await expectContrast(notice, notice);
        const record = page.getByRole('heading', { name: 'Evening walk' });
        await expect(record).toBeVisible();
        await expectContrast(
          page.getByRole('button', { name: 'Delete Evening walk' }),
          root,
        );

        await settings.click();
        await expect(settings).toHaveAttribute('aria-current', 'page');
        await page.reload();
        await expect(root).toHaveCSS('color-scheme', theme);
        await expect(switchBack).toBeVisible();

        const download = page.getByRole('button', {
          name: 'Download JSON backup',
        });
        const backupLabel = 'Choose a JSON backup (up to 10 MiB)';
        const backup = page.getByLabel(backupLabel);
        await expect(
          page.getByRole('heading', { name: 'Restore a backup' }),
        ).toBeVisible();
        await expectContrast(
          card.getByText(/Browser storage can be cleared/),
          card,
        );
        await expectContrast(download, download);
        await expectContrast(page.getByText(backupLabel), card);
        await expectContrast(backup, backup);
        await expectContrast(backup, card, {
          property: 'border-top-color',
          minimum: 3,
        });
        await expectContrast(backup, backup, {
          pseudo: '::file-selector-button',
          backgroundPseudo: '::file-selector-button',
        });
        await expectContrast(backup, backup, {
          property: 'border-top-color',
          pseudo: '::file-selector-button',
          minimum: 3,
        });
        await download.press('Tab');
        await expectFocus(backup, card);
        await page.screenshot({
          path: testInfo.outputPath('backups.png'),
          fullPage: true,
        });

        await backup.setInputFiles({
          name: 'invalid-backup.json',
          mimeType: 'application/json',
          buffer: Buffer.from('{}'),
        });
        const alert = page.getByRole('alert');
        await expect(alert).toContainText('schemaVersion');
        await expectContrast(alert, alert);
        await expectNoHorizontalOverflow(page);

        await switchBack.click();
        await expect(root).toHaveCSS('color-scheme', systemTheme);
        await expect(switchToTheme).toBeVisible();
        await journal.click();
        await expect(record).toBeVisible();
      });
    }
  });
}
