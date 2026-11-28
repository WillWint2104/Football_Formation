import { expect, type Locator } from "@playwright/test";

export async function openViewSettings(workspace: Locator) {
  const settings = workspace.getByRole("dialog", { name: "View settings", exact: true });
  await workspace.getByRole("button", { name: "View settings", exact: true }).click();
  await expect(settings).toBeVisible();
  return settings;
}

export async function closeViewSettings(settings: Locator) {
  await settings.getByRole("button", { name: "Close view settings" }).click();
  await expect(settings).toBeHidden();
}
