import { test, expect } from '@playwright/test';

test.describe('Marketing Showcase, FloatingChatWidget & Demo Replay Mode E2E', () => {
  test('verifies white/black Hero, Story, 4 Process steps, 3 capability cards, persisted quickstart tabs, <=150ms Copied feedback, and Demo Replay fallback on 429', async ({
    page,
  }) => {
    await page.goto('/');

    const landingRoot = page.getByTestId('aurx-landing-root');
    await expect(landingRoot).toHaveAttribute('data-theme', 'light');

    await expect(
      page.getByRole('heading', {
        level: 1,
        name: /Your AI Engineering Teammate That Knows Your Entire Codebase\./i,
      })
    ).toBeVisible();

    await expect(page.getByTestId('hero-particle-orb')).toBeVisible();
    await expect(page.getByTestId('process-steps').locator('.process-step')).toHaveCount(4);
    await expect(page.getByTestId('feature-grid').locator('.feature-card')).toHaveCount(3);

    // Select Web Component tab and verify persistence across reload
    await page.getByTestId('quickstart-tab-web-component').click();
    await expect(page.getByTestId('quickstart-code-block')).toContainText('<aurx-chat');

    await page.reload();
    await expect(page.getByTestId('quickstart-tab-web-component')).toHaveAttribute(
      'aria-selected',
      'true'
    );

    // Verify "Copied" feedback <= 150 ms
    const copyBtn = page.getByTestId('quickstart-copy-btn');
    const copyStart = Date.now();
    await copyBtn.click();
    await expect(copyBtn).toHaveText('Copied');
    const elapsed = Date.now() - copyStart;
    expect(elapsed).toBeLessThanOrEqual(150);

    // Simulate 429 rate limit on /api/v1/chat/stream and open FloatingChatWidget
    await page.route('**/api/v1/chat/stream', async (route) => {
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'RATE_LIMITED',
          message: 'Demo rate limit exceeded',
        }),
      });
    });

    await page.getByTestId('floating-chat-fab').click();
    await expect(page.getByTestId('floating-chat-dialog')).toBeVisible();

    const input = page.getByLabel('Message input');
    await input.fill('How do I configure webhook retries?');
    await input.press('Enter');

    await expect(page.getByTestId('demo-replay-banner')).toBeVisible();
    await expect(
      page.locator('.aurx-message--assistant[data-status="complete"]').last()
    ).toContainText('exponential backoff with jitter', { timeout: 15_000 });
  });

  test('keeps window.scrollY stable during wheel inside FloatingChatWidget and restores focus on Escape', async ({
    page,
  }) => {
    await page.goto('/');

    const initialScrollY = await page.evaluate(() => window.scrollY);
    expect(initialScrollY).toBe(0);

    const pillText = await page.getByTestId('floating-chat-pill').innerText();
    await page.getByTestId('floating-chat-pill').click();
    const dialog = page.getByTestId('floating-chat-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByLabel('Message input')).toHaveValue(pillText.trim());

    const dialogBox = await dialog.boundingBox();
    expect(dialogBox).not.toBeNull();
    if (dialogBox) {
      expect(dialogBox.width).toBeLessThanOrEqual(372);
      expect(dialogBox.height).toBeLessThanOrEqual(562);
      await page.mouse.move(
        dialogBox.x + dialogBox.width / 2,
        dialogBox.y + dialogBox.height / 2
      );
      await page.mouse.wheel(0, 400);
      await page.mouse.wheel(0, -400);
    }

    const scrollYAfterWheel = await page.evaluate(() => window.scrollY);
    expect(Math.abs(scrollYAfterWheel - initialScrollY)).toBeLessThanOrEqual(4);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('floating-chat-fab')).toBeFocused();
  });

  test('navigates anchor links below sticky navbar on compact viewports', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto('/');

    await page.locator('.landing-nav-links a[href="#quickstart"]').click();
    await page.waitForTimeout(500);

    const navAndSection = await page.evaluate(() => {
      const nav = document.querySelector('.landing-nav');
      const section = document.querySelector('#quickstart');
      return {
        navBottom: nav ? nav.getBoundingClientRect().bottom : 0,
        sectionTop: section ? section.getBoundingClientRect().top : 0,
      };
    });

    expect(navAndSection.sectionTop).toBeGreaterThanOrEqual(navAndSection.navBottom - 2);
  });

  test('navigating to /app renders the Engineering Intelligence Workspace', async ({
    page,
  }) => {
    await page.goto('/app');

    await expect(page.getByTestId('aurx-workspace-root')).toBeVisible();
    await expect(
      page.getByRole('complementary', { name: 'Workspace navigation' })
    ).toBeVisible();
  });
});
