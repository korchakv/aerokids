import { navigate } from "./navigation";
// Stage 3 regression: paginated registries must remain stable on desktop and mobile.
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("crm-config-error")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Увійдіть у CRM" })).toBeVisible();
  await page.getByLabel("Email").fill("owner@smoke.test");
  await page.getByLabel("Пароль").fill("smoke-test-password-123");
  await page.getByRole("button", { name: "Увійти" }).click();
  await expect(page.getByText("Дашборд", { exact: true }).first()).toBeVisible();
}

test("owner can sign in and see the real smoke lead", async ({ page }) => {
  await login(page);
  await navigate(page, "Заявки");
  const smokeLead = page.getByText(/Test Child/).first();
  await expect(smokeLead).toBeVisible();
  await expect(page.getByText(/Марта/)).toHaveCount(0);
  await smokeLead.click();
  await expect(page.getByTestId("lead-drawer")).toBeVisible();
  await page.getByTestId("lead-drawer").getByRole("button", { name: "Закрити картку заявки" }).click();
  await expect(page.getByTestId("lead-drawer")).toHaveCount(0);
});

test("moving a lead to waiting does not start enrollment", async ({ page }) => {
  const isMobile = (page.viewportSize()?.width ?? 1280) <= 500;
  test.skip(isMobile, "Mobile cards do not expose a manual status menu.");

  await login(page);

  const uniqueSuffix = Array.from({ length: 8 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");
  const childName = `Waitlist ${uniqueSuffix}`;
  const childPhone = `+38067${Math.floor(1_000_000 + Math.random() * 9_000_000)}`;
  const intake = await page.evaluate(async ({ childName, childPhone }) => {
    const session = JSON.parse((sessionStorage.getItem("school-crm-session") ?? localStorage.getItem("school-crm-session")) ?? "null");
    const response = await fetch("/api/intake", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.accessToken}`,
        "X-Organization-Id": session.organizationId,
      },
      body: JSON.stringify({
        child_first_name: childName,
        child_age: 9,
        contact_name: "Тестова мама",
        phone: childPhone,
        source: "phone",
      }),
    });
    return { status: response.status };
  }, { childName, childPhone });
  expect(intake.status).toBe(201);

  await page.reload();
  await expect(page.getByText("Дашборд", { exact: true }).first()).toBeVisible();
  await navigate(page, "Заявки");

  const newColumn = page.locator(".kanbanColumn.column-new");
  const waitingColumn = page.locator(".kanbanColumn.column-waiting");
  const card = newColumn.locator(".leadKanbanCard").filter({ hasText: childName });
  await expect(card).toBeVisible();

  const transitionResponse = page.waitForResponse((response) =>
    response.url().includes("/crm-status") && response.request().method() === "PATCH"
  );
  await card.dragTo(waitingColumn.locator(".kanbanColumnHead"));
  expect((await transitionResponse).ok()).toBeTruthy();
  const waitingCard = waitingColumn.locator(".leadKanbanCard").filter({ hasText: childName });
  await expect(waitingCard).toBeVisible();
  await expect(page.getByTestId("lead-enrollment-workflow")).toHaveCount(0);

  await expect(page.getByTestId("lead-drawer")).toHaveCount(0);
  await waitingCard.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("lead-drawer")).toBeVisible();
  await page.locator(".mobileLeadPrimaryAction").click();
  await expect(page.getByTestId("lead-enrollment-workflow")).toBeVisible();
  const planner = page.getByTestId("personal-schedule");
  await expect(planner.getByLabel("Частота")).toBeVisible();
  await page.getByLabel("Спосіб зарахування").selectOption("individual");
  await expect(planner).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Зарахувати без групи" })).toBeVisible();
  await page.getByLabel("Спосіб зарахування").selectOption("schedule");
  await planner.getByLabel("Частота").selectOption("1");
  await planner.getByRole("button", { name: "Гнучкий" }).click();
  await expect(planner.getByText(/Постійне місце не резервується/)).toBeVisible();
});

test("mobile lead card has no status menu", async ({ page }) => {
  const isMobile = (page.viewportSize()?.width ?? 1280) <= 500;
  test.skip(!isMobile, "Mobile-only status menu check.");

  await login(page);
  await navigate(page, "Заявки");
  await page.getByText(/Test Child/).first().click();

  const leadDrawer = page.getByTestId("lead-drawer");
  await expect(leadDrawer).toBeVisible();
  await expect(leadDrawer.getByLabel("Статус")).toHaveCount(0);
  await expect(leadDrawer.locator(".mobileLeadStatusTrigger, .desktopLeadStatus")).toHaveCount(0);
  await leadDrawer.locator(".mobileLeadMoreAction").click();
  await expect(leadDrawer.getByRole("button", { name: "Перемістити заявку" })).toHaveCount(0);
});

test("a scheduled trial date and time can be edited from the lead card", async ({ page }) => {
  await login(page);

  const suffix = Array.from({ length: 8 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");
  const childName = "Editable Trial " + suffix;
  const childPhone = "+38067" + String(Math.floor(1_000_000 + Math.random() * 9_000_000));
  const setup = await page.evaluate(async ({ childName, childPhone }) => {
    const session = JSON.parse((sessionStorage.getItem("school-crm-session") ?? localStorage.getItem("school-crm-session")) ?? "null");
    const headers = {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.accessToken,
      "X-Organization-Id": session.organizationId,
    };
    const intakeResponse = await fetch("/api/intake", {
      method: "POST",
      headers,
      body: JSON.stringify({
        child_first_name: childName,
        child_age: 9,
        contact_name: "Тестова мама",
        phone: childPhone,
        source: "phone",
      }),
    });
    const intake = await intakeResponse.json();
    if (!intakeResponse.ok) return { status: intakeResponse.status };
    const starts = new Date();
    starts.setDate(starts.getDate() + 3);
    starts.setHours(17, 0, 0, 0);
    const trialResponse = await fetch("/api/trial-lessons", {
      method: "POST",
      headers,
      body: JSON.stringify({ student_id: intake.student_id, location_id: null, starts_at: starts.toISOString() }),
    });
    return { status: trialResponse.status };
  }, { childName, childPhone });
  expect(setup.status).toBe(201);

  await page.reload();
  await expect(page.getByText("Дашборд", { exact: true }).first()).toBeVisible();
  await navigate(page, "Заявки");
  const trialCard = page.locator(".kanbanColumn.column-trial .leadKanbanCard").filter({ hasText: childName });
  await expect(trialCard).toBeVisible();
  await trialCard.click();

  const drawer = page.getByTestId("lead-drawer");
  const isMobile = (page.viewportSize()?.width ?? 1280) <= 500;
  if (isMobile) {
    await drawer.locator(".mobileLeadMoreAction").click();
    await page.getByRole("button", { name: /Перенести пробне/ }).click();
  } else {
    await drawer.getByRole("button", { name: "Змінити дату, час і локацію пробного" }).click();
  }
  const time = drawer.locator("#lead-trial-workflow .dateTimeEditor select");
  await expect(time).toBeVisible();
  await time.selectOption("18:00");

  const update = page.waitForResponse((response) =>
    response.url().includes("/trial-lessons/")
      && !response.url().includes("/complete")
      && response.request().method() === "PATCH"
  );
  await drawer.getByRole("button", { name: "Підтвердити пробне" }).click();
  expect((await update).ok()).toBeTruthy();
  await expect(drawer.locator(".trialSummary")).toContainText("18:00");
});

test("mobile shell does not overflow horizontally", async ({ page }) => {
  await login(page);
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 2);
});


test("owner can open extracted CRM creation dialogs", async ({ page }) => {
  await login(page);

  await page.getByRole("button", { name: "Нова заявка" }).click();
  await expect(page.getByTestId("lead-create-dialog")).toBeVisible();
  await page.getByRole("button", { name: "Закрити нову заявку" }).click();
  await expect(page.getByTestId("lead-create-dialog")).toHaveCount(0);

  await navigate(page, "Працівники");
  await page.getByRole("button", { name: "Додати працівника", exact: true }).click();
  await expect(page.getByTestId("staff-create-dialog")).toBeVisible();
  await page.getByRole("button", { name: "Закрити нового працівника" }).click();

  await page.getByRole("button", { name: "Запросити в CRM" }).click();
  await expect(page.getByTestId("invite-dialog")).toBeVisible();
  await page.getByRole("button", { name: "Закрити запрошення" }).click();

  await navigate(page, "Локації");
  await page.getByRole("button", { name: "Додати локацію" }).click();
  await expect(page.getByTestId("location-dialog")).toBeVisible();
  await page.getByRole("button", { name: "Закрити локацію" }).click();

  await navigate(page, "Групи");
  await expect(page.getByTestId("groups-workspace")).toBeVisible();
  const groupsWorkspace = page.getByTestId("groups-workspace");
  await groupsWorkspace.getByRole("button", { name: "Нова група", exact: true }).click();
  await expect(page.getByTestId("group-create-dialog")).toBeVisible();
  await page.getByRole("button", { name: "Закрити створення групи" }).click();
});

test("owner can open modular students workspace", async ({ page }) => {
  await login(page);
  await navigate(page, "Учні");
  await expect(page.getByTestId("students-workspace")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Учні ·/ })).toBeVisible();
});

test("owner can open modular groups workspace", async ({ page }) => {
  await login(page);
  await navigate(page, "Групи");
  await expect(page.getByTestId("groups-workspace")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Активні групи" })).toBeVisible();
  const groupCards = page.locator(".groupCardButton");
  await expect(page.getByText("Завантаження груп…", { exact: true })).toHaveCount(0);
  if (await groupCards.count() === 0) {
    await page.getByRole("button", { name: "Нова група" }).click();
    await expect(page.getByRole("heading", { name: "Створити групу" })).toBeVisible();
    await page.getByLabel("Назва групи").fill(`Smoke Group ${Date.now()}`);
    await page.getByRole("button", { name: "Створити групу", exact: true }).click();
    await expect(page.getByTestId("group-create-dialog")).toHaveCount(0);
    await expect(groupCards.first()).toBeVisible();
  }
  await groupCards.first().click();
  await expect(page.getByTestId("group-detail-drawer")).toBeVisible();
  await page.getByTestId("group-detail-drawer").getByRole("button", { name: "До списку груп" }).click();
  await expect(page.getByTestId("group-detail-drawer")).toHaveCount(0);
});

test("owner can open modular schedule workspace", async ({ page }) => {
  await login(page);
  await navigate(page, "Розклад");
  await expect(page.getByTestId("schedule-workspace")).toBeVisible();
  const calendarDays = page.locator(".scheduleWeekClear .scheduleDay");
  await expect(calendarDays).toHaveCount(7);
  const dayFlags = await calendarDays.evaluateAll((elements) => elements.map((element) => ({
    today: element.classList.contains("today"),
    past: element.classList.contains("past"),
  })));
  const todayIndex = dayFlags.findIndex((day) => day.today);
  expect(todayIndex).toBeGreaterThanOrEqual(0);
  expect(dayFlags.filter((day) => day.today)).toHaveLength(1);
  dayFlags.forEach((day, index) => expect(day.past).toBe(index < todayIndex));
  await expect(page.locator(".scheduleDay.today .scheduleDayHead em")).toHaveText("Сьогодні");
  const openCreationMenu = page.getByRole("button", { name: "Додати заняття або розклад" });
  await expect(openCreationMenu).toBeVisible();
  await openCreationMenu.click();
  await expect(page.getByRole("dialog", { name: "Додати заняття або розклад" })).toBeVisible();
  await expect(page.getByLabel("Тип створення")).toHaveValue("lesson");
  const currentDate = await page.evaluate(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  });
  await expect(page.getByLabel("Дата і час: дата", { exact: true })).toHaveValue(currentDate);
  await page.getByLabel("Тип створення").selectOption("recurring");
  const scheduleRows = page.locator(".slotRow");
  await expect(scheduleRows).toHaveCount(1);
  await page.getByRole("button", { name: "Додати день" }).click();
  await expect(scheduleRows).toHaveCount(2);
  await scheduleRows.nth(0).locator("select").nth(0).selectOption("1");
  await scheduleRows.nth(0).locator("select").nth(1).selectOption("17:30");
  await scheduleRows.nth(1).locator("select").nth(0).selectOption("4");
  await scheduleRows.nth(1).locator("select").nth(1).selectOption("18:45");
  await expect(scheduleRows.nth(0).locator("select").nth(1)).toHaveValue("17:30");
  await expect(scheduleRows.nth(1).locator("select").nth(1)).toHaveValue("18:45");
});

test("group creation can omit schedule or set several different slots", async ({ page }) => {
  await login(page);
  const location = await page.evaluate(async (name) => {
    const key = "school-crm-session";
    const session = JSON.parse(sessionStorage.getItem(key) ?? localStorage.getItem(key) ?? "null");
    const result = await fetch("/api/locations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.accessToken}`,
        "X-Organization-Id": session.organizationId,
      },
      body: JSON.stringify({ name }),
    });
    return { status: result.status, data: await result.json() };
  }, `Schedule room ${randomUUID()}`);
  expect(location.status).toBe(201);
  await page.reload();
  await navigate(page, "Групи");
  await expect(page.getByTestId("groups-workspace")).toBeVisible();
  await page.getByRole("button", { name: "Нова група" }).click();
  const dialog = page.getByTestId("group-create-dialog");
  await expect(dialog.getByRole("heading", { name: "Створити групу" })).toBeVisible();
  await dialog.getByLabel(/Локація/).selectOption("");
  const scheduleButton = dialog.getByRole("button", { name: "Додати розклад", exact: true });
  await expect(scheduleButton).toBeVisible();
  await expect(dialog.locator(".slotEditor")).toHaveCount(0);

  await dialog.getByLabel("Назва групи").fill(`No Schedule ${randomUUID()}`);
  const withoutSchedule = page.waitForResponse((response) =>
    response.url().includes("/groups/form") && response.request().method() === "POST"
  );
  await dialog.getByRole("button", { name: "Створити групу", exact: true }).click();
  const emptyScheduleResponse = await withoutSchedule;
  expect(emptyScheduleResponse.ok()).toBeTruthy();
  expect(emptyScheduleResponse.request().postDataJSON()).toMatchObject({
    location_id: null,
    schedule_slots: [],
  });
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "Нова група" }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/Локація/).selectOption(location.data.id);
  await scheduleButton.click();
  const rows = dialog.locator(".slotRow");
  await expect(rows).toHaveCount(1);
  await dialog.getByRole("button", { name: "Прибрати", exact: true }).click();
  await expect(dialog.locator(".slotEditor")).toHaveCount(0);
  await scheduleButton.click();
  await expect(rows).toHaveCount(1);
  await dialog.getByRole("button", { name: "Додати день" }).click();
  await expect(rows).toHaveCount(2);
  await rows.nth(0).locator("select").nth(0).selectOption("1");
  await rows.nth(0).locator("select").nth(1).selectOption("17:30");
  await rows.nth(0).locator("select").nth(2).selectOption("45");
  await rows.nth(1).locator("select").nth(0).selectOption("4");
  await rows.nth(1).locator("select").nth(1).selectOption("18:45");
  await rows.nth(1).locator("select").nth(2).selectOption("75");
  await dialog.getByLabel("Назва групи").fill(`Optional Schedule ${randomUUID()}`);
  const withSchedule = page.waitForResponse((response) =>
    response.url().includes("/groups/form") && response.request().method() === "POST"
  );
  await dialog.getByRole("button", { name: "Створити групу", exact: true }).click();
  const scheduleResponse = await withSchedule;
  expect(scheduleResponse.request().postDataJSON().location_id).toBe(location.data.id);
  const scheduleResponseBody = await scheduleResponse.text();
  expect(scheduleResponse.status(), scheduleResponseBody).toBe(201);
  expect(scheduleResponse.request().postDataJSON().schedule_slots).toEqual([
    { weekday: 1, start_time: "17:30", duration_minutes: 45 },
    { weekday: 4, start_time: "18:45", duration_minutes: 75 },
  ]);
  await expect(dialog).toHaveCount(0);
});

