import { test, expect } from '@playwright/test';

test.describe('Desktop E2E (1280x800)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('expanded 3-pane workspace, collapsible sidebar, Enter/Shift+Enter/Escape layering, streaming & side-panel Citation Inspector, and Light/Dark theme', async ({
    page,
  }) => {
    await page.goto('/');

    await page.getByTestId('floating-chat-fab').click();
    const dialog = page.getByTestId('floating-chat-dialog');
    await expect(dialog).toBeVisible();

    const aurxRoot = page.getByTestId('aurx-chat-root');
    await expect(aurxRoot).toHaveAttribute('data-viewport', 'mobile');

    await page.getByTestId('floating-chat-expand').click();
    await expect(aurxRoot).toHaveAttribute('data-viewport', 'desktop');

    // Toggle collapsible sidebar
    const toggleSidebarBtn = page.getByRole('button', {
      name: 'Toggle chat history',
    });
    await toggleSidebarBtn.click();
    await toggleSidebarBtn.click();

    // Shift+Enter inserts newline without submitting
    const input = page.getByLabel('Message input');
    await input.click();
    await input.fill('How do I configure webhook retries?');
    await input.press('Shift+Enter');
    await expect(input).toHaveValue('How do I configure webhook retries?\n');

    // Enter submits
    await input.press('Enter');

    const completedAssistant = page
      .locator('.aurx-message--assistant[data-status="complete"]')
      .last();
    await expect(completedAssistant).toBeVisible({ timeout: 15_000 });

    // Click first citation chip to open side-panel Citation Inspector
    const firstCitation = completedAssistant
      .locator('.aurx-citation-chip')
      .first();
    await expect(firstCitation).toBeVisible();
    await firstCitation.click();

    const inspector = page.getByTestId('aurx-citation-inspector');
    await expect(inspector).toBeVisible();
    await expect(inspector).toHaveAttribute('data-presentation', 'side-panel');

    // Escape closes desktop Citation Inspector without closing expanded dialog
    await page.keyboard.press('Escape');
    await expect(inspector).toBeHidden();
    await expect(dialog).toBeVisible();

    // Second Escape closes the expanded dialog
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Toggle Light/Dark theme
    const landingRoot = page.getByTestId('aurx-landing-root');
    await expect(landingRoot).toHaveAttribute('data-theme', 'light');
    await page.getByTestId('landing-theme-toggle').click();
    await expect(landingRoot).toHaveAttribute('data-theme', 'dark');
  });
});
