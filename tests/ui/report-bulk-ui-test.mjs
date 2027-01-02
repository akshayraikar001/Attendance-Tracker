import assert from "node:assert/strict";
import { build } from "esbuild";
import { rm } from "node:fs/promises";
import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost",
});
for (const key of [
  "window",
  "document",
  "HTMLElement",
  "MutationObserver",
  "localStorage",
])
  globalThis[key] = dom.window[key];
Object.defineProperty(globalThis, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { render, screen, fireEvent, cleanup } =
  await import("@testing-library/react");
const React = await import("react");
const file = ".local/report-bulk-ui-test.mjs";
try {
  await build({
    stdin: {
      contents: `export {default as Monthly} from './client/src/pages/reports/MonthlyReport.jsx'; export {default as Daily} from './client/src/pages/reports/DailyReport.jsx'; export {default as Employee} from './client/src/pages/reports/EmployeeReport.jsx'; export {default as Bulk} from './client/src/pages/attendance/BulkAttendance.jsx';`,
      resolveDir: process.cwd(),
      loader: "jsx",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    outfile: file,
    logLevel: "silent",
  });
  const { Monthly, Daily, Employee, Bulk } = await import("../../" + file);
  const employees = [
    { id: 1, name: "One", status: "Active", department: "Sales" },
  ];
  const records = [
    {
      employeeId: 1,
      date: "2026-10-01",
      status: "Present",
      workedMinutes: 480,
    },
    {
      employeeId: 1,
      date: "2026-10-02",
      status: "Half day",
      workedMinutes: 240,
    },
  ];
  records.push({
    employeeId: 1,
    date: "2026-10-03",
    status: "Attended",
    workedMinutes: 60,
  });
  for (const show of [false, true]) {
      render(
        React.createElement(Monthly, {
          employees,
          records,
          holidays: [],
          rules: {
            showDailyWorkingAverage: show,
          },
          onEdit: () => {},
        }),
      );
      fireEvent.change(screen.getByLabelText("Report month"), {
        target: { value: "2026-10" },
      });
      assert.equal(
        document.querySelector(".month-summary strong").textContent,
        "1",
      );
      assert.equal(
        document.querySelector("td.month-status-total").textContent,
        "1",
      );
      for (const name of ["P", "A", "½"])
        assert.ok(screen.getByRole("columnheader", { name }));
      assert.equal(
        screen.queryByRole("columnheader", { name: "Attended" }),
        null,
      );
      const toggle = screen.getByRole("checkbox", {
        name: "Show Attended column",
      });
      fireEvent.click(toggle);
      assert.ok(screen.getByRole("columnheader", { name: "Attended" }));
      assert.equal(
        document.querySelector("td.month-status-total.attended").textContent,
        "1",
      );
      assert.equal(
        document.querySelector(".month-summary.attended strong").textContent,
        "1",
      );
      for (const name of ["P", "A", "½"])
        assert.ok(screen.getByRole("columnheader", { name }));
      fireEvent.click(toggle);
      assert.equal(
        screen.queryByRole("columnheader", { name: "Attended" }),
        null,
      );
      assert.equal(document.querySelector(".month-summary.attended"), null);
      const heading = screen.queryByText("Daily working avg", {
        selector: "th",
      });
      if (!show) assert.equal(heading, null);
      else {
        assert.equal(
          heading.classList.contains("average-screen-hidden"),
          false,
        );
        assert.equal(
          heading.classList.contains("print-hide-time"),
          true,
        );
        const average = document.querySelector("tbody tr").lastElementChild;
        assert.equal(average.textContent, "8h 0m");
        assert.equal(average.className, heading.className);
      }
      assert.ok(screen.getByRole("button", { name: "Export with time" }));
      assert.ok(screen.getByRole("button", { name: "Export P / A / H only" }));
      assert.ok(document.querySelector('th.print-hide-time')?.textContent.includes('Total hours'));
      assert.ok(document.querySelector('td.month-cell small.print-hide-time'));
      const paper = document.querySelector('.monthly-report > .print-sheet');
      assert.ok(paper);
      assert.equal(paper.querySelectorAll('.print-month-person').length, 1);
      assert.equal(paper.querySelectorAll('.print-month-day').length, 31);
      assert.equal(/hours|8h 0m|In time|Out time/i.test(paper.textContent), false);
      fireEvent.change(screen.getByLabelText("Print template"), { target: { value: "weekly" } });
      const calendar = document.querySelector('.monthly-report > .print-calendar');
      assert.ok(calendar);
      assert.equal(document.querySelector('.monthly-report > .print-monthly'), null);
      assert.equal(calendar.querySelectorAll('.print-calendar-week').length, 5);
      assert.match(calendar.querySelector('.print-calendar-week h2').textContent, /Week 1 · 1–4 October 2026/);
      assert.deepEqual([...calendar.querySelectorAll('.print-calendar-week:first-of-type thead th')].slice(1).map((day) => day.querySelector('span').textContent), ["Thu", "Fri", "Sat", "Sun"]);
      assert.equal(calendar.querySelectorAll('.print-calendar-cell').length, 31);
      assert.equal(calendar.querySelectorAll('.print-calendar-empty').length, 0);
      assert.equal(calendar.querySelector('.print-calendar-totals tbody').children.length, 1);
      assert.equal(/hours|8h 0m|In time|Out time/i.test(calendar.textContent), false);
      fireEvent.change(screen.getByLabelText("Print template"), { target: { value: "calendar" } });
      const grid = document.querySelector('.monthly-report > .print-month-grid-sheet');
      assert.ok(grid);
      assert.equal(grid.querySelectorAll('.print-full-calendar-table thead th').length, 37);
      assert.equal(grid.querySelectorAll('.print-full-calendar-day').length, 31);
      assert.equal(grid.querySelectorAll('.print-full-calendar-table tbody tr').length, 1);
      assert.equal(/hours|8h 0m|In time|Out time/i.test(grid.textContent), false);
      fireEvent.change(screen.getByLabelText("Print template"), { target: { value: "compact" } });
      assert.ok(document.querySelector('.monthly-report > .print-monthly'));
      cleanup();
  }
  render(
    React.createElement(Monthly, {
      employees,
      records: [
        { employeeId: 1, date: "2026-10-06", status: "Present" },
        { employeeId: 1, date: "2026-10-11", status: "Half day" },
      ],
      holidays: [],
      rules: { weeklyOffDays: [0] },
      compOffCredits: [
        { employeeId: 1, date: "2026-10-06", presentCredit: 1, halfDayCredit: 0 },
        { employeeId: 1, date: "2026-10-11", presentCredit: 0, halfDayCredit: 1 },
      ],
      onEdit: () => {},
    }),
  );
  fireEvent.change(screen.getByLabelText("Report month"), {
    target: { value: "2026-10" },
  });
  assert.equal(document.querySelector("td.month-status-total.present").textContent.replace(/\s/g, ""), "1+1.5=2.5");
  assert.equal(document.querySelector("td.month-status-total.half-day").textContent, "0");
  fireEvent.change(screen.getByLabelText("Print template"), { target: { value: "weekly" } });
  assert.equal(document.querySelectorAll('.print-calendar-credit').length, 2);
  assert.match(document.querySelector('.print-calendar-totals').textContent, /\+1\.5/);
  fireEvent.change(screen.getByLabelText("Print template"), { target: { value: "calendar" } });
  assert.equal(document.querySelectorAll('.print-full-calendar-credit').length, 2);
  assert.match(document.querySelector('.print-full-calendar-table tbody').textContent, /\+1\.5/);
  cleanup();
  render(React.createElement(Monthly, {
    employees: [...employees, { id: 2, name: "Two", department: "Operations", status: "Active" }],
    records, holidays: [], rules: { weeklyOffDays: [0] }, onEdit: () => {},
  }));
  fireEvent.change(screen.getByLabelText("Report month"), { target: { value: "2026-10" } });
  fireEvent.change(screen.getByLabelText("Print template"), { target: { value: "weekly" } });
  const sharedCalendar = document.querySelector('.print-calendar');
  assert.equal(sharedCalendar.querySelectorAll('.print-calendar-week').length, 5);
  for (const week of sharedCalendar.querySelectorAll('.print-calendar-week'))
    assert.equal(week.querySelectorAll('tbody tr').length, 2);
  assert.equal(sharedCalendar.querySelectorAll('.print-calendar-totals tbody tr').length, 2);
  fireEvent.change(screen.getByLabelText("Print template"), { target: { value: "calendar" } });
  const sharedGrid = document.querySelector('.print-month-grid-sheet');
  assert.equal(sharedGrid.querySelectorAll('.print-full-calendar-table').length, 1);
  assert.equal(sharedGrid.querySelectorAll('.print-full-calendar-table tbody tr').length, 2);
  cleanup();
  render(React.createElement(Daily, {
    employees, records, date: "2026-10-01", setDate: () => {},
  }));
  for (const label of ["In time", "Out time", "Total hours", "Notes"])
    assert.ok(screen.getByRole("columnheader", { name: label }).classList.contains("print-hide-time"));
  assert.equal(document.querySelectorAll(".daily-report tbody td.print-hide-time").length, 4);
  const dailyPaper = document.querySelector('.daily-report > .print-sheet');
  assert.equal(dailyPaper.querySelectorAll('.print-status-table thead th').length, 3);
  assert.equal(/hours|In time|Out time|Notes/i.test(dailyPaper.textContent), false);
  cleanup();
  render(React.createElement(Employee, {
    employees, records, holidays: [], rules: { weeklyOffDays: [0] },
  }));
  fireEvent.change(screen.getByLabelText("Select employee"), { target: { value: "1" } });
  for (const label of ["In time", "Out time", "Hours", "Overtime", "Notes"])
    assert.ok(screen.getByRole("columnheader", { name: label }).classList.contains("print-hide-time"));
  assert.equal(document.querySelectorAll(".employee-report-totals .print-hide-time").length, 2);
  const employeePaper = document.querySelector('.employee-report > .print-sheet');
  assert.equal(employeePaper.querySelectorAll('.print-status-table thead th').length, 3);
  assert.equal(/hours|In time|Out time|Overtime|Notes/i.test(employeePaper.textContent), false);
  cleanup();
  for (const reset of [false, true]) {
    render(
      React.createElement(Bulk, {
        employees,
        records,
        date: "2026-10-01",
        reset,
        api: async () => ({}),
        onApplied: () => {},
        onClose: () => {},
      }),
    );
    assert.equal(
      document.querySelector(".bulk-employees .badge").textContent,
      "Present",
    );
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "2026-10-02" },
    });
    assert.equal(
      document.querySelector(".bulk-employees .badge").textContent,
      "Half day",
    );
    assert.ok(document.querySelector(".bulk-employees .badge.half-day"));
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "2026-10-04" },
    });
    assert.equal(
      document.querySelector(".bulk-employees .badge").textContent,
      "Holiday",
    );
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "2026-10-05" },
    });
    assert.equal(
      document.querySelector(".bulk-employees .badge").textContent,
      "Unmarked",
    );
    cleanup();
  }
  console.log(
    "PASS: compact, weekly and full-month calendar print templates, daily and employee print sheets, and no time detail.",
  );
} finally {
  cleanup();
  dom.window.close();
  await rm(file, { force: true });
}