test("owner can open modular attendance workspace", async ({ page }) => {
  await login(page);
  await navigate(page, "Відвідування");
  await expect(page.getByTestId("attendance-workspace")).toBeVisible();
});

test("owner can open modular payments workspace", async ({ page }) => {
  await login(page);
  await navigate(page, "Оплати");
  await expect(page.getByTestId("payments-workspace")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Оплати учнів" })).toBeVisible();

  await page.getByRole("button", { name: "Новий тариф" }).click();
  await expect(page.getByTestId("plan-dialog")).toBeVisible();
  await page.getByTestId("plan-dialog").getByRole("button", { name: "Закрити", exact: true }).click();
  await expect(page.getByTestId("plan-dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Нарахування" }).click();
  await expect(page.getByTestId("payment-create-dialog")).toBeVisible();
  await page.getByTestId("payment-create-dialog").getByRole("button", { name: "Закрити", exact: true }).click();
  await expect(page.getByTestId("payment-create-dialog")).toHaveCount(0);
});

test("owner can open modular staff locations and settings workspaces", async ({ page }) => {
  await login(page);

  await navigate(page, "Працівники");
  await expect(page.getByRole("heading", { name: "Працівники", level: 1 })).toBeVisible();
  await page.locator(".staffButton").first().click();
  await expect(page.getByTestId("staff-drawer")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Обов’язки" })).toBeVisible();
  await page.getByTestId("staff-drawer").getByRole("button", { name: "Закрити", exact: true }).click();
  await expect(page.getByTestId("staff-drawer")).toHaveCount(0);

  await navigate(page, "Локації");
  await expect(page.getByRole("heading", { name: "Локації школи" })).toBeVisible();

  await navigate(page, "Налаштування");
  await expect(page.getByRole("heading", { name: "Основні налаштування" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Вигляд інтерфейсу" })).toBeVisible();

  await navigate(page, "Звіти");
  await expect(page.getByRole("heading", { name: "Заявка → учень" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Оплати" })).toBeVisible();
});


test("student and group registries use database-backed page search", async ({ page }) => {
  await login(page);

  await navigate(page, "Учні");
  await expect(page.getByTestId("students-workspace")).toBeVisible();
  const studentRequest = page.waitForResponse((response) =>
    response.url().includes("/workspace/students/page") && response.request().method() === "GET"
  );
  await page.getByTestId("students-workspace").locator(".registrySearch input").fill("definitely-no-student");
  expect((await studentRequest).ok()).toBeTruthy();
  await expect(page.getByTestId("students-workspace").getByText("За цим фільтром учнів немає.")).toBeVisible();

  await navigate(page, "Групи");
  await expect(page.getByTestId("groups-workspace")).toBeVisible();
  const groupRequest = page.waitForResponse((response) =>
    response.url().includes("/workspace/groups/page") && response.request().method() === "GET"
  );
  await page.getByTestId("groups-workspace").locator(".registrySearch input").fill("definitely-no-group");
  expect((await groupRequest).ok()).toBeTruthy();
  await expect(page.getByTestId("groups-workspace").getByText("За пошуком груп не знайдено")).toBeVisible();

  const paymentPageRequest = page.waitForResponse((response) =>
    response.url().includes("/payments/page") && response.request().method() === "GET"
  );
  await navigate(page, "Оплати");
  expect((await paymentPageRequest).ok()).toBeTruthy();
  const paymentSearchRequest = page.waitForResponse((response) =>
    response.url().includes("/payments/page")
      && new URL(response.url()).searchParams.get("q") === "definitely-no-payment"
  );
  await page.getByTestId("payments-search").fill("definitely-no-payment");
  expect((await paymentSearchRequest).ok()).toBeTruthy();
  await expect(page.getByTestId("payments-workspace").getByText("За цим фільтром оплат не знайдено.")).toBeVisible();
});

test("no-show follow-up and close actions open, save, and close correctly", async ({ page }) => {
  await login(page);

  const suffix = Array.from({ length: 8 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");
  const childName = "NoShow " + suffix;
  const childPhone = "+38067" + String(Math.floor(1_000_000 + Math.random() * 9_000_000));
  const setup = await page.evaluate(async ({ childName, childPhone }) => {
    const session = JSON.parse((sessionStorage.getItem("school-crm-session") ?? localStorage.getItem("school-crm-session")) ?? "null");
    const headers = {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.accessToken,
      "X-Organization-Id": session.organizationId,
    };
    const intakeResponse = await fetch("/api/intake", {
      method: "POST",
      headers,
      body: JSON.stringify({
        child_first_name: childName,
        child_age: 9,
        contact_name: "Тестова мама",
        phone: childPhone,
        source: "phone",
      }),
    });
    const intakeText = await intakeResponse.text();
    const intake = intakeText ? JSON.parse(intakeText) : {};
    if (!intakeResponse.ok) return { intake: intakeResponse.status, detail: intakeText };
    const starts = new Date();
    starts.setDate(starts.getDate() - 1);
    starts.setHours(17, 0, 0, 0);
    const trialResponse = await fetch("/api/trial-lessons", {
      method: "POST",
      headers,
      body: JSON.stringify({ student_id: intake.student_id, location_id: null, starts_at: starts.toISOString() }),
    });
    const trial = await trialResponse.json();
    if (!trialResponse.ok) return { intake: intakeResponse.status, trial: trialResponse.status };
    const noShowResponse = await fetch("/api/trial-lessons/" + trial.id + "/complete", {
      method: "PATCH",
      headers,
      body: JSON.stringify({ status: "no_show", teacher_notes: "Не змогли приїхати" }),
    });
    return {
      intake: intakeResponse.status,
      trial: trialResponse.status,
      noShow: noShowResponse.status,
    };
  }, { childName, childPhone });
  expect(setup, JSON.stringify(setup)).toEqual({ intake: 201, trial: 201, noShow: 200 });

  await page.reload();
  await expect(page.getByText("Дашборд", { exact: true }).first()).toBeVisible();
  await navigate(page, "Заявки");
  const noShowLead = page.locator(".kanbanColumn.column-no_show .leadKanbanCard").filter({ hasText: childName });
  await expect(noShowLead).toBeVisible();
  await noShowLead.click();

  const drawer = page.getByTestId("lead-drawer");
  const followUp = drawer.locator("#lead-followup-workflow");
  await drawer.locator(".noShowCard").getByRole("button", { name: "Передзвонити пізніше", exact: true }).click();
  await expect(followUp).toBeVisible();
  await followUp.getByLabel("Наступний контакт: дата").fill(await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() + 2);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  }));
  await followUp.getByLabel("Час").selectOption("11:00");
  const followUpSaved = page.waitForResponse((response) =>
    response.url().includes("/lead-outcome") && response.request().method() === "PATCH"
  );
  await followUp.getByRole("button", { name: "Зберегти нагадування" }).click();
  expect((await followUpSaved).ok()).toBeTruthy();
  await expect(followUp).toHaveCount(0);

  const closeForm = drawer.locator("#lead-close-workflow");
  await drawer.locator(".noShowCard").getByRole("button", { name: "Закрити заявку", exact: true }).click();
  await expect(closeForm).toBeVisible();
  await expect(closeForm.locator("select").first()).toHaveValue("no_response");
  const closed = page.waitForResponse((response) =>
    response.url().includes("/lead-outcome") && response.request().method() === "PATCH"
  );
  await closeForm.getByRole("button", { name: "Закрити заявку", exact: true }).click();
  expect((await closed).ok()).toBeTruthy();
  await expect(drawer.locator(".closedLeadBox")).toContainText("Не відповідає");
});

test("shared headers stay compact and controls remain accessible", async ({ page }) => {
  await login(page);
  const header = page.locator(".shell > main > header");
  for (const name of ["Дашборд", "Заявки", "Учні", "Групи", "Розклад", "Відвідування", "Оплати"]) {
    await navigate(page, name);
    await expect(header.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect.poll(() => header.evaluate(el => {
      const title = el.querySelector(".headerTitleBar")!.getBoundingClientRect();
      const actions = el.querySelector(".headerActions")!.getBoundingClientRect();
      return {
        row: getComputedStyle(el).flexDirection,
        aligned: Math.abs((title.top + title.height / 2) - (actions.top + actions.height / 2)) < 4,
        fits: el.scrollWidth <= el.clientWidth + 2,
        compact: el.getBoundingClientRect().height <= 64,
      };
    })).toEqual({ row: "row", aligned: true, fits: true, compact: true });
  }
  await header.getByRole("button", { name: "Пошук у CRM" }).click();
  await expect(header.getByRole("textbox", { name: "Глобальний пошук" })).toBeVisible();
  await header.getByRole("button", { name: "Закрити пошук" }).click();

  await navigate(page, "Учні");
  const studentHeader = page.locator(".studentRegistryHead");
  await expect(studentHeader.getByPlaceholder("Ім’я або телефон")).toBeVisible();
  await expect(studentHeader.getByRole("button", { name: "Помилки в контактах" })).toBeVisible();
  await expect(studentHeader.locator(".registryToolbar")).toHaveCount(1);
  await expect.poll(() => studentHeader.evaluate(el => getComputedStyle(el).flexDirection)).toBe("row");
});

test("compact navigation and dialogs work with keyboard and touch", async ({ page }) => {
  await login(page);
  const nav = page.locator(".appNav");
  await expect.poll(() => nav.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
  const open = page.getByRole("button", { name: "Нова заявка", exact: true });
  await open.click();
  const drawer = page.getByRole("dialog", { name: "Нова заявка" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Закрити нову заявку" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await navigate(page, "Оплати");
  await expect(page.locator(".headerPrimaryAction")).toHaveCount(0);
  await expect(page.locator(".shell > main > header h1")).toHaveText("Оплати");
  await page.getByRole("button", { name: "Нарахування", exact: true }).click();
  const billing = page.getByRole("dialog", { name: "Нове нарахування" });
  await expect(billing).toBeVisible();
  // Simulate a workflow step unmounting the button that held focus.
  await billing.evaluate(el => (el.ownerDocument.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("payment-create-dialog")).toHaveCount(0);
});

test("one overdue invoice is counted once and visible with zero paid visits", async ({ page }) => {
  const sid = "billing-sample";
  await page.route("**/reports/overview", async route => {
    const response = await route.fetch();
    const report = await response.json();
    report.payments = { paid_count: 0, paid_minor: 0, pending_count: 1, pending_minor: 200000,
      overdue_count: 1, overdue_minor: 200000 };
    await route.fulfill({ response, json: report });
  });
  await page.route("**/billing/control", route => route.fulfill({ json: {
    rows: [], balances: { [sid]: 0 }, today: "2026-12-22", review: [],
    states: { [sid]: { label: "Прострочено", balance: 0, overdue: true, open_count: 1, amount: 200000 } },
    checks: [{ student_id: sid, name: "Учень тест", reasons: ["Неоплачений попередній рахунок"] }]
  }}));
  await page.route("**/payments/page?*", route => route.fulfill({ json: { total: 1, items: [{
    id: "sample-receipt", student_id: sid, student_name: "Учень тест", status: "pending",
    due_date: "2026-12-21", amount_minor: 200000, balance_minor: 200000, adjusted_amount_minor: 200000,
    paid_minor: 0, refunded_minor: 0, credit_minor: 0
  }] }}));
  await login(page);
  await navigate(page, "Оплати");
  await expect(page.locator(".paymentStats article").nth(1).locator("strong")).toHaveText(/2\s?000/);
  await expect(page.locator(".paymentStats article").nth(1).locator("small")).toContainText("1 ");
  await expect(page.locator(".paymentRow .paymentStatus")).toHaveText("Прострочено");
  await expect(page.locator(".billingLine")).toContainText("0 зан.");
  await page.getByRole("button", {name: /Потребують перевірки/}).click();
  await expect(page.getByText("Неоплачений попередній рахунок")).toBeVisible();
});
