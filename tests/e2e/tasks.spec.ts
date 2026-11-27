import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { appConfig } from '../../config/app';

async function createProject(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add Project' }).click();
  await page.getByLabel('Project name').fill(name);
  await page.getByRole('button', { name: 'Create Project' }).click();
  const project = page.getByRole('region', { name, exact: true });
  await expect(project).toBeVisible();
  return project;
}

async function expectQuickEntryRow(
  title: Locator,
  addTask: Locator,
  details: Locator,
  viewportWidth: number,
) {
  // Font metrics can move the row below the fold.
  await title.scrollIntoViewIfNeeded();
  const boxes = await Promise.all(
    [title, addTask, details].map(async (control) => {
      await expect(control).toBeInViewport({ ratio: 1 });
      const box = await control.boundingBox();
      if (!box) throw new Error(`Missing quick-entry control box: ${control}`);
      return box;
    }),
  );
  const [inputBox, addBox, detailsBox] = boxes;

  // Center alignment accommodates different control heights and subpixel rounding.
  const centers = boxes.map(({ y, height }) => y + height / 2);
  expect(
    Math.max(...centers) - Math.min(...centers),
    'Quick-entry controls should share a row within 1 CSS pixel',
  ).toBeLessThanOrEqual(1);
  expect(inputBox.x + inputBox.width).toBeLessThan(addBox.x);
  expect(addBox.x + addBox.width).toBeLessThan(detailsBox.x);
  for (const box of boxes) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(
    await title.page().evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(viewportWidth);
}

test.describe('task capture by touch', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 320, height: 780 },
  });

  const longProjectName =
    'International customer support dashboard rollout and MobileReleaseReadinessChecklist';

  for (const { width, projectName } of [
    { width: 320, projectName: 'Website refresh' },
    { width: 360, projectName: longProjectName },
    { width: 390, projectName: longProjectName },
  ]) {
    test(`keeps quick entry on one row at ${width}px with default and fallback fonts`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 780 });
      await page.goto(appConfig.basePath);
      const project = await createProject(page, projectName);
      const title = project.getByRole('textbox', { name: 'Task title' });
      const addTask = project.getByRole('button', {
        name: 'Add task',
        exact: true,
      });
      const details = project.getByRole('button', {
        name: 'Details',
        exact: true,
      });

      await test.step('Check the default font', () =>
        expectQuickEntryRow(title, addTask, details, width));
      await test.step('Check fractional alignment on the same row', async () => {
        const style = await page.addStyleTag({
          content: '.task-capture input { transform: translateY(0.75px); }',
        });
        await expectQuickEntryRow(title, addTask, details, width);
        await style.evaluate((node) => node.parentNode?.removeChild(node));
      });
      await test.step('Check a wider fallback font', async () => {
        // Force alternate metrics without relying on installed system fonts.
        await page.addStyleTag({
          content: `
            :root { --font-sans: "Backlog Missing Test Font", monospace; }
            .task-capture button { letter-spacing: 0.15em; }
          `,
        });
        await expect(addTask).toHaveCSS('font-family', /, monospace$/);
        await expectQuickEntryRow(title, addTask, details, width);

        await title.tap();
        await expect(title).toBeFocused();
        await title.fill('Check mobile capture');
        await addTask.tap();
        await expect(project.getByRole('listitem')).toContainText(
          'Check mobile capture',
        );
        await expect(title).toHaveValue('');
      });
    });
  }

  test('captures, completes, edits, moves, archives and deletes tasks under their projects', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(appConfig.basePath);
    const website = await createProject(page, 'Website refresh');
    const release = await createProject(page, 'Release prep');
    const quickTitle = website.getByLabel('Task title', { exact: true });
    const addTask = website.getByRole('button', {
      name: 'Add task',
      exact: true,
    });
    const details = website.getByRole('button', {
      name: 'Details',
      exact: true,
    });
    const hideDone = page.getByRole('checkbox', { name: 'Hide Done' });
    await expect(hideDone).toBeChecked();
    await expect(addTask).toHaveCSS('min-height', '44px');
    await expect(quickTitle).toHaveCSS('font-size', '16px');
    await expectQuickEntryRow(quickTitle, addTask, details, 320);
    await expect(website.getByRole('button', { name: 'Rename' })).toBeHidden();
    await expect(website.getByLabel('Description')).toBeHidden();
    await quickTitle.fill('   ');
    await addTask.tap();
    await expect(website.getByRole('listitem')).toHaveCount(0);
    await quickTitle.fill('Review header');
    await quickTitle.press('Enter');
    const quick = website
      .getByRole('listitem')
      .filter({ hasText: 'Review header' });
    await expect(quick).toContainText('Feature · Medium · To Do');
    await expect(quickTitle).toBeFocused();
    await expect(quickTitle).toHaveValue('');

    await quickTitle.fill('Fix header');
    await details.tap();
    await website
      .getByLabel('Description')
      .fill('Menu wraps.\nCheck narrow screens.');
    await website.getByLabel('Type').selectOption('Bug');
    await website.getByLabel('Priority').selectOption('High');
    await website.getByLabel('Status').selectOption('In Progress');
    await details.tap();
    await expect(website.getByLabel('Description')).toBeHidden();
    await addTask.tap();
    const bug = website.getByRole('listitem').filter({ hasText: 'Fix header' });
    await expect(bug).toContainText('Bug · High · In Progress');
    await expect(bug.getByText('Menu wraps. Check narrow screens.')).toHaveCSS(
      'white-space',
      'pre-wrap',
    );
    await page.screenshot({
      path: testInfo.outputPath('mobile-task-capture.png'),
      fullPage: true,
    });
    await expect(release.getByRole('listitem')).toHaveCount(0);
    const done = quick.getByRole('checkbox', { name: 'Done: Review header' });
    await done.tap();
    await expect(quick).toHaveCount(0);
    await expect(
      website.getByRole('button', { name: 'Website refresh' }),
    ).toBeFocused();
    await hideDone.uncheck();
    await expect(done).toBeChecked();
    await expect(quick).toContainText('Feature · Medium · Done');
    await page.reload();
    await expect(hideDone).not.toBeChecked();
    await expect(done).toBeChecked();

    await bug.getByRole('button', { name: 'Edit Fix header' }).tap();
    await bug.getByLabel('Task title').fill('Fix mobile header');
    await bug.getByLabel('Priority').selectOption('Low');
    await bug.getByLabel('Status').selectOption('To Do');
    await bug
      .getByRole('combobox', { name: 'Project', exact: true })
      .selectOption({ label: 'Release prep' });
    await bug.getByRole('button', { name: 'Save task' }).tap();
    const moved = release
      .getByRole('listitem')
      .filter({ hasText: 'Fix mobile header' });
    await expect(moved).toContainText('Bug · Low · To Do');
    await expect(website.getByRole('listitem')).toHaveCount(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    const filters = page.getByRole('button', { name: 'Filter & sort' });
    await filters.tap();
    const controls = page.getByRole('search', { name: 'Projects and tasks' });
    await controls.getByRole('combobox', { name: 'Type' }).selectOption('Bug');
    await expect(website).toHaveCount(0);
    await expect(moved).toBeVisible();
    await controls.getByRole('button', { name: 'Clear filters' }).tap();
    await filters.tap();
    await expect(controls.getByRole('combobox', { name: 'Type' })).toBeHidden();

    const settings = release.getByRole('button', { name: 'Project settings' });
    await settings.tap();
    await release.getByRole('button', { name: 'Archive', exact: true }).tap();
    const archived = page.getByText('Archived projects (1)');
    await expect(archived).toBeVisible();
    await page.reload();
    await archived.tap();
    await expect(moved).toBeVisible();
    await settings.tap();
    await release.getByRole('button', { name: 'Restore', exact: true }).tap();
    await expect(archived).toHaveCount(0);
    await page.getByRole('button', { name: 'Active projects' }).tap();
    await expect(moved).toBeVisible();

    const remove = moved.getByRole('button', {
      name: 'Delete Fix mobile header',
    });
    page.once('dialog', (dialog) => void dialog.dismiss());
    await remove.tap();
    await expect(moved).toBeVisible();
    page.once('dialog', (dialog) => void dialog.accept());
    await remove.tap();
    await expect(moved).toHaveCount(0);
    await page.reload();
    await expect(moved).toHaveCount(0);
    await expect(done).toBeChecked();
  });
});

