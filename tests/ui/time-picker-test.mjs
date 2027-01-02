import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdir, rm } from "node:fs/promises";
import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost" });
for (const key of ["window", "document", "HTMLElement", "MutationObserver", "localStorage", "FormData"])
  globalThis[key] = dom.window[key];
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { render, screen, fireEvent, cleanup } = await import("@testing-library/react");
const React = await import("react");
const file = ".local/time-picker-test.mjs";
await mkdir(".local", { recursive: true });
try {
  await build({ entryPoints: ["client/src/components/common/TimeDisplay.jsx"], bundle: true, platform: "node", format: "esm", packages: "external", outfile: file, logLevel: "silent" });
  const { TimeInput, TimeFormatContext } = await import("../../" + file);
  for (const format of ["12h", "24h"]) {
    const changes = [];
    function Harness() {
      const [value, setValue] = React.useState("09:00");
      return React.createElement(TimeFormatContext.Provider, { value: format }, React.createElement(TimeInput, {
        "aria-label": "Clock in", required: true, value,
        onChange: (e) => { changes.push(e.target.value); setValue(e.target.value); },
      }));
    }
    render(React.createElement(Harness));
    const input = screen.getByLabelText("Clock in");
    assert.equal(input.type, "time");
    assert.equal(input.value, "09:00");
    if (format === "12h") assert.equal(input.closest(".native-time-display").dataset.display, "9:00 AM");
    else assert.equal(input.closest(".native-time-display"), null);
    fireEvent.change(input, { target: { value: "18:45" } });
    assert.equal(changes.at(-1), "18:45");
    assert.equal(input.value, "18:45");
    if (format === "12h") assert.equal(input.closest(".native-time-display").dataset.display, "6:45 PM");
    assert.equal(input.required, true);
    cleanup();
  }
  console.log("PASS: native picker preserves HH:MM and displays AM/PM in 12-hour mode.");
} finally {
  cleanup(); dom.window.close(); await rm(file, { force: true });
}
