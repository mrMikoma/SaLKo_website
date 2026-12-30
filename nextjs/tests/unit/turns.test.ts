import { describe, expect, test } from "bun:test";
import { isTaken, takeTurn } from "@/utilities/turns";

describe("taking turns", () => {
  test("the next one starts when the one before ends", async () => {
    const order: string[] = [];
    const first = await takeTurn("order", 1000);
    const second = takeTurn("order", 1000).then((end) => {
      order.push("second");
      end!();
    });
    await Bun.sleep(5);
    order.push("first");
    first!();
    await second;
    expect(order).toEqual(["first", "second"]);
    await Bun.sleep(1);
    expect(isTaken("order")).toBe(false);
  });

  test("one that gives up doesn't let the next one past the holder", async () => {
    const first = await takeTurn("late", 1000);
    expect(await takeTurn("late", 5)).toBeNull();
    let third = false;
    const waiting = takeTurn("late", 1000).then((end) => {
      third = true;
      end!();
    });
    await Bun.sleep(5);
    expect(third).toBe(false);
    first!();
    await waiting;
    expect(third).toBe(true);
  });

  test("other keys don't wait", async () => {
    const one = await takeTurn("one", 1000);
    const other = await takeTurn("other", 5);
    expect(other).not.toBeNull();
    one!();
    other!();
  });
});
