import { describe, expect, it } from "vitest";
import { GPIO_CHANNEL, parseGpio } from "../../src/backend/drivers/gpio.js";
import { glkvm, pikvm } from "../../src/backend/drivers/pikvm.js";
import type { DriverIo, Target } from "../../src/backend/drivers/index.js";
import { fakeFetch, json, status } from "./fake-fetch.js";
import { switcherGpio } from "./gpio-fixture.js";

function target(): Target {
  return {
    address: "10.0.0.60",
    port: 443,
    options: {},
    credentials: { username: "admin", password: "secret" },
  };
}

describe("gpio parsing", () => {
  it("keeps the PiKVM layout, LEDs and what each output can do", () => {
    const gpio = parseGpio(switcherGpio(2));
    expect(gpio.title).toEqual([{ type: "label", text: "KVM Switcher" }]);
    // 4 ports, a separator, the relay row; the trailing separator is dropped
    expect(gpio.rows).toHaveLength(6);
    expect(gpio.rows[4]).toBeNull();
    expect(gpio.rows[1]).toEqual([
      { type: "label", text: "Input 2" },
      { type: "input", channel: "ez_led2", color: "green" },
      {
        type: "output",
        channel: "ez_btn2",
        text: "Click",
        confirm: false,
        hide: false,
      },
    ]);
    expect(gpio.inputs.ez_led2).toEqual({ online: true, state: true });
    expect(gpio.inputs.ez_led1).toEqual({ online: true, state: false });
    expect(gpio.outputs.ez_btn1).toMatchObject({ pulse: true, switch: false });
    expect(gpio.outputs.relay).toMatchObject({
      pulse: false,
      switch: true,
      state: true,
    });
    // Unknown cell types are dropped, unknown colors become green
    const fan = gpio.rows[5]!;
    expect(fan.map((cell) => cell.type)).toEqual(["label", "input", "output"]);
    expect(fan[1]).toMatchObject({ color: "green" });
    expect(fan[2]).toMatchObject({ confirm: true, hide: true });
  });

  it("reads an 8 port switch", () => {
    const ports = [1, 2, 3, 4, 5, 6, 7, 8];
    const gpio = parseGpio({
      model: {
        scheme: { inputs: {}, outputs: {} },
        view: {
          header: { title: "Switch" },
          table: ports.map((n) => [
            `#Port ${n}`,
            { type: "input", channel: `led${n}` },
            { type: "output", channel: `btn${n}` },
          ]),
        },
      },
      state: { inputs: { led8: { online: true, state: true } }, outputs: {} },
    });
    expect(gpio.title).toEqual([{ type: "label", text: "Switch" }]);
    expect(gpio.rows).toHaveLength(8);
    expect(gpio.rows[7]![2]).toMatchObject({ text: "Click" });
    expect(gpio.inputs.led8.state).toBe(true);
  });

  it("answers an empty menu for a KVM without GPIO", () => {
    expect(parseGpio({})).toEqual({
      title: [],
      rows: [],
      inputs: {},
      outputs: {},
    });
    expect(
      parseGpio({
        model: { view: { header: { title: [] }, table: [null, []] } },
      }).rows,
    ).toEqual([]);
  });

  it("knows a good channel name", () => {
    expect(GPIO_CHANNEL.test("ez_btn1")).toBe(true);
    expect(GPIO_CHANNEL.test("relay.1-a")).toBe(true);
    expect(GPIO_CHANNEL.test("1abc")).toBe(false);
    expect(GPIO_CHANNEL.test("a&state=1")).toBe(false);
    expect(GPIO_CHANNEL.test("a".repeat(256))).toBe(false);
  });
});

describe("pikvm gpio", () => {
  let answer: () => Response = () => json({ ok: true, result: {} });
  const fetch = fakeFetch((url, init) => {
    expect(init.headers?.["x-kvmd-user"]).toBe("admin");
    expect(init.headers?.["x-kvmd-passwd"]).toBe("secret");
    if (url.pathname === "/api/gpio") {
      return json({ ok: true, result: switcherGpio(3) });
    }
    if (url.pathname.startsWith("/api/gpio/")) return answer();
    return status(404);
  });
  const io: DriverIo = { fetch: fetch as never, connect: () => ({}) as never };

  it("reads the menu", async () => {
    const gpio = await pikvm.gpio!.read(target(), io);
    expect(gpio.inputs.ez_led3.state).toBe(true);
    expect(gpio.rows).toHaveLength(6);
  });

  it("pulses and switches with wait, so the next read sees the change", async () => {
    fetch.calls.length = 0;
    await pikvm.gpio!.pulse(target(), io, "ez_btn2");
    await pikvm.gpio!.switch(target(), io, "relay", false);
    const [pulse, toggle] = fetch.calls.map((call) => new URL(call.url));
    expect(fetch.calls.every((call) => call.init.method === "POST")).toBe(true);
    expect(pulse.pathname).toBe("/api/gpio/pulse");
    expect(Object.fromEntries(pulse.searchParams)).toEqual({
      channel: "ez_btn2",
      delay: "0",
      wait: "1",
    });
    expect(toggle.pathname).toBe("/api/gpio/switch");
    expect(Object.fromEntries(toggle.searchParams)).toEqual({
      channel: "relay",
      state: "0",
      wait: "1",
    });
  });

  it("says when a channel is busy or refused", async () => {
    answer = () => status(409);
    await expect(pikvm.gpio!.pulse(target(), io, "ez_btn1")).rejects.toThrow(
      /busy/,
    );
    answer = () =>
      new Response(
        JSON.stringify({
          ok: false,
          result: {
            error: "GpioSwitchNotSupported",
            error_msg: "This GPIO channel does not support switching",
          },
        }),
        { status: 400 },
      );
    await expect(
      pikvm.gpio!.switch(target(), io, "ez_btn1", true),
    ).rejects.toThrow(/does not support switching/);
    answer = () => status(401);
    await expect(pikvm.gpio!.pulse(target(), io, "ez_btn1")).rejects.toThrow(
      /refused the login/,
    );
    answer = () => json({ ok: true, result: {} });
  });

  it("is offered by the GL.iNet Comet too", () => {
    expect(glkvm.gpio).toBe(pikvm.gpio);
    expect(glkvm.info.features.gpio).toBe(true);
  });
});
