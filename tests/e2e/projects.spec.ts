import { expect, test } from '@playwright/test';
import { appConfig } from '../../config/app';

test('creates, collapses, renames, archives and restores a project in dark mode', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(appConfig.basePath);
  await expect(page.getByText('No projects yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();

  const add = page.getByRole('button', { name: 'Add Project' });
  await add.click();
  const name = page.getByLabel('Project name');
  await expect(name).toBeFocused();
  await name.fill('   ');
  await page.getByRole('button', { name: 'Create Project' }).click();
  expect(
    await name.evaluate(
      (input: HTMLInputElement) => input.validity.patternMismatch,
    ),
  ).toBe(true);
  await name.fill('Website refresh');
  await page.getByRole('button', { name: 'Create Project' }).click();
  await expect(add).toBeFocused();

  const initial = page.getByRole('button', {
    name: 'Website refresh',
    exact: true,
  });
  const settings = page.getByRole('button', { name: 'Project settings' });
  const title = page.getByRole('textbox', { name: 'Task title' });
  const rename = page.getByRole('button', { name: 'Rename' });
  await expect(initial).toHaveAttribute('aria-expanded', 'true');
  await expect(title).toBeVisible();
  await initial.press('Enter');
  await expect(initial).toHaveAttribute('aria-expanded', 'false');
  await expect(title).toBeHidden();
  await expect(settings).toBeHidden();
  await page.reload();
  await expect(initial).toHaveAttribute('aria-expanded', 'false');
  await expect(title).toBeHidden();
  await initial.press('Enter');
  await expect(title).toBeVisible();
  await expect(rename).toBeHidden();
  await settings.click();
  await rename.click();
  await expect(name).toHaveValue('Website refresh');
  await name.fill('Website relaunch');
  await page.getByRole('button', { name: 'Save Name' }).click();
  const renamed = page.getByRole('button', {
    name: 'Website relaunch',
    exact: true,
  });
  await expect(renamed).toBeVisible();
  await expect(settings).toBeFocused();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();

  const archived = page.getByRole('button', { name: 'Archived projects (1)' });
  await expect(archived).toBeFocused();
  await expect(renamed).toBeHidden();
  await expect(page.getByText('No active projects.')).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await archived.click();
  await expect(renamed).toHaveAttribute('aria-expanded', 'true');
  await settings.click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  const active = page.getByRole('button', {
    name: 'Active projects',
    exact: true,
  });
  await expect(active).toBeFocused();
  await expect(archived).toHaveCount(0);
  await expect(page.getByText('No archived projects.')).toBeVisible();
  await active.click();
  await expect(renamed).toBeVisible();
  await page.reload();
  await expect(renamed).toBeVisible();
});
