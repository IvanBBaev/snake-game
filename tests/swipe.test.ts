import { afterEach, describe, expect, it, vi } from "vitest";
import { attachInput } from "../src/input";
import { attachSwipes, swipeDirection, swipeDistance } from "../src/swipe";

afterEach(() => { vi.unstubAllGlobals(); });

function setup() {
  const capture = vi.fn();
  const ownerDocument = Object.assign(new EventTarget(), { activeElement: null as EventTarget | null });
  const canvas = Object.assign(new EventTarget(), { ownerDocument, setPointerCapture: capture, focus: vi.fn() });
  canvas.focus.mockImplementation(() => { ownerDocument.activeElement = canvas; });
  const select = Object.assign(new EventTarget(), { value: "", ownerDocument });
  const move = vi.fn();
  let active = true;
  const cancel = attachSwipes(
    canvas as unknown as HTMLCanvasElement,
    select as unknown as HTMLSelectElement,
    () => active,
    move,
  );
  function send(type: string, x: number, y: number, id = 1, input: PointerEventInit = {}): void {
    canvas.dispatchEvent(Object.assign(new Event(type), {
      clientX: x, clientY: y, pointerId: id, isPrimary: id === 1, button: 0, ...input,
    }));
  }
  return { capture, canvas, select, send, move, cancel, pause: () => { active = false; } };
}

