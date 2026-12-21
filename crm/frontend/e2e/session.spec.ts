import { expect, test, type Page } from "@playwright/test";

const key = "school-crm-session";

async function login(page: Page, remember = true) {
  await page.goto("/");
  await page.getByLabel("Email").fill("owner@smoke.test");
  await page.getByLabel("Пароль").fill("smoke-test-password-123");
  if (!remember) await page.getByLabel("Залишатися в системі на цьому пристрої").uncheck();
  await page.getByRole("button", { name: "Увійти", exact: true }).click();
  await expect(page.getByText("Дашборд", { exact: true }).first()).toBeVisible();
}

test("remembered login survives closing and reopening the tab", async ({ page, context }) => {
  await login(page);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).not.toBeNull();
  await page.close();
  const next = await context.newPage();
  await next.goto("/");
  await expect(next.getByText("Дашборд", { exact: true }).first()).toBeVisible();
  await expect(next.getByRole("heading", { name: "Увійдіть у CRM" })).toHaveCount(0);
});

test("expired remembered access token is refreshed on reopening", async ({ page }) => {
  await login(page);
  const refreshToken = await page.evaluate(key => {
    const saved = JSON.parse(localStorage.getItem(key)!);
    const [header, body, signature] = saved.accessToken.split(".");
    const payload = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/")));
    payload.exp = 1;
    saved.accessToken = [header, btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), signature].join(".");
    localStorage.setItem(key, JSON.stringify(saved));
    return saved.refreshToken;
  }, key);
  expect(refreshToken).toBeTruthy();
  const refreshed = page.waitForResponse(response => response.url().endsWith("/auth/refresh") && response.status() === 200);
  await page.reload();
  await refreshed;
  await expect(page.getByText("Дашборд", { exact: true }).first()).toBeVisible();
  await expect.poll(() => page.evaluate(key => {
    const token = JSON.parse(localStorage.getItem(key)!).accessToken;
    return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp;
  }, key)).toBeGreaterThan(1);
});

test("non-remembered expired session shows login when returning to the tab", async ({ page }) => {
  await login(page, false);
  const expiresAt = await page.evaluate(key => {
    const session = JSON.parse(sessionStorage.getItem(key)!);
    return JSON.parse(atob(session.accessToken.split(".")[1])).exp * 1000;
  }, key);
  await page.clock.install();
  await page.clock.setSystemTime(expiresAt + 1000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("heading", { name: "Увійдіть у CRM" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Сесія завершилася");
  expect(await page.evaluate(key => sessionStorage.getItem(key), key)).toBeNull();
});

test("authenticated 401 displays login instead of leaving editable CRM open", async ({ page }) => {
  await login(page);
  await page.route("**/api/workspace/students/page**", route => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ detail: "Invalid token" }) }));
  await page.getByText("Учні", { exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Увійдіть у CRM" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Сесія завершилася");
});

test("temporary server failure does not discard the saved login", async ({ page }) => {
  await login(page);
  await page.route("**/api/auth/me", route => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Service unavailable" }) }));
  await page.reload();
  await expect(page.getByText("Дашборд", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Увійдіть у CRM" })).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).not.toBeNull();
});

test("manual logout removes remembered login", async ({ page }) => {
  await login(page);
  const logout = page.waitForResponse(response => response.url().endsWith("/auth/logout") && response.status() === 204);
  const menu = page.locator(".appNav .navMore");
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("button", { name: "Вийти", exact: true }).filter({ visible: true }).click();
  await logout;
  await expect(page.getByRole("heading", { name: "Увійдіть у CRM" })).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBeNull();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Увійдіть у CRM" })).toBeVisible();
});
