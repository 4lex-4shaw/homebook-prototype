import { mkdirSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

const artifacts = '/opt/cursor/artifacts';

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
}

async function formFitsViewport(page: Page) {
  return page.evaluate(() => {
    const form = document.querySelector('[data-testid="appointment-form"]');
    const title = form?.querySelector('input');
    const nav = document.querySelector('.bottom-nav');
    if (!(form instanceof HTMLElement) || !(title instanceof HTMLElement)) return null;
    const formRect = form.getBoundingClientRect();
    const titleRect = title.getBoundingClientRect();
    const navRect = nav instanceof HTMLElement ? nav.getBoundingClientRect() : null;
    return {
      formTop: formRect.top,
      formVisible: formRect.top >= 0 && formRect.top < window.innerHeight && titleRect.top >= 0 && titleRect.bottom <= window.innerHeight,
      titleVisible: titleRect.top >= 0 && titleRect.bottom <= window.innerHeight,
      navPosition: nav instanceof HTMLElement ? getComputedStyle(nav).position : '',
      navGap: navRect ? window.innerHeight - navRect.bottom : 0,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

async function saveShot(page: Page, name: string) {
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: `${artifacts}/${name}.png` });
}

test('New event form opens on screen without scrolling', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/schedule');
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();

  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const pane = document.querySelector('.main');
    if (pane) pane.scrollTop = pane.scrollHeight;
  });

  await page.getByTestId('schedule-new-event').click();
  const form = page.getByTestId('appointment-form');
  await expect(form).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'New event' })).toBeVisible();
  await expect(page.getByPlaceholder('Boiler check')).toBeVisible();
  await expect(page.getByTestId('event-provider-picker')).toHaveValue('');
  await expect(page.getByRole('option', { name: 'No provider' })).toHaveCount(1);
  await page.getByLabel('Repeats').selectOption('weekly');
  await expect(page.getByTestId('recurrence-slots')).toBeVisible();
  await page.getByTestId('add-recurrence-slot').click();
  await expect(page.getByTestId('recurrence-slot')).toHaveCount(2);
  await page.getByLabel('Repeats').selectOption('none');

  const layout = await formFitsViewport(page);
  expect(layout?.formVisible).toBe(true);
  expect(layout?.titleVisible).toBe(true);
  expect(layout?.overflowX ?? 99).toBeLessThanOrEqual(1);
  if (testInfo.project.name.includes('iphone')) {
    expect(layout?.navPosition).toBe('fixed');
    expect(Math.abs(layout?.navGap ?? 99)).toBeLessThanOrEqual(1);
    await saveShot(page, 'owner-new-event-form-iphone');
  }

  await page.getByPlaceholder('Boiler check').click();
  if (testInfo.project.name.includes('iphone')) {
    await saveShot(page, 'owner-new-event-title-focused-iphone');
  }

  await page.getByPlaceholder('Boiler check').fill('Piano tuner');
  await page.getByRole('button', { name: 'Add event' }).click();
  await expect(page.getByTestId('appointment-form')).toHaveCount(0);
  await expect(page.getByText('Piano tuner')).toBeVisible();

  await page.getByTestId('schedule-view-toggle').getByRole('button', { name: 'Calendar' }).click();
  await page.getByRole('button', { name: 'New event' }).last().click();
  await expect(page.getByTestId('appointment-form')).toBeVisible();
  const calendarLayout = await formFitsViewport(page);
  expect(calendarLayout?.formVisible).toBe(true);
  if (testInfo.project.name.includes('iphone')) {
    await saveShot(page, 'owner-calendar-add-form-iphone');
  }
  await page.getByTestId('appointment-form').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('appointment-form')).toHaveCount(0);

  await page.getByTestId('schedule-view-toggle').getByRole('button', { name: 'List' }).click();
  await page.getByTestId('schedule-new-event').click();
  await page.getByPlaceholder('Boiler check').fill('Weekly piano');
  await page.getByLabel('Repeats').selectOption('weekly');
  await page.getByRole('button', { name: 'Add event' }).click();
  await expect(page.getByText('Weekly piano').first()).toBeVisible();
  await page.getByRole('article').filter({ hasText: 'Weekly piano' }).first().getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit repeating event' })).toBeVisible();
  await expect(page.getByTestId('edit-this-event')).toBeVisible();
  if (testInfo.project.name.includes('iphone')) {
    await saveShot(page, 'owner-edit-series-choice-iphone');
  }
  await page.getByTestId('edit-this-event').click();
  await expect(page.getByTestId('occurrence-form')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'This event only' })).toBeVisible();
  if (testInfo.project.name.includes('iphone')) {
    await saveShot(page, 'owner-this-event-only-form-iphone');
  }
});

test('demo provider schedule does not offer New event', async ({ page }, testInfo) => {
  await openDemo(page);
  await switchPersona(page, testInfo, 'Jordan Hale');
  await page.goto('/homebook-prototype/#/sp/schedule');
  await expect(page.getByTestId('schedule-page')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New event' })).toHaveCount(0);
  if (testInfo.project.name.includes('iphone')) {
    await saveShot(page, 'provider-schedule-no-new-event-iphone');
  }
});
