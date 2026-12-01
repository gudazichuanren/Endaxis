import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import sharp from 'sharp';
import { expect, test, openPerlica, placeBasicGroup } from './helpers';
import { syntheticTeamCards } from '../fixtures/syntheticTeamCards';

const fixture = fileURLToPath(new URL('../../.local/team-screenshot/result.webp', import.meta.url));
const wide = fileURLToPath(
  new URL('../../.local/team-screenshot/wide-result.jpg', import.meta.url),
);
test('超宽模拟卡片缺少护甲图标时可手动补全四人配置并撤销', async ({ page }) => {
  await page.goto('/timeline');
  await page.getByRole('button', { name: '文件', exact: true }).click();
  await page.getByRole('button', { name: '从结算截图导入', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '从结算截图导入' });
  let missed = false;
  await page.route('**/equipment/**/*_body_*.webp', route => {
    if (missed) return route.continue();
    missed = true;
    return route.abort();
  });
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'generated-wide.jpg',
    mimeType: 'image/jpeg',
    buffer: await syntheticTeamCards(2420).jpeg().toBuffer(),
  });
  const members = dialog.locator('nav button');
  await expect(members).toHaveCount(4);
  expect(missed).toBe(true);
  const slugs = ['minghe', 'chen-qianyu', 'endministrator', 'pogranichnik'];
  const apply = dialog.getByRole('button', { name: '应用到当前方案' });
  await expect(apply).toBeDisabled();
  for (const [i, member] of (await members.all()).entries()) {
    await member.click();
    const armor = dialog.locator('.gear').first();
    await expect(armor).toContainText('图标未加载完整');
    await expect(armor.locator('.gear-head select')).toHaveValue('');
    await armor.locator('.gear-head select').selectOption('@none');
    await expect(armor).not.toContainText('图标未加载完整');
    const identity = dialog.locator('.identity select');
    await identity.nth(0).selectOption(slugs[i]!);
    await identity.nth(1).selectOption('90');
    await identity.nth(2).selectOption('0');
    await dialog.locator('.weapon select').first().selectOption('@none');
    for (const slot of (await dialog.locator('.gear-head select').all()).slice(1))
      await slot.selectOption('@none');
  }
  await apply.click();
  await expect(dialog).toBeHidden();
  const occupied = page.getByRole('button', { name: '干员预设', exact: true });
  await expect(occupied).toHaveCount(4);
  await page.keyboard.press('Control+z');
  await expect(occupied).toHaveCount(0);
});

test('超宽 JPG 带右侧留白时仍能进入四人配装预览', async ({ page }) => {
  test.skip(!existsSync(wide), '此用例使用本机超宽截图');
  await page.goto('/timeline');
  await page.getByRole('button', { name: '文件', exact: true }).click();
  await page.getByRole('button', { name: '从结算截图导入', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '从结算截图导入' });
  await dialog.locator('input[type=file]').setInputFiles(wide);
  const members = dialog.locator('nav button');
  await expect(members).toHaveCount(4);
  for (const [i, slug] of ['typhoeus', 'arcane', 'si', 'liino'].entries()) {
    await members.nth(i).click();
    await expect(dialog.locator('.identity select').nth(0)).toHaveValue(slug);
    await expect(dialog.locator('.identity select').nth(1)).toHaveValue('90');
    await expect(dialog.locator('.weapon select').nth(2)).toHaveValue(i === 0 ? '5' : '0');
  }
});

test('结算截图预填四人、核对同图款式并整队撤销', async ({ page }) => {
  test.skip(!existsSync(fixture), '此用例使用本机结算截图');
  await openPerlica(page);
  await placeBasicGroup(page);
  await page
    .getByRole('button', { name: /点击更换干员/ })
    .first()
    .click();
  await page.getByRole('button', { name: '从结算截图导入', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '从结算截图导入' });
  const input = dialog.locator('input[type=file]');
  await input.setInputFiles({
    name: 'wrong.png',
    mimeType: 'image/png',
    buffer: await sharp({ create: { width: 1920, height: 1080, channels: 3, background: '#222' } })
      .png()
      .toBuffer(),
  });
  await expect(dialog.getByRole('alert')).toContainText('未找到');
  const scaled = await sharp(fixture).resize({ height: 1080 }).png().toBuffer();
  const { width } = await sharp(scaled).metadata();
  await input.setInputFiles({
    name: 'result-1080.png',
    mimeType: 'image/png',
    buffer: await sharp(scaled)
      .extract({ left: width! - 1920, top: 0, width: 1920, height: 1080 })
      .png()
      .toBuffer(),
  });
  await expect(dialog.locator('nav button')).toHaveCount(4);
  const apply = dialog.getByRole('button', { name: '应用到当前方案' });
  await expect(apply).toBeDisabled();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '干员预设', exact: true })).toHaveCount(1);
  await page
    .getByRole('button', { name: /点击更换干员/ })
    .first()
    .click();
  await page.getByRole('button', { name: '从结算截图导入', exact: true }).click();
  await input.setInputFiles(fixture);
  await expect(dialog.locator('nav button')).toHaveCount(4);
  const operators = ['minghe', 'chen-qianyu', 'endministrator', 'pogranichnik'];
  for (const [i, slug] of operators.entries()) {
    await dialog.locator('nav button').nth(i).click();
    const identity = dialog.locator('.identity select');
    await expect(identity.nth(0)).toHaveValue(slug);
    await expect(identity.nth(1)).toHaveValue('90');
    await expect(identity.nth(2)).toHaveValue(String([1, 5, 4, 2][i]));
    const weapon = dialog.locator('.weapon select');
    await expect(weapon.nth(0)).toHaveValue('wpn_sword_' + ['0025', '0017', '0021', '0012'][i]);
    await expect(weapon.nth(1)).toHaveValue('90');
    await expect(weapon.nth(2)).toHaveValue(String([2, 5, 1, 5][i]));
    for (let j = 0; j < 3; j++)
      await expect(weapon.nth(j + 3)).toHaveValue(String(j === 2 ? [6, 9, 5, 9][i] : 9));
    if (i === 3) {
      const variants = dialog.locator('.gear').nth(3);
      await expect(variants.locator('.gear-head select')).toHaveValue('');
      expect(await variants.locator('.candidates button').count()).toBeGreaterThanOrEqual(2);
    }
    for (const gear of await dialog.locator('.gear').all()) {
      if (await gear.locator('.candidates').isVisible())
        await gear.locator('.candidates button').first().click();
    }
  }
  await expect(dialog.locator('.impact')).toContainText('佩丽卡');
  await expect(dialog.locator('.impact')).toContainText('4 个技能块');
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '干员预设', exact: true })).toHaveCount(4);
  await expect(page.locator('.timeline-action-block')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.timeline-action-block')).toHaveCount(4);
  await expect(page.getByRole('button', { name: '干员预设', exact: true })).toHaveCount(1);
});