test('restores an archived completed task and reports a conflicting local status change', async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto(appConfig.basePath);
  const project = await createProject(page, 'Website refresh');
  await project.getByLabel('Task title').fill('Review header');
  await project.getByRole('button', { name: 'Add task' }).click();
  await project.getByRole('checkbox', { name: 'Done: Review header' }).click();
  await expect(project.getByRole('listitem')).toHaveCount(0);
  await project.getByRole('button', { name: 'Project settings' }).click();
  await project.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('Archived projects (1)')).toBeVisible();
  await page.getByRole('link', { name: 'Data & backups' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON backup' }).click();
  const download = await downloading;
  const file = {
    name: download.suggestedFilename(),
    mimeType: 'application/json',
    buffer: await readFile((await download.path())!),
  };

  const other = await context.browser()!.newContext({ baseURL });
  try {
    const restored = await other.newPage();
    await restored.goto(`${appConfig.basePath}settings`);
    const upload = restored.getByLabel('Choose a JSON backup');
    await upload.setInputFiles(file);
    await expect(restored.getByRole('status')).toContainText('2 added');
    await restored.getByRole('link', { name: 'Home' }).click();
    await restored.getByText('Archived projects (1)').click();
    const restoredProject = restored.getByRole('region', {
      name: 'Website refresh',
    });
    const done = restoredProject.getByRole('checkbox', {
      name: 'Done: Review header',
    });
    await expect(done).toHaveCount(0);
    await expect(
      restored.getByText('All tasks are done. Turn off Hide Done to see them.'),
    ).toBeVisible();
    await restored.getByRole('checkbox', { name: 'Hide Done' }).uncheck();
    await expect(done).toBeChecked();
    await done.click();
    await expect(restoredProject.getByRole('listitem')).toContainText(
      'Feature · Medium · To Do',
    );
    await restored.getByRole('link', { name: 'Data & backups' }).click();
    await upload.setInputFiles(file);
    await expect(restored.getByRole('status')).toContainText(
      '1 unchanged, 1 conflicts',
    );
    await restored.getByRole('link', { name: 'Home' }).click();
    await restored.getByText('Archived projects (1)').click();
    await expect(done).not.toBeChecked();
  } finally {
    await other.close();
  }
});

