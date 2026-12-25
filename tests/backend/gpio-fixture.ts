/** What kvmd answers on GET /api/gpio for a 4 port switch, like an ezCoo. */
export function switcherGpio(active = 2) {
  const ports = [1, 2, 3, 4];
  return {
    model: {
      scheme: {
        inputs: Object.fromEntries(
          ports.map((n) => [
            `ez_led${n}`,
            { hw: { driver: "ez", pin: `${n - 1}` } },
          ]),
        ),
        outputs: {
          ...Object.fromEntries(
            ports.map((n) => [
              `ez_btn${n}`,
              {
                switch: false,
                pulse: { delay: 0.1, min_delay: 0.1, max_delay: 0.1 },
                hw: { driver: "ez", pin: `${n - 1}` },
              },
            ]),
          ),
          relay: {
            switch: true,
            pulse: { delay: 0, min_delay: 0.1, max_delay: 0.1 },
            hw: { driver: "relay", pin: "0" },
          },
        },
      },
      view: {
        header: { title: [{ type: "label", text: "KVM Switcher" }] },
        table: [
          ...ports.map((n) => [
            { type: "label", text: `Input ${n}` },
            { type: "input", channel: `ez_led${n}`, color: "green" },
            {
              type: "output",
              channel: `ez_btn${n}`,
              text: "Click",
              confirm: false,
              hide: false,
            },
          ]),
          null,
          [
            { type: "label", text: "Fan" },
            { type: "input", channel: "missing_led", color: "purple" },
            {
              type: "output",
              channel: "relay",
              text: "Power",
              confirm: true,
              hide: true,
            },
            { type: "mystery", channel: "x" },
          ],
          null,
        ],
      },
    },
    state: {
      inputs: Object.fromEntries(
        ports.map((n) => [`ez_led${n}`, { online: true, state: n === active }]),
      ),
      outputs: {
        ...Object.fromEntries(
          ports.map((n) => [
            `ez_btn${n}`,
            { online: true, state: false, busy: false },
          ]),
        ),
        relay: { online: true, state: true, busy: false },
      },
    },
  };
}