describe("swipes", () => {
  it("uses the dominant axis and accepts the threshold exactly", () => {
    expect(swipeDirection(3, -24, 24)).toBe("up");
    expect(swipeDirection(4, 25, 24)).toBe("down");
    expect(swipeDirection(-24, -23, 24)).toBe("left");
    expect(swipeDirection(35, 0, 24)).toBe("right");
    expect(swipeDirection(23, 23, 24)).toBeNull();
    expect(swipeDirection(48, 48, 24)).toBeNull();
    expect(swipeDirection(0, -23, 24)).toBeNull();
  });

  it("ignores taps and uses the selected minimum for the next gesture", () => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem: () => "48", setItem });
    const { select, send, move, capture } = setup();
    expect(select.value).toBe("48");
    send("pointerdown", 50, 50);
    send("pointerup", 50, 50);
    send("pointerdown", 50, 50);
    send("pointerup", 35, 50);
    expect(move).not.toHaveBeenCalled();
    select.value = "12";
    select.dispatchEvent(new Event("change"));
    expect(setItem).toHaveBeenCalledWith("snake.swipeDistance", "12");
    send("pointerdown", 50, 50);
    expect(capture).toHaveBeenCalledWith(1);
    send("pointerup", 35, 50, 2);
    send("pointerup", 35, 50);
    send("pointerup", 30, 50);
    expect(move).toHaveBeenCalledTimes(1);
    expect(move).toHaveBeenCalledWith("left");
  });

  it("restores keyboard steering after a swipe distance choice only during play", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
    const { canvas, select, move, pause } = setup();
    const doc = select.ownerDocument;
    const page = Object.assign(new EventTarget(), {
      closest: () => doc.activeElement === select ? select : null,
    });
    const onPause = vi.fn();
    const detach = attachInput(page as unknown as Window, { onDirection: move, onPause, onRestart: vi.fn() });
    const press = (code: string) => page.dispatchEvent(Object.assign(new Event("keydown"), { code }));
    doc.activeElement = select;
    press("ArrowUp");
    expect(move).not.toHaveBeenCalled();
    select.value = "48";
    select.dispatchEvent(new Event("change"));
    expect(canvas.focus).toHaveBeenCalledWith({ preventScroll: true });
    press("ArrowUp");
    press("KeyP");
    expect(move).toHaveBeenCalledWith("up");
    expect(onPause).toHaveBeenCalledOnce();
    detach();

    doc.activeElement = new EventTarget();
    select.dispatchEvent(new Event("change"));
    pause();
    doc.activeElement = select;
    select.dispatchEvent(new Event("change"));
    expect(canvas.focus).toHaveBeenCalledOnce();
    expect(doc.activeElement).toBe(select);
  });

  it("discards interrupted and multi-touch gestures and ignores paused input", () => {
    const { send, move, cancel, pause } = setup();
    for (const event of ["pointercancel", "lostpointercapture"]) {
      send("pointerdown", 0, 0);
      send(event, 0, 0);
      send("pointerup", 100, 0);
    }
    send("pointerdown", 0, 0);
    send("pointerdown", 0, 0, 2);
    send("pointerup", 0, 100);
    send("pointerdown", 0, 0);
    cancel();
    send("pointerup", 0, 100);
    send("pointerdown", 0, 0);
    pause();
    send("pointerup", 0, 100);
    send("pointerdown", 0, 0);
    send("pointerup", 100, 0);
    expect(move).not.toHaveBeenCalled();
  });

  it("drops a captured swipe when a second finger lands outside the board", () => {
    const { canvas, send, move, cancel } = setup();
    const doc = canvas.ownerDocument;
    const remove = vi.spyOn(doc, "removeEventListener");
    const down = () => send("pointerdown", 10, 10, 1, { pointerType: "touch" });
    const up = () => send("pointerup", 10, 80, 1, { pointerType: "touch" });
    const outside = (pointerType: string) => {
      const event = Object.assign(new Event("pointerdown", { cancelable: true }), { pointerType, pointerId: 2 });
      expect(doc.dispatchEvent(event)).toBe(true);
    };

    down();
    outside("touch");
    up();
    expect(move).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledOnce();
    down();
    outside("mouse");
    up();
    expect(move).toHaveBeenCalledOnce();
    expect(move).toHaveBeenCalledWith("down");
    down();
    cancel();
    outside("touch");
    up();
    expect(move).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledTimes(3);
  });

  it("does not turn on a multi-button mouse drag in either release order", () => {
    const { send, move } = setup();
    const mouse = (type: string, x: number, button: number, buttons: number) =>
      send(type, x, 0, 1, { pointerType: "mouse", button, buttons });

    mouse("pointerdown", 0, 0, 1);
    mouse("pointermove", 5, 2, 3);
    mouse("pointermove", 10, 2, 1);
    mouse("pointerup", 50, 0, 0);
    // Even if no intermediate event arrives, releasing the secondary
    // button must not finish the original primary drag.
    mouse("pointerdown", 0, 0, 1);
    mouse("pointerup", 50, 2, 0);
    expect(move).not.toHaveBeenCalled();

    mouse("pointerdown", 0, 0, 1);
    mouse("pointermove", 25, -1, 1);
    mouse("pointerup", 50, 0, 0);
    expect(move).toHaveBeenCalledOnce();
    expect(move).toHaveBeenCalledWith("right");
  });

  it("does not join separate pen strokes while the barrel button holds the pointer active", () => {
    const { send, move } = setup();
    const pen = (type: string, y: number, button: number, buttons: number) =>
      send(type, 0, y, 1, { pointerType: "pen", button, buttons });

    pen("pointerdown", 10, 0, 1);
    pen("pointermove", 12, 2, 3);
    pen("pointermove", 12, 0, 2); // Lift the tip with the barrel button still down.
    pen("pointermove", 80, 0, 3);
    pen("pointermove", 80, 2, 1);
    pen("pointerup", 82, 0, 0);
    expect(move).not.toHaveBeenCalled();

    pen("pointerdown", 80, 0, 1);
    pen("pointermove", 60, -1, 1);
    pen("pointerup", 40, 0, 0);
    expect(move).toHaveBeenCalledOnce();
    expect(move).toHaveBeenCalledWith("up");
  });

  it("allows on-board swipes when capture fails and discards a pointer that left the board", () => {
    const { send, capture, move } = setup();
    capture.mockImplementation(() => { throw new Error("pointer no longer active"); });
    send("pointerdown", 10, 10);
    send("pointerleave", 80, 10);
    send("pointerup", 100, 10);
    expect(move).not.toHaveBeenCalled();
    send("pointerdown", 20, 70);
    send("pointerleave", 10, 10, 2);
    send("pointerup", 20, 20);
    expect(move).toHaveBeenCalledOnce();
    expect(move).toHaveBeenCalledWith("up");

    capture.mockReset();
    send("pointerdown", 10, 10);
    send("pointerleave", 80, 10);
    send("pointerup", 100, 10);
    expect(move).toHaveBeenCalledTimes(2);
    expect(move).toHaveBeenLastCalledWith("right");
  });

  it("keeps the setting usable with invalid or unavailable storage", () => {
    for (const stored of [null, "", "-1", "25", "0", "Infinity"]) {
      expect(swipeDistance(stored)).toBe(24);
    }
    const fail = () => { throw new Error("storage disabled"); };
    vi.stubGlobal("localStorage", { getItem: fail, setItem: fail });
    const { select, send, move } = setup();
    expect(select.value).toBe("24");
    select.value = "12";
    select.dispatchEvent(new Event("change"));
    send("pointerdown", 0, 0);
    send("pointerup", 0, 13);
    expect(move).toHaveBeenCalledWith("down");
  });
});
