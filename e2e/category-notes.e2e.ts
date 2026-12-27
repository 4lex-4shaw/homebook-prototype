import { expect, test } from '@playwright/test';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/?demo=1');
  await expect(page.getByRole('heading', { name: /Chelsea|Alex/ })).toBeVisible();
}

async function switchPersona(page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo, name: string) {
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

async function addCategoryNote(
  page: import('@playwright/test').Page,
  group: 'rooms_large_items' | 'family' | 'pets',
  title: string,
  body: string,
  detail: string,
) {
  await page.goto(`/homebook-prototype/#/knowledge/new?group=${group}`);
  await expect(page.getByTestId('note-composer')).toBeVisible();
  await page.getByTestId(`note-group-${group}`).click();
  await page.getByTestId('note-detail-input').fill(detail);
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Note', { exact: true }).fill(body);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(title).first()).toBeVisible();
}

test('category notes save, survive reload, and follow Homebook slices across personas', async ({ page }, testInfo) => {
  await openDemo(page);
  await addCategoryNote(page, 'family', 'Watch out QA', 'My son is a gremlin. Watch out.', 'Aidan');
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByTestId('homebook-group-family_pets')).toBeVisible();
  await expect(page.getByRole('link', { name: /Watch out QA/ })).toBeVisible();

  await addCategoryNote(page, 'pets', 'Harness QA', 'Blue harness on the hook.', 'Miso');
  await addCategoryNote(page, 'rooms_large_items', 'Kitchen towels QA', 'Towels live in the drawer by the sink.', 'Kitchen');

  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByRole('link', { name: /Watch out QA/ })).toBeVisible();
  await page.goto('/homebook-prototype/#/house?member=mem-miso');
  await expect(page.getByText('Harness QA')).toBeVisible();
  await page.goto('/homebook-prototype/#/house?room=kitchen');
  await expect(page.getByText('Kitchen towels QA')).toBeVisible();

  await page.reload();
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByRole('link', { name: /Watch out QA/ })).toBeVisible();
  await page.goto('/homebook-prototype/#/house?member=mem-miso');
  await expect(page.getByText('Harness QA')).toBeVisible();
  await page.goto('/homebook-prototype/#/house?room=kitchen');
  await expect(page.getByText('Kitchen towels QA')).toBeVisible();

  await switchPersona(page, testInfo, 'Lena Petrov');
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByRole('link', { name: /Watch out QA/ })).toBeVisible();
  await page.goto('/homebook-prototype/#/house?room=kitchen');
  await expect(page.getByText('Kitchen towels QA')).toHaveCount(0);

  await switchPersona(page, testInfo, 'Maria Alvarez');
  await page.goto('/homebook-prototype/#/house?room=kitchen');
  await expect(page.getByText('Kitchen towels QA')).toBeVisible();
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByRole('link', { name: /Watch out QA/ })).toHaveCount(0);

  await switchPersona(page, testInfo, 'Alex Chen');
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByRole('link', { name: /Watch out QA/ })).toBeVisible();
});

test('room and family member pages only show notes tagged to that entity', async ({ page }, testInfo) => {
  await openDemo(page);

  await page.goto('/homebook-prototype/#/knowledge/new?room=kitchen');
  await expect(page.getByTestId('note-composer')).toBeVisible();
  await page.getByLabel('Title').fill('Kitchen towels QA');
  await page.getByLabel('Note', { exact: true }).fill('Towels live in the drawer by the sink.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Kitchen towels QA').first()).toBeVisible();

  await page.goto('/homebook-prototype/#/knowledge/new?room=laundry');
  await page.getByLabel('Title').fill('Laundry soap QA');
  await page.getByLabel('Note', { exact: true }).fill('Use the unscented detergent.');
  await page.getByRole('button', { name: 'Save' }).click();

  await page.goto('/homebook-prototype/#/knowledge/new?member=mem-leo');
  await expect(page.getByTestId('note-composer')).toBeVisible();
  await page.getByLabel('Title').fill('Leo snack QA');
  await page.getByLabel('Note', { exact: true }).fill('Nut-free snacks only.');
  await page.getByRole('button', { name: 'Save' }).click();

  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByTestId('room-guide').getByTestId('homebook-group-rooms_large_items')).toBeVisible();
  await expect(page.getByTestId('room-guide').getByTestId('homebook-group-family_pets')).toBeVisible();
  await expect(page.getByTestId('note-count-room-laundry')).toHaveText(/note/);
  await expect(page.locator('.v3-tree-row .hb-pill', { hasText: /^Cleaner$/ })).toHaveCount(0);
  await expect(page.locator('.v3-tree-row .hb-pill', { hasText: /^Note$/ })).toHaveCount(0);
  await expect(page.locator('.v3-tree-row .hb-pill', { hasText: /^8\.5$/ })).toHaveCount(0);
  const laundryCount = await page.getByTestId('note-count-room-laundry').innerText();
  const leoCount = await page.getByTestId('note-count-member-mem-leo').innerText();

  await page.goto('/homebook-prototype/#/house?room=kitchen');
  await expect(page.getByText('Kitchen towels QA')).toBeVisible();
  await expect(page.getByText('Laundry soap QA')).toHaveCount(0);
  await expect(page.getByText('Leo snack QA')).toHaveCount(0);
  await expect(page.getByText('Profile', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Notifications', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Referrals', { exact: true })).toHaveCount(0);

  await page.goto('/homebook-prototype/#/house?room=laundry');
  await expect(page.getByText('Laundry soap QA')).toBeVisible();
  await expect(page.getByTestId('scoped-note')).toHaveCount(Number.parseInt(laundryCount, 10));
  await expect(page.getByText('Kitchen towels QA')).toHaveCount(0);

  await page.goto('/homebook-prototype/#/house');
  await page.getByRole('link', { name: /Leo Chen/ }).click();
  await expect(page.getByTestId('member-card')).toBeVisible();
  await expect(page.getByText('Leo snack QA')).toBeVisible();
  await expect(page.getByTestId('scoped-note')).toHaveCount(Number.parseInt(leoCount, 10));
  await expect(page.getByText('Kitchen towels QA')).toHaveCount(0);
  await expect(page.getByText('Profile', { exact: true })).toHaveCount(0);

  await switchPersona(page, testInfo, 'Maria Alvarez');
  await page.goto('/homebook-prototype/#/house');
  const mariaLaundry = await page.getByTestId('note-count-room-laundry').innerText();
  await page.goto('/homebook-prototype/#/house?room=laundry');
  await expect(page.getByText('Laundry soap QA')).toBeVisible();
  await expect(page.getByTestId('scoped-note')).toHaveCount(Number.parseInt(mariaLaundry, 10));
  await expect(page.getByText('Leo snack QA')).toHaveCount(0);
  await page.goto('/homebook-prototype/#/house?room=kitchen');
  await expect(page.getByText('Kitchen towels QA')).toBeVisible();
  await expect(page.getByText('Profile', { exact: true })).toHaveCount(0);

  await switchPersona(page, testInfo, 'Lena Petrov');
  await page.goto('/homebook-prototype/#/house?member=mem-leo');
  await expect(page.getByText('Leo snack QA')).toBeVisible();
  await expect(page.getByText('Kitchen towels QA')).toHaveCount(0);
});
