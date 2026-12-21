import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import {
  renderWithApp,
  type RenderedPluginApp,
} from "@termix-ssh/plugin-sdk/testing";
import type { PluginManifest } from "@termix-ssh/plugin-sdk/manifest";
import * as plugin from "../../src/frontend/index";
import manifestJson from "../../manifest.json";
import locales from "../../locales/en.json";
import { parseGpio } from "../../src/backend/drivers/gpio";
import { pikvm } from "../../src/backend/drivers/pikvm";
import { cellText } from "../../src/frontend/Gpio";
import { switcherGpio } from "../backend/gpio-fixture";

const manifest = manifestJson as unknown as PluginManifest;

let rendered: RenderedPluginApp | null = null;

afterEach(async () => {
  await rendered?.deactivate();
  rendered = null;
});

const device = {
  id: 1,
  hostId: null,
  name: "rack-kvm",
  driver: "pikvm",
  address: "10.0.0.9",
  port: null,
  options: {},
  hasCa: false,
  pollSeconds: 60,
  status: "up",
  lastError: null,
  lastSeenAt: null,
  reading: { at: "", power: "on" },
};

function api(gpio: () => unknown) {
  return {
    get: vi.fn(async (path: string) => {
      if (path === "/drivers") return { data: { drivers: [pikvm.info] } };
      if (path === "/devices") return { data: { devices: [device] } };
      if (path === "/devices/1/gpio") return { data: { gpio: gpio() } };
      throw new Error(`no fake for ${path}`);
    }),
    post: vi.fn(async () => ({ data: { ok: true } })),
  };
}

async function openGpio(client: ReturnType<typeof api>, permissions: string[]) {
  rendered = await renderWithApp(plugin, {
    manifest,
    locales,
    api: client as never,
    permissions,
  });
  rendered.renderTab("ip-kvm", { isVisible: true });
  fireEvent.click(await screen.findByText("rack-kvm"));
  fireEvent.click(await screen.findByText(locales.view.gpio));
}

describe("gpio tab", () => {
  it("draws the KVM switch menu with the active input lit and presses a port", async () => {
    let active = 2;
    const client = api(() => parseGpio(switcherGpio(active)));
    await openGpio(client, ["ip-kvm.view", "ip-kvm.gpio"]);

    expect(await screen.findByText("KVM Switcher")).toBeTruthy();
    for (const n of [1, 2, 3, 4]) {
      expect(screen.getByText(`Input ${n}`)).toBeTruthy();
    }
    const lit = () =>
      [...document.querySelectorAll('[data-lit="true"]')].map(
        (led) => led.closest("tr")?.textContent,
      );
    expect(lit()).toEqual([expect.stringContaining("Input 2")]);

    const clicks = screen.getAllByRole("button", { name: "Click" });
    expect(clicks).toHaveLength(4);
    active = 3;
    fireEvent.click(clicks[2]);
    await waitFor(() =>
      expect(client.post).toHaveBeenCalledWith("/devices/1/gpio/pulse", {
        channel: "ez_btn3",
      }),
    );
    // Read again right after, so the new input lights up
    await waitFor(() =>
      expect(lit()).toEqual([expect.stringContaining("Input 3")]),
    );
    // The relay is a switch and its own button is not offered
    expect(screen.getByRole("switch", { name: "Fan" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Power" })).toBeNull();
  });

  it("shows why the KVM could not be read", async () => {
    const client = api(() => {
      throw Object.assign(new Error("x"), {
        response: { data: { error: "The KVM refused the login" } },
      });
    });
    await openGpio(client, ["ip-kvm.view", "ip-kvm.gpio"]);
    expect(await screen.findByText("The KVM refused the login")).toBeTruthy();
    expect(screen.getByText(locales.gpio.retry)).toBeTruthy();
  });

  it("says when the KVM has no GPIO menu", async () => {
    const client = api(() => parseGpio({}));
    await openGpio(client, ["ip-kvm.view", "ip-kvm.gpio"]);
    expect(await screen.findByText(locales.gpio.empty)).toBeTruthy();
  });

  it("is hidden without the gpio permission", async () => {
    rendered = await renderWithApp(plugin, {
      manifest,
      locales,
      api: api(() => parseGpio({})) as never,
      permissions: ["ip-kvm.view"],
    });
    rendered.renderTab("ip-kvm", { isVisible: true });
    fireEvent.click(await screen.findByText("rack-kvm"));
    expect(await screen.findByText(locales.view.info)).toBeTruthy();
    expect(screen.queryByText(locales.view.gpio)).toBeNull();
  });
});

describe("gpio helpers", () => {
  it("names a menu from its title labels", () => {
    expect(cellText(parseGpio(switcherGpio()).title)).toBe("KVM Switcher");
    expect(cellText([])).toBe("");
  });
});
