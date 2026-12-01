import assert from "node:assert/strict";
import { build } from "esbuild";
import { rm } from "node:fs/promises";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost" });
for (const key of ["window", "document", "HTMLElement", "MutationObserver", "FormData"])
  globalThis[key] = dom.window[key];
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { render, screen, fireEvent, waitFor, cleanup } = await import("@testing-library/react");
const React = await import("react");
const file = ".local/comp-off-ui-test.mjs";
const calls = [];
globalThis.fetch = async (url, options) => {
  calls.push({ url, options });
  return { ok: true, status: 200, json: async () => ({ ok: true }) };
};
try {
  await build({ entryPoints: ["client/src/pages/comp-off/CompOff.jsx"], bundle: true,
    platform: "node", format: "esm", packages: "external", outfile: file, logLevel: "silent" });
  const { default: CompOff } = await import("../../" + file);
  let reloads = 0;
  render(React.createElement(CompOff, {
    data: {
      today: "2026-11-28", employees: [{ id: 1, name: "One", status: "Active" }], entries: [],
      credits: [{ employeeId: 1, date: "2026-11-20", workedMinutes: 510,
        thresholdHours: 8, presentCredit: 0, halfDayCredit: 0, used: 0,
        approvalState: "pending", source: "Pending approval" }],
    },
    canManage: true, onReload: async () => { reloads++; },
  }));
  assert.ok(screen.getByText("Long-hours approvals"));
  fireEvent.click(screen.getByRole("button", { name: "Approve +1 Present" }));
  await waitFor(() => assert.equal(reloads, 1));
  assert.equal(calls[0].url, "/api/comp-off/decision");
  assert.deepEqual(JSON.parse(calls[0].options.body),
    { employeeId: 1, date: "2026-11-20", state: "approved" });
  fireEvent.change(screen.getAllByLabelText("Employee")[1], { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Change in count"), { target: { value: "-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Save adjustment" }));
  await waitFor(() => assert.equal(reloads, 2));
  assert.equal(calls[1].url, "/api/comp-off/entry");
  assert.equal(JSON.parse(calls[1].options.body).units, -1);
  console.log("PASS: Comp-off approval and monthly balance correction work.");
} finally {
  cleanup(); await rm(file, { force: true });
}
