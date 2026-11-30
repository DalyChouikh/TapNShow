import { addMonths, format } from "date-fns";
import { expect, test } from "./helpers/test";
import { createWorkspace } from "./helpers/meetings";
import { seedSender } from "./helpers/seed-sender";

// #435: on a 320 x 568 phone the panels opened above their buttons and their tops (the month and
// its arrows, the first times) sat off screen. This always moves to the next month, so it doesn't
// depend on running near the end of a month.
test("the date and time pickers stay on screen, and the calendar moves to the next month", async ({
  page,
}) => {
  const slug = await createWorkspace(page, "Picker Club");
  await seedSender(
    slug,
    `picker-${crypto.randomUUID().slice(0, 8)}@example.test`,
  );
  // Home already cached "no sender"; a connect returns from Google with a full page load.
  await page.reload();
  await page
    .getByRole("navigation", { name: "Workspace" })
    .getByRole("link", { name: "New meeting" })
    .click();
  await expect(page).toHaveURL(/edit\?step=details/);
  const panel = page.locator('[data-slot="popover-content"]');

  await page.getByRole("button", { name: /Pick a date/ }).click();
  await expect(panel).toBeInViewport({ ratio: 1 });
  const next = page.getByRole("button", { name: "Next month" });
  await expect(next).toBeInViewport({ ratio: 1 });
  await next.click();
  // The test runs in UTC, the workspace's zone, so today here is the calendar's today.
  await expect(
    page.getByRole("grid", {
      name: format(addMonths(new Date(), 1), "MMMM yyyy"),
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  await page.getByRole("button", { name: /Pick a time/ }).click();
  await expect(panel).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("option").first()).toBeInViewport({ ratio: 1 });
});
