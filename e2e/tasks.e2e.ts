import { expect, test, type Page, type TestInfo } from '@playwright/test';

async function openDemo(page: Page) {
  await page.goto('/homebook-prototype/?demo=1');
  await expect(page.getByRole('heading', { name: /Chelsea|Alex/ })).toBeVisible();
}

async function switchPersona(page: Page, testInfo: TestInfo, name: string) {
  if (testInfo.project.name.includes('desktop')) {
    const sidebar = page.locator('.sidebar').getByRole('button', { name: 'Switch persona' });
    if (await sidebar.count()) await sidebar.click();
    else await page.getByRole('button', { name: /Alex · Owner|Lena ·|Maria ·|Jordan ·/ }).click();
  } else {
    await page.goto('/homebook-prototype/#/');
    await page.getByRole('button', { name: 'Demo', exact: true }).click();
    await page.getByRole('button', { name: 'Switch persona' }).click();
  }
  await page.getByRole('button', { name: new RegExp(name) }).click();
  // Leaving while the persona's first page is still loading cancels its chunks, and the app reloads to recover.
  if (name === 'Alex Chen') await expect(page.getByRole('heading', { name: /Chelsea|Alex/ }).first()).toBeVisible();
  else await expect(page.getByTestId('provider-tasks')).toBeVisible();
}

const group = (page: Page) => page.getByTestId('homebook-group-tasks');

test('a task goes to one provider, then to their type once they are removed', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByTestId('room-guide').getByTestId('homebook-group-tasks')).toBeVisible();
  await expect(page.getByTestId('homebook-group-tasks').getByRole('link', { name: 'Add Task' })).toBeVisible();
  await expect(page.getByTestId('task-count')).toHaveCount(0);

  // Starts as a note, then becomes a task without losing the typed words.
  await page.goto('/homebook-prototype/#/knowledge/new');
  await page.getByLabel('Title').fill('Descale the kettle');
  await page.getByTestId('note-group-tasks').click();
  await expect(page.getByLabel('Task', { exact: true })).toHaveValue('Descale the kettle');
  await page.getByRole('button', { name: 'Add Task' }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose who the task is for.');
  await page.getByTestId('task-assignee').selectOption({ label: 'Maria Alvarez · Cleaner' });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('task-seen-by')).toHaveText('Only owners and Maria Alvarez can see this task.');
  await page.getByRole('button', { name: 'Add Task' }).click();
  await expect(group(page)).toContainText('Descale the kettle');
  await expect(page.getByTestId('task-count')).toHaveCount(0);
  await page.reload();
  await expect(group(page)).toContainText('Maria Alvarez');

  await switchPersona(page, testInfo, 'Maria Alvarez');
  await page.goto('/homebook-prototype/#/sp');
  await expect(page.getByTestId('provider-tasks')).toContainText('Descale the kettle');
  await page.getByTestId('provider-tasks').getByRole('link', { name: /Descale the kettle/ }).click();
  await expect(page.getByTestId('task-view')).toContainText('Assigned to you');
  await expect(page.getByRole('button', { name: /Mark done|Save|Delete/ })).toHaveCount(0);

  await switchPersona(page, testInfo, 'Lena Petrov');
  await page.goto('/homebook-prototype/#/sp');
  await expect(page.getByTestId('provider-task-count')).toHaveText('0 to do');
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByTestId('homebook-group-tasks')).toBeVisible();
  await expect(page.getByTestId('task-count')).toHaveCount(0);
  await expect(page.getByTestId('add-category-tasks')).toHaveCount(0);

  await switchPersona(page, testInfo, 'Alex Chen');
  await page.goto('/homebook-prototype/#/house');
  await group(page).getByRole('link', { name: /Descale the kettle/ }).click();
  await page.getByTestId('task-toggle-done').click();
  await expect(page.getByTestId('task-toggle-done')).toHaveText('Reopen task');
  await page.goto('/homebook-prototype/#/house');
  await expect(group(page)).toContainText('Descale the kettle');
  await expect(page.getByTestId('task-count')).toHaveCount(0);
  await group(page).getByRole('link', { name: /Descale the kettle/ }).click();
  await page.getByTestId('task-toggle-done').click();
  await expect(page.getByTestId('task-toggle-done')).toHaveText('Mark done');

  await page.goto('/homebook-prototype/#/providers/sp-maria/remove');
  await expect(page.getByTestId('remove-provider-tasks')).toContainText('1 task assigned to Maria moves to Cleaner');
  await page.getByRole('button', { name: /Revoke Access/ }).click();
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByTestId('tasks-kind-cleaner')).toContainText('Descale the kettle');
  await expect(page.getByTestId('tasks-kind-cleaner')).toContainText('Any Cleaner');

  await switchPersona(page, testInfo, 'Lena Petrov');
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByTestId('homebook-group-tasks')).toBeVisible();
  await expect(page.getByTestId('task-count')).toHaveCount(0);

  await switchPersona(page, testInfo, 'Alex Chen');
  await page.goto('/homebook-prototype/#/house');
  await group(page).getByRole('link', { name: /Descale the kettle/ }).click();
  await page.getByRole('button', { name: 'Delete task' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete task' }).click();
  await expect(group(page)).not.toContainText('Descale the kettle');
  await expect(page.getByTestId('task-count')).toHaveCount(0);
});