test('searches project names, task titles and descriptions across active and archived projects', async ({
  page,
}) => {
  await page.goto(appConfig.basePath);
  const website = await createProject(page, 'Website refresh');
  const release = await createProject(page, 'Release prep');
  const title = website.getByRole('textbox', { name: 'Task title' });
  await title.fill('Review header');
  await title.press('Enter');
  const review = website.getByRole('heading', { name: 'Review header' });
  await expect(review).toBeVisible();
  await title.fill('Fix header');
  await website.getByRole('button', { name: 'Details' }).click();
  await website.getByLabel('Description').fill('Menu wraps.');
  await website.getByLabel('Type').selectOption('Bug');
  await website.getByLabel('Priority').selectOption('High');
  await website.getByLabel('Status').selectOption('In Progress');
  await website.getByRole('button', { name: 'Add task' }).click();
  const bug = website.getByRole('heading', { name: 'Fix header' });
  await expect(bug).toBeVisible();

  const controls = page.getByRole('search', { name: 'Projects and tasks' });
  const search = controls.getByRole('searchbox', { name: 'Search' });
  const status = controls.getByRole('combobox', { name: 'Status' });
  const priority = controls.getByRole('combobox', { name: 'Priority' });
  const type = controls.getByRole('combobox', { name: 'Type' });
  await search.fill('  WEBSITE  ');
  await expect(website).toBeVisible();
  await expect(release).toHaveCount(0);
  await expect(review).toBeVisible();
  await expect(bug).toBeVisible();
  await search.fill('review HEADER');
  await expect(review).toBeVisible();
  await expect(bug).toHaveCount(0);
  await search.fill('MENU WRAPS');
  await expect(review).toHaveCount(0);
  await expect(bug).toBeVisible();

  await status.selectOption('To Do');
  await expect(page.getByText('No active projects match.')).toBeVisible();
  await status.selectOption('In Progress');
  await priority.selectOption('Low');
  await expect(website).toHaveCount(0);
  await priority.selectOption('High');
  await type.selectOption('Feature');
  await expect(website).toHaveCount(0);
  await type.selectOption('Bug');
  await expect(bug).toBeVisible();

  const project = website.getByRole('button', { name: 'Website refresh' });
  await project.click();
  await expect(project).toHaveAccessibleDescription('1 task');
  await expect(bug).toBeHidden();
  await project.click();
  await website.getByRole('button', { name: 'Edit Fix header' }).click();
  const editor = website.getByRole('listitem');
  await editor.getByLabel('Task title').fill('Fix mobile header');
  await editor.getByRole('button', { name: 'Save task' }).click();
  const edited = website.getByRole('heading', { name: 'Fix mobile header' });
  await expect(edited).toBeVisible();

  await website.getByRole('button', { name: 'Project settings' }).click();
  await website.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('No active projects match.')).toBeVisible();
  const archives = page.getByRole('button', { name: 'Archived projects (1)' });
  await expect(archives).toBeFocused();
  await archives.press('Enter');
  await expect(edited).toBeVisible();
  await search.fill('unmatched query');
  await expect(page.getByText('No archived projects match.')).toBeVisible();
  await controls.getByRole('button', { name: 'Clear filters' }).click();
  await expect(search).toBeFocused();
  await expect(status).toHaveValue('');
  await expect(priority).toHaveValue('');
  await expect(type).toHaveValue('');
  await expect(review).toBeVisible();
  await expect(edited).toBeVisible();
});

