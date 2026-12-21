import type { Page } from "@playwright/test";

export async function navigate(page: Page, name: string) {
  const shortcut = page.locator(".appNav").getByRole("button", { name, exact: true });
  if (await shortcut.isVisible()) return shortcut.click();
  await page.locator(".appNav").getByRole("button", { name: "Меню", exact: true }).click();
  await page.getByRole("dialog", { name: "Розділи CRM" }).getByRole("button", { name, exact: true }).click();
}
