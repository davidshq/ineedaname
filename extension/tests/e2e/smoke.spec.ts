import fs from 'node:fs';
import path from 'node:path';
import { BUILD, expect, launch, newProfile, open, test, url } from './fixtures';

test('the popup opens with no manifest or page errors', async ({ context }) => {
  const errors: string[] = [];
  context.on('weberror', (e) => errors.push(e.error().message));
  const popup = await open(context, 'popup.html');
  await expect(popup.getByRole('searchbox', { name: 'Search your library' })).toBeVisible();
  await expect(popup.getByRole('heading', { name: "This page can't be saved" })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the extension ID does not depend on the folder it is loaded from', async () => {
  const profile = newProfile();
  const copy = path.join(profile.dir, 'moved-build');
  fs.cpSync(BUILD, copy, { recursive: true });
  const context = await launch(profile, copy);
  const page = await context.newPage();
  await page.goto(url('library.html'));
  await expect(page.getByRole('heading', { name: 'Everything' })).toBeVisible();
  await context.close();
  fs.rmSync(profile.dir, { recursive: true, force: true });
});
