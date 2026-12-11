import { test, expect } from "@playwright/test";
const endpoint = "**/functions/v1/ten-second";
const secret = "c".repeat(64);
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ts-language", "zh"));
});
test("teacher privately issues a recovery link; hide and class change clear it", async ({ page }) => {
  const classes = [{ id: "c", code: "ABC123", title: "測試課堂", status: "active" },
    { id: "other", code: "OTHER1", title: "另一堂課", status: "draft" }];
  await page.route(endpoint, async route => {
    const b = route.request().postDataJSON();
    let data: any = {};
    if (b.action === "classes") data = classes;
    if (b.action === "dashboard") data = { questions: [], responses: [],
      members: b.classId === "c" ? [{ id: "m", name: "測試學生", student_id: "TEST" }] : [] };
    if (b.action === "issue_member_recovery") {
      expect(b.id).toBe("m"); expect(b.owner).toBe("teacher-code");
      data = { code: "ABC123", recovery: secret, expiresAt: new Date(Date.now() + 900000).toISOString() };
    }
    await route.fulfill({ json: data });
  });
  await page.goto("/ten-second-class/");
  await page.getByLabel("老師登入碼／管理密碼").fill("teacher-code");
  await page.getByRole("button", { name: "進入備課" }).click();
  await page.getByRole("button", { name: "測試課堂 進行中" }).click();
  await page.getByRole("button", { name: "恢復登入", exact: true }).click();
  await expect(page.getByLabel("恢復連結", { exact: true })).toHaveValue(new RegExp(`#join=ABC123&recover=${secret}$`));
  await expect(page.getByRole("region", { name: "學生登入恢復" })).toContainText("測試學生 (TEST)");
  await page.screenshot({ path: "test-results/recovery-teacher.png", fullPage: true });
  await page.getByRole("button", { name: "隱藏連結" }).click();
  await expect(page.getByLabel("恢復連結", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "恢復登入", exact: true }).click();
  await page.getByRole("button", { name: "另一堂課 備課中" }).click();
  await expect(page.getByLabel("恢復連結", { exact: true })).toHaveCount(0);
});
test("new browser restores saved response, removes secret from URL and survives reload", async ({ page }) => {
  const calls: any[] = [];
  await page.route(endpoint, async route => {
    const b = route.request().postDataJSON(); calls.push(b);
    let data: any = {};
    if (b.action === "peek") data = { title: "測試課堂", status: "active" };
    if (b.action === "recover_member") {
      expect(b.recovery).toBe(secret); expect(b.token.length).toBeGreaterThanOrEqual(32);
      data = { id: "m", name: "測試學生", student_id: "TEST" };
    }
    if (b.action === "state") data = { class: { title: "測試課堂", status: "active" },
      member: { name: "測試學生" }, questions: [{ id: "q", mode: "answer", prompt: "測試問題", status: "closed" }],
      responses: [{ id: "r", question_id: "q", status: "done", result: { transcript: "之前的答案仍在", score: 4, feedback: "原有回饋" } }] };
    await route.fulfill({ json: data });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/ten-second-class/#join=ABC123&recover=${secret}`);
  await expect(page.getByRole("button", { name: "恢復登入", exact: true })).toBeEnabled();
  expect(calls.filter(b => b.action === "recover_member")).toHaveLength(0);
  await page.screenshot({ path: "test-results/recovery-student.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "恢復登入", exact: true }).click();
  await expect(page).toHaveURL(/#join=ABC123$/);
  await expect(page.getByText("之前的答案仍在")).toBeVisible();
  const restoredToken = await page.evaluate(() => localStorage.getItem("ts-token-ABC123"));
  await page.reload();
  await expect(page.getByText("之前的答案仍在")).toBeVisible();
  expect(calls.filter(b => b.action === "recover_member")).toHaveLength(1);
  expect(calls.filter(b => b.action === "state").every(b => b.token === restoredToken)).toBe(true);
  expect(calls.filter(b => b.action === "join")).toHaveLength(0);
});
test("expired recovery stays on recovery form with teacher instructions", async ({ page }) => {
  await page.route(endpoint, async route => {
    const b = route.request().postDataJSON();
    await route.fulfill(b.action === "recover_member" ? { status: 403, json: { error: "恢復連結已失效或已使用，請向老師索取新連結。" } }
      : { json: { title: "測試課堂", status: "active" } });
  });
  await page.goto(`/ten-second-class/#join=ABC123&recover=${secret}`);
  await page.getByRole("button", { name: "恢復登入", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("請向老師索取新連結");
  expect(await page.evaluate(() => localStorage.getItem("ts-joined-ABC123"))).toBeNull();
  await expect(page.getByRole("button", { name: "恢復登入", exact: true })).toBeEnabled();
});
