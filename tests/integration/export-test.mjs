import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {
  buildAttendanceWorkbook,
  buildMonthlyWorkbook,
} from "../../client/src/utils/exportWorkbook.js";
const entries = [
  {
    date: "2026-10-01",
    name: "वैष्णवी, José",
    department: "Sales",
    mode: "manual",
    inTime: "09:30",
    outTime: "17:43",
    workedMinutes: 433,
    status: "Half day",
    compOffHalfDay: 1,
    overtimeMinutes: 30,
    lateMinutes: 0,
    earlyMinutes: 77,
  },
  {
    date: "2026-10-01",
    name: "=1+1",
    status: "In progress",
    mode: "time",
    inTime: "22:00",
    outTime: null,
    workedMinutes: null,
  },
  {
    date: "2026-10-01",
    name: "Night worker",
    status: "Present",
    mode: "time",
    inTime: "22:00",
    outTime: "07:00",
    overnight: true,
    workedMinutes: 480,
  },
];
for (const simple of [true, false]) {
  const book = await buildAttendanceWorkbook(entries, { simple });
  const bytes = await book.xlsx.writeBuffer();
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(bytes);
  const sheet = loaded.worksheets[0];
  const keys = {};
  sheet.getRow(1).eachCell((c, i) => {
    keys[c.value] = i;
  });
  const cell = (row, key) => sheet.getRow(row).getCell(keys[key]);
  assert.equal(cell(2, "Name").value, "वैष्णवी, José");
  assert.equal(cell(3, "Name").value, "=1+1");
  assert.equal(cell(3, "Name").type, ExcelJS.ValueType.String);
  // ExcelJS loads clock cells with time formats as Date objects; durations remain numbers.
  const clock = cell(2, "In time").value;
  assert.equal(clock.getUTCHours(), 9);
  assert.equal(clock.getUTCMinutes(), 30);
  const out = cell(2, "Out time").value;
  assert.equal(out.getUTCHours(), 17);
  assert.equal(out.getUTCMinutes(), 43);
  const duration = cell(2, "Total hours").value;
  const serial =
    duration instanceof Date ? duration.getTime() / 86400000 + 25569 : duration;
  assert.ok(Math.abs(serial * 1440 - 433) < 0.00001);
  assert.equal(cell(2, "Total hours").numFmt, "[h]:mm");
  assert.equal(cell(3, "Out time").value, null);
  assert.equal(cell(3, "Total hours").value, null);
  assert.equal(cell(4, "Out time").numFmt, 'hh:mm "(+1 day)"');
  assert.equal(cell(2, "Comp-off").value, 0.5);
  assert.equal(cell(2, "Status").border.top.color.argb, "FF8B5CF6");
  assert.equal(keys["Comp-off Half day"], undefined);
  if (simple) assert.equal(sheet.columnCount, 6);
  else
    assert.equal(
      cell(2, "Date").value.toISOString().slice(0, 10),
      "2026-10-01",
    );
}
console.log(
  "PASS: Excel round trip preserves Unicode names, literal strings, clock times, durations, blanks, dates and overnight notation.",
);

const { monthlyData } = await import("../../shared/monthly.js");
const report = monthlyData({
  month: "2026-10",
  employees: [
    { id: 1, name: "वैष्णवी", department: "Sales", status: "Active" },
  ],
  records: [
    {
      employeeId: 1,
      date: "2026-10-01",
      status: "Present",
      workedMinutes: 460,
    },
    {
      employeeId: 1,
      date: "2026-10-02",
      status: "Half day",
      workedMinutes: 240,
    },
    {
      employeeId: 1,
      date: "2026-10-03",
      status: "Absent",
      workedMinutes: null,
    },
    {
      employeeId: 1,
      date: "2026-10-11",
      status: "Present",
      workedMinutes: 480,
    },
  ],
});
const monthly = await buildMonthlyWorkbook(report, "2026-10");
const loadedMonthly = new ExcelJS.Workbook();
await loadedMonthly.xlsx.load(await monthly.xlsx.writeBuffer());
const sheet = loadedMonthly.worksheets[0];
const monthlyCell = (label) => sheet.getRow(2).getCell(sheet.getRow(1).values.indexOf(label));
assert.equal(sheet.getCell("A2").value, "वैष्णवी");
assert.equal(sheet.getCell("C2").value, "Present\n7h 40m");
assert.equal(sheet.getCell("F2").value, "Holiday");
assert.equal(sheet.getCell("F2").fill.fgColor.argb, "FFF3F4F6");
assert.equal(sheet.getCell("M2").value, "Present\n8h 0m");
assert.equal(monthlyCell("Present").value, 1);
assert.equal(monthlyCell("Comp-off").value, 0);
assert.equal(monthlyCell("Absent").value, 1);
assert.equal(monthlyCell("Half day").value, 1);
assert.equal(monthlyCell("Total hours").numFmt, "[h]:mm");
const total = monthlyCell("Total hours").value;
const serial =
  total instanceof Date ? total.getTime() / 86400000 + 25569 : total;
assert.ok(Math.abs(serial * 1440 - 1180) < 0.00001);
console.log(
  "PASS: Monthly Excel shows Sunday attendance without adding it to normal Present count.",
);

