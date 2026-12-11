// Run only against the explicit synthetic fixture; no real teacher key is used.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
const fixturePath = process.argv[2];
if (!fixturePath) throw Error("Pass a private synthetic fixture JSON file");
const f = JSON.parse(readFileSync(fixturePath, "utf8"));
const url = "https://chinhsi.github.io/ten-second-class/";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
try {
  const teacher = await browser.newContext();
  await teacher.addInitScript(() => localStorage.setItem("ts-language", "zh"));
  const page = await teacher.newPage();
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(30000);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  console.log("Live site opened");
  await page.getByLabel("老師登入碼／管理密碼").fill(f.teacherKeyA);
  await page.getByRole("button", { name: "進入備課" }).click();
  console.log("Teacher login submitted");
  await page.getByRole("button", { name: "Synthetic recovery verification 20261211 進行中" }).click();
  console.log("Synthetic class opened");
  await page.getByRole("row").filter({ hasText: "RECOVERY-TEST" }).getByRole("button", { name: "恢復登入", exact: true }).click();
  const input = page.getByLabel("恢復連結", { exact: true });
  await input.waitFor();
  const link = await input.inputValue();
  assert.ok(link.includes("#join=" + f.codeA + "&recover="));
  const student = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await student.addInitScript(() => localStorage.setItem("ts-language", "zh"));
  const studentPage = await student.newPage();
  studentPage.setDefaultTimeout(60000);
  studentPage.setDefaultNavigationTimeout(30000);
  studentPage.on("response", async response => {
    if (response.url().includes("/functions/v1/ten-second")) {
      const action = response.request().postDataJSON()?.action;
      console.log("Student API", action, response.status());
      if (response.status() >= 400) console.log("Student API error", await response.text());
    }
  });
  await studentPage.goto(link);
  await studentPage.getByRole("button", { name: "恢復登入", exact: true }).click();
  try {
    await studentPage.getByText("Previously saved answer for recovery verification").waitFor();
  } catch (error) {
    await studentPage.screenshot({ path: "test-results/recovery-live-failure.png", fullPage: true });
    console.log("Student screen", await studentPage.locator("body").innerText());
    throw error;
  }
  assert.equal(studentPage.url().endsWith("#join=" + f.codeA), true);
  assert.ok(await studentPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await studentPage.reload();
  await studentPage.getByText("Previously saved answer for recovery verification").waitFor();
  await studentPage.screenshot({ path: "test-results/recovery-live-restored.png", fullPage: true });
  await page.getByRole("button", { name: "隱藏連結" }).click();
  await teacher.close(); await student.close();
  writeFileSync(new URL("../reviews/student-recovery-20261211/live-browser.json", import.meta.url), JSON.stringify({
    completedAt: new Date().toISOString(), url,
    passed: ["live teacher login and own classroom", "issue link from actual student row", "new browser restores original transcript", "URL secret removed", "390px no overflow", "restored state survives reload", "isolated browser contexts closed"],
    actualPhone: false, safari: false, aiCalls: 0,
  }, null, 2));
  console.log("Live browser recovery passed; original transcript restored, reload retained, contexts closed.");
} finally { await browser.close(); }
