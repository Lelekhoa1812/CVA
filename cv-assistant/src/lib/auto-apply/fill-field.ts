import type { Frame, Locator, Page } from "playwright";

const squash = (value: string) => value.replace(/[✱*]/g, "").replace(/\s+/g, " ").trim();
export const same = (left: string, right: string) => squash(left).toLowerCase() === squash(right).toLowerCase();

/**
 * Sets one control by the label a person sees, then reads it back. Playwright looks through open shadow roots, so this also reaches forms
 * the in-page script cannot. Choices need one exact match: a near miss is left for the applicant.
 */
export async function fillField(form: Page | Frame, label: string, value: string): Promise<boolean> {
  const name = squash(label);
  if (!name || !value.trim()) return false;
  const group = form.getByRole("radiogroup", { name }).or(form.getByRole("group", { name })).first();
  if (await group.count()) {
    for (const option of await group.getByRole("radio").all()) {
      if (!same(await accessibleName(option), value)) continue;
      await option.check({ timeout: 4_000 }).catch(() => option.locator("xpath=ancestor::label[1]").click({ timeout: 4_000 }));
      return option.isChecked();
    }
  }
  const exact = form.getByLabel(name, { exact: true });
  const target = ((await exact.count()) ? exact : form.getByLabel(name)).first();
  if (!(await target.count())) return false;
  const kind = await target.evaluate((node) => (node.tagName === "INPUT" ? (node as HTMLInputElement).type : node.tagName.toLowerCase()));
  if (kind === "select") {
    const options = await target.locator("option").allInnerTexts();
    const match = options.find((option) => same(option, value));
    if (!match) return false;
    await target.selectOption({ label: match });
    return same(await target.evaluate((node) => (node as HTMLSelectElement).selectedOptions[0]?.text || ""), value);
  }
  if (kind === "checkbox") {
    if (!/^(yes|true|i agree|agree)$/i.test(value.trim())) return false;
    await target.check({ timeout: 4_000 });
    return target.isChecked();
  }
  if (!/^(text|email|tel|url|number|date|textarea)$/.test(kind)) return false;
  await target.fill(value, { timeout: 4_000 });
  return Boolean((await target.inputValue()).trim());
}

const accessibleName = (option: Locator) =>
  option.evaluate((node) => node.getAttribute("aria-label") || (node as HTMLInputElement).labels?.[0]?.textContent || node.closest("label")?.textContent || "");