const creditedReport = monthlyData({
  month: "2026-10",
  employees: [{ id: 1, name: "A", status: "Active" }],
  records: [
    { employeeId: 1, date: "2026-10-04", status: "Present" },
    { employeeId: 1, date: "2026-10-11", status: "Half day" },
  ],
  compOffCredits: [
    { employeeId: 1, date: "2026-10-04", presentCredit: 1, halfDayCredit: 0 },
    { employeeId: 1, date: "2026-10-11", presentCredit: 0, halfDayCredit: 1 },
  ],
});
const creditedBook = await buildMonthlyWorkbook(creditedReport, "2026-10");
const creditedSheet = creditedBook.worksheets[0];
const creditedCell = (label) => creditedSheet.getRow(2).getCell(creditedSheet.getRow(1).values.indexOf(label));
assert.equal(creditedCell("Present").value, 0);
assert.equal(creditedCell("Comp-off").value, 1.5);
assert.equal(creditedCell("Half day").value, 0);
assert.equal(creditedSheet.getRow(1).values.includes("Comp-off Half day"), false);
assert.equal(creditedSheet.getCell("F2").fill.fgColor.argb, "FFDCFCE7");
assert.equal(creditedSheet.getCell("F2").border.top.color.argb, "FF8B5CF6");
assert.equal(creditedSheet.getCell("M2").border.top.color.argb, "FF8B5CF6");
console.log("PASS: holiday work contributes only its comp-off credit to monthly Present total.");

assert.equal(monthlyCell("Daily working avg").numFmt, "[h]:mm");
const avgCell = monthlyCell("Daily working avg").value;
const avgSerial =
  avgCell instanceof Date ? avgCell.getTime() / 86400000 + 25569 : avgCell;
assert.ok(Math.abs(avgSerial * 1440 - 470) < 0.0001);
assert.equal(report.people[0].averageMinutes, 470);
const emptyAverage = monthlyData({
  month: "2026-10",
  employees: [{ id: 1, status: "Active" }],
  records: [{ employeeId: 1, date: "2026-10-01", status: "Absent" }],
}).people[0];
assert.equal(emptyAverage.averageMinutes, null);
console.log(
  "PASS: monthly average excludes half-days by default and leaves zero-day average blank.",
);

const hidden = await buildMonthlyWorkbook(
  { ...report, showDailyWorkingAverage: false },
  "2026-10",
);
const loadedHidden = new ExcelJS.Workbook();
await loadedHidden.xlsx.load(await hidden.xlsx.writeBuffer());
assert.equal(loadedHidden.worksheets[0].columnCount, 38);
assert.ok(
  !loadedHidden.worksheets[0].getRow(1).values.includes("Daily working avg"),
);
console.log("PASS: disabling the average removes the Excel column.");

const compact = await buildMonthlyWorkbook(report, "2026-10", {
  statusOnly: true,
});
const compactLoaded = new ExcelJS.Workbook();
await compactLoaded.xlsx.load(await compact.xlsx.writeBuffer());
const compactSheet = compactLoaded.worksheets[0];
assert.equal(compactSheet.columnCount, 37);
assert.equal(compactSheet.getCell("C2").value, "P");
assert.equal(compactSheet.getCell("D2").value, "H");
assert.equal(compactSheet.getCell("E2").value, "A");
assert.equal(compactSheet.getCell("F2").value, "Holiday");
const compactCell = (label) => compactSheet.getRow(2).getCell(compactSheet.getRow(1).values.indexOf(label));
assert.equal(compactCell("Present").value, 1);
assert.equal(compactCell("Comp-off").value, 0);
assert.equal(compactCell("Absent").value, 1);
assert.equal(compactCell("Half day").value, 1);
assert.equal(compactSheet.getCell("D2").fill.fgColor.argb, "FFFEF3C7");
assert.ok(
  !compactSheet.getRow(1).values.some((v) => /hours|avg/i.test(String(v))),
);
console.log(
  "PASS: status-only export preserves colored statuses and counts without any time columns.",
);

for (const statusOnly of [false, true]) {
  for (const showAttended of [false, true]) {
    const fixture = monthlyData({
      month: "2026-10",
      employees: [{ id: 1, name: "Toggle test", status: "Active" }],
      records: [
        { employeeId: 1, date: "2026-10-01", status: "Present" },
        { employeeId: 1, date: "2026-10-02", status: "Attended" },
        { employeeId: 1, date: "2026-10-03", status: "Absent" },
      ],
    });
    const book = await buildMonthlyWorkbook(fixture, "2026-10", {
      statusOnly,
      showAttended,
    });
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(await book.xlsx.writeBuffer());
    const sheet = loaded.worksheets[0];
    const headers = sheet.getRow(1).values;
    for (const label of ["Present", "Absent", "Half day"])
      assert.ok(headers.includes(label));
    assert.equal(headers.includes("Attended"), showAttended);
    assert.equal(sheet.getRow(2).getCell(headers.indexOf("Present")).value, 1);
    assert.equal(sheet.getRow(2).getCell(headers.indexOf("Absent")).value, 1);
    if (showAttended)
      assert.equal(
        sheet.getRow(2).getCell(headers.indexOf("Attended")).value,
        1,
      );
  }
}
console.log(
  "PASS: Attended export toggle preserves other counts in both export formats.",
);
