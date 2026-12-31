import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

async function openMenu(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start run", exact: true })).toBeVisible();
}

async function pressEnterOn(page: Page, target: Locator) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      await page.keyboard.press("Enter");
      return;
    }
    await page.keyboard.press("Tab");
  }
  throw new Error("Could not reach the requested control using Tab");
}

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

test("keyboard-only play can start, scan, pause, and restart a run", async ({ page }) => {
  await openMenu(page);
  const start = page.getByRole("button", { name: "Start run", exact: true });
  await pressEnterOn(page, start);

  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  const activityLog = page.getByRole("log");
  const previousActivity = await activityLog.innerText();
  await page.keyboard.press("Space");
  await expect(activityLog).not.toHaveText(previousActivity);
  await expect(activityLog).toContainText(/scan/i);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Paused", exact: true })).toBeFocused();

  const restart = page.getByRole("button", { name: "Restart", exact: true });
  await pressEnterOn(page, restart);
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(page.getByRole("log")).not.toContainText(/scan:/i);
});

test("main menu has no axe-core accessibility violations", async ({ page }) => {
  await openMenu(page);
  await expectNoA11yViolations(page);
});

test("settings have no axe-core accessibility violations", async ({ page }) => {
  await openMenu(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();

  await expect(page.getByRole("checkbox", { name: "Enable audio" })).toBeVisible();
  await expect(page.getByRole("slider", { name: /Master volume/ })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Show visual view" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Reduced motion" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("learn sounds exposes every cue accessibly", async ({ page }) => {
  await openMenu(page);
  await page.getByRole("button", { name: "Learn Sounds" }).click();
  for (const name of ["Leak hiss", "Upgrade beacon", "Aim tick", "Footstep", "Collision", "Doorway", "Cardinal heading", "Klaxon", "Pip message", "Scan", "Success", "Hub ambience", "Hydroponics ambience", "Reactor ambience", "Bio-Lab ambience", "Comms ambience"]) {
    const button = page.getByRole("button", { name, exact: true });
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute("aria-describedby", /sound-/);
  }
  await page.getByRole("button", { name: "Pip message" }).click();
  await page.getByRole("button", { name: "Stop sample" }).click();
  await expectNoA11yViolations(page);
});

test("developer tuning inputs update live and stay synchronized with JSON", async ({ page }) => {
  await page.goto("/?dev=1");
  await page.getByRole("button", { name: "Practice", exact: true }).click();
  await page.getByText("Developer tools", { exact: true }).click();
  const speed = page.getByRole("spinbutton", { name: "Move speed", exact: true });
  const json = page.getByRole("textbox", { name: "Tuning JSON" });
  await expect(speed).toHaveValue("3.5");
  await speed.fill("4.25");
  await expect.poll(async () => JSON.parse(await json.inputValue()).moveSpeed).toBe(4.25);
  const tuning = JSON.parse(await json.inputValue());
  tuning.moveSpeed = 5;
  await json.fill(JSON.stringify(tuning));
  await page.getByRole("button", { name: "Apply tuning" }).click();
  await expect(speed).toHaveValue("5");
  await page.getByRole("button", { name: "Reset tuning" }).click();
  await expect(speed).toHaveValue("3.5");
  await expectNoA11yViolations(page);
});

test("run result has no axe-core accessibility violations", async ({ page }) => {
  await openMenu(page);
  await page.getByRole("button", { name: "Start run", exact: true }).click();
  await page.getByText("On-screen buttons", { exact: true }).click();
  await page.getByRole("button", { name: "End run", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Run complete", exact: true })).toBeVisible();
  await expect(page.getByRole("paragraph").filter({ hasText: /Integrity: .*Leaks sealed: .*Average time to find:/ })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Run in progress" })).toBeVisible();
});

test("physical key codes work independently of keyboard layout", async ({ page }) => {
  await page.goto("/?dev=1");
  await page.getByRole("button", { name: "Practice", exact: true }).click();
  const game = page.getByRole("application", { name: "Station controls" });
  const log = page.getByRole("log");
  await expect(log).toContainText(/Forecast bays: .*Space scans, hold E/i);
  await page.getByText("Developer tools", { exact: true }).click();
  const player = page.locator('svg[aria-label^="Top-down debug map"] circle[fill="#a7eee1"]');
  const initialPosition = await player.getAttribute("cy");
  await game.focus();
  await game.evaluate((element) => element.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "KeyW", key: "z" })));
  await expect.poll(() => player.getAttribute("cy")).not.toBe(initialPosition);
  await game.evaluate((element) => element.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, code: "KeyW", key: "different" })));
  await page.waitForTimeout(100);
  const stoppedPosition = await player.getAttribute("cy");
  await page.waitForTimeout(150);
  expect(await player.getAttribute("cy")).toBe(stoppedPosition);
  await game.evaluate((element) => {
    element.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "Space", key: "x" }));
    element.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, code: "Space", key: "x" }));
  });
  await expect(log).toContainText(/scan:/i);
  await game.evaluate((element) => element.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "KeyC", key: "x" })));
  await expect(game.getByText("Communicator: inside")).toBeVisible();
  await game.evaluate((element) => element.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "KeyC", key: "x" })));
  await expect(game.getByText("Communicator: outside")).toBeVisible();
  await game.evaluate((element) => element.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "Escape", key: "x" })));
  await expect(page.getByRole("heading", { name: "Paused" })).toBeFocused();
});

test("on-screen buttons start collapsed and open from the keyboard without restarting", async ({ page }) => {
  await openMenu(page);
  await page.getByRole("button", { name: "Start run", exact: true }).click();
  const scan = page.getByRole("button", { name: "Scan", exact: true });
  await expect(scan).toBeHidden();
  await page.keyboard.press("Space");
  await expect(page.getByRole("log")).toContainText(/scan:/i);
  await page.getByText("On-screen buttons", { exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(scan).toBeVisible();
  await expect(page.getByRole("log")).toContainText(/scan:/i);
});

test("the sighted view fits on screen in a short, narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 620, height: 640 });
  await page.addInitScript(() => localStorage.setItem("station-blackout-settings", JSON.stringify({ visual: true })));
  await openMenu(page);
  await page.getByRole("button", { name: "Start run", exact: true }).click();
  await expect(page.locator(".visual")).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeInViewport({ ratio: 1 });
});

test("a new run gets a new map, and replay keeps it", async ({ page }) => {
  await page.addInitScript(() => { let n = 0; Math.random = () => (n = (n + 0.37) % 1); });
  await openMenu(page);
  const exportedSeed = async () => {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export run", exact: true }).click();
    return (await download).suggestedFilename();
  };
  await page.getByRole("button", { name: "Start run", exact: true }).click();
  await page.getByText("On-screen buttons", { exact: true }).click();
  const seeds: string[] = [];
  for (const next of ["Replay this map", "New run", ""]) {
    await page.getByRole("button", { name: "End run", exact: true }).click();
    seeds.push(await exportedSeed());
    if (next) await page.getByRole("button", { name: next, exact: true }).click();
  }
  expect(seeds[1]).toBe(seeds[0]);
  expect(seeds[2]).not.toBe(seeds[1]);
});