test('sorts within projects and remembers sorting and Hide Done across reloads', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(appConfig.basePath);
  const website = await createProject(page, 'Website refresh');
  const release = await createProject(page, 'Release prep');
  const capture = website.getByRole('textbox', { name: 'Task title' });
  const tasks = website.getByRole('listitem').getByRole('heading');
  await capture.fill('Review header');
  await capture.press('Enter');
  await expect(tasks).toHaveText(['Review header']);
  await capture.fill('Fix header');
  await website.getByRole('button', { name: 'Details' }).click();
  await website.getByLabel('Priority').selectOption('High');
  await capture.press('Enter');
  await expect(tasks).toHaveText(['Review header', 'Fix header']);
  await capture.fill('Polish footer');
  await capture.press('Enter');
  await expect(tasks).toHaveText([
    'Review header',
    'Fix header',
    'Polish footer',
  ]);

  const controls = page.getByRole('search');
  const sort = controls.getByRole('combobox', { name: 'Sort by' });
  const status = controls.getByRole('combobox', { name: 'Status' });
  const hideDone = controls.getByRole('checkbox', { name: 'Hide Done' });
  await sort.selectOption('Newest first');
  await expect(tasks).toHaveText([
    'Polish footer',
    'Fix header',
    'Review header',
  ]);
  await sort.selectOption('Priority');
  await expect(tasks).toHaveText([
    'Fix header',
    'Review header',
    'Polish footer',
  ]);
  await expect(release.getByText('No tasks yet.')).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('desktop-task-list.png'),
    fullPage: true,
  });
  await expect(hideDone).toBeChecked();
  const done = website.getByRole('checkbox', { name: 'Done: Review header' });
  await done.click();
  await expect(tasks).toHaveText(['Fix header', 'Polish footer']);
  await status.selectOption('Done');
  await expect(hideDone).not.toBeChecked();
  await expect(done).toBeChecked();
  await expect(tasks).toHaveText(['Review header']);
  await hideDone.check();
  await expect(status).toHaveValue('');
  await expect(tasks).toHaveText(['Fix header', 'Polish footer']);
  await hideDone.uncheck();
  await page.reload();
  await expect(sort).toHaveValue('Priority');
  await expect(hideDone).not.toBeChecked();
  await expect(done).toBeChecked();
  await expect(tasks).toHaveText([
    'Fix header',
    'Review header',
    'Polish footer',
  ]);
});
