import { afterEach, expect, it, vi } from "vitest";

vi.mock("../src/renderer", () => ({
  createRenderer: () => ({ render: vi.fn() }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("requires a fresh resume action after blur, page hide or lost visibility", async () => {
  const page = new EventTarget();
  const button = Object.assign(new EventTarget(), { hidden: true });
  const canvas = Object.assign(new EventTarget(), { style: {} });
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => true,
    documentElement: { style: { setProperty: vi.fn() } },
    getElementById: (id: string) => {
      if (id === "game") return canvas;
      if (id === "resume") return button;
      return null;
    },
  });
  const schedule = vi.fn().mockReturnValue(7);
  const cancel = vi.fn();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", schedule);
  vi.stubGlobal("cancelAnimationFrame", cancel);

  await import("../src/main");
  expect(schedule).toHaveBeenCalledTimes(1);
  page.dispatchEvent(new Event("blur"));
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(cancel).toHaveBeenCalledWith(7);
  expect(button.hidden).toBe(false);
  button.dispatchEvent(new Event("click"));
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  page.dispatchEvent(new Event("focus"));
  const press = (code: string, repeat = false) =>
    page.dispatchEvent(Object.assign(new Event("keydown"), { code, repeat }));
  press("ArrowDown");
  press("Space", true);
  expect(schedule).toHaveBeenCalledTimes(1);

  press("Enter");
  expect(button.hidden).toBe(true);
  expect(schedule).toHaveBeenCalledTimes(2);
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(button.hidden).toBe(false);
  doc.hidden = false;
  button.dispatchEvent(new Event("click"));
  expect(button.hidden).toBe(true);
  expect(schedule).toHaveBeenCalledTimes(3);
  page.dispatchEvent(new Event("pagehide"));
  expect(button.hidden).toBe(false);
});
