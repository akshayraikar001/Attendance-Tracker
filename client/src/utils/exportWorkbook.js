import { attendanceNotes } from "../../../shared/attendance-notes.js";
// Excel serial values keep local wall-clock times unchanged across time zones.
const clockValue = (time) =>
  time
    ? (Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))) / 1440
    : null;
const durationValue = (minutes) => (minutes == null ? null : minutes / 1440);
const dateValue = (date) =>
  date
    ? Date.UTC(
        ...date.split("-").map((v, i) => Number(v) - (i === 1 ? 1 : 0)),
      ) /
        86400000 +
      25569
    : null;
export async function buildAttendanceWorkbook(
  records,
  { simple = false, employeeReport = false } = {},
) {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  book.creator = "Dayline";
  const sheet = book.addWorksheet(simple ? "Daily report" : "Attendance", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  let columns = simple
    ? [
        ["Name", "name", 26],
        ["In time", "inTime", 16],
        ["Out time", "outTime", 20],
        ["Total hours", "workedMinutes", 18],
        ["Status", "status", 18],
        ["Comp-off", "compOffPresent", 18],
      ]
    : [
        ["Date", "date", 16],
        ["Name", "name", 26],
        ["Department", "department", 24],
        ["Status", "status", 18],
        ["Comp-off", "compOffPresent", 18],
        ["Entry method", "mode", 18],
        ["In time", "inTime", 16],
        ["Out time", "outTime", 20],
        ["Total hours", "workedMinutes", 18],
        ["Late", "lateMinutes", 16],
        ["Early departure", "earlyMinutes", 20],
        ["Overtime", "overtimeMinutes", 16],
        ["Notes", "notes", 40],
      ];
  if (employeeReport)
    columns = columns.filter(
      ([, key]) => !["mode", "lateMinutes", "earlyMinutes"].includes(key),
    );
  sheet.columns = columns.map(([header, key, width]) => ({
    header,
    key,
    width,
  }));
  const colors = {
    Present: ["DCFCE7", "166534"],
    Absent: ["FEE2E2", "991B1B"],
    "Half day": ["FEF3C7", "92400E"],
    Attended: ["EDE9FE", "5B21B6"],
    "In progress": ["DBEAFE", "1E40AF"],
    Unmarked: ["E5E7EB", "374151"],
    Holiday: ["F3F4F6", "6B7280"],
  };
  for (const entry of records) {
    const values = {
      ...entry,
      compOffPresent: (entry.compOffPresent || 0) + (entry.compOffHalfDay || 0) * 0.5,
      notes: attendanceNotes(entry.notes),
      date: dateValue(entry.date),
      inTime: clockValue(entry.inTime),
      outTime: entry.outTime
        ? clockValue(entry.outTime) + (entry.overnight ? 1 : 0)
        : null,
      mode:
        entry.mode === "time"
          ? "In / out time"
          : entry.mode === "manual"
            ? "Direct status"
            : "",
    };
    for (const key of [
      "workedMinutes",
      "lateMinutes",
      "earlyMinutes",
      "overtimeMinutes",
    ])
      values[key] = durationValue(entry[key]);
    const row = sheet.addRow(values);
    row.height = 26;
    if (entry.compOffPresent || entry.compOffHalfDay) {
      row.getCell("compOffPresent").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3E8FF" } };
    }
    for (const [, key] of columns) {
      const cell = row.getCell(key);
      cell.font = { name: "Calibri", size: 12 };
      cell.alignment = { vertical: "middle", wrapText: true };
      if (key === "date") cell.numFmt = "yyyy-mm-dd";
      if (key === "inTime" || key === "outTime")
        cell.numFmt =
          key === "outTime" && entry.overnight ? 'hh:mm "(+1 day)"' : "hh:mm";
      if (key.endsWith("Minutes")) cell.numFmt = "[h]:mm";
    }
    const status = row.getCell("status");
    const [bg, fg] = colors[entry.status] || colors.Unmarked;
    status.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF" + bg },
    };
    status.font = {
      name: "Calibri",
      size: 12,
      bold: true,
      color: { argb: "FF" + fg },
    };
    if (entry.compOffPresent || entry.compOffHalfDay)
      status.border = Object.fromEntries(["top", "bottom", "left", "right"].map((side) => [side, { style: "thin", color: { argb: "FF8B5CF6" } }]));
  }
  sheet.getRow(1).height = 30;
  sheet.getRow(1).eachCell((cell) => {
    cell.font = {
      name: "Calibri",
      size: 12,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF256B52" },
    };
    cell.alignment = { vertical: "middle" };
  });
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, sheet.rowCount), column: columns.length },
  };
  sheet.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
  return book;
}
export async function downloadAttendanceWorkbook(
  records,
  {
    filename = "dayline-attendance.xlsx",
    simple = false,
    employeeReport = false,
  } = {},
) {
  const book = await buildAttendanceWorkbook(records, {
    simple,
    employeeReport,
  });
  const bytes = await book.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Allow the browser to begin reading the download before releasing the URL.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function buildMonthlyWorkbook(
  report,
  month,
  { statusOnly = false, showAttended = false } = {},
) {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Monthly " + month, {
    views: [{ state: "frozen", xSplit: 2, ySplit: 1 }],
  });
  sheet.columns = [
    { header: "Name", key: "name", width: 25 },
    { header: "Department", key: "department", width: 22 },
    ...report.days.map((day) => ({
      header: day.date.slice(-2) + " " + day.weekday,
      key: day.date,
      width: 16,
    })),
    { header: "Present", key: "present", width: 12 },
    { header: "Comp-off", key: "compOffPresent", width: 18 },
    { header: "Absent", key: "absent", width: 12 },
    { header: "Half day", key: "half", width: 12 },
    ...(showAttended
      ? [{ header: "Attended", key: "attended", width: 12 }]
      : []),
    ...(!statusOnly
      ? [{ header: "Total hours", key: "total", width: 16 }]
      : []),
    ...(!statusOnly && report.showDailyWorkingAverage !== false
      ? [{ header: "Daily working avg", key: "average", width: 22 }]
      : []),
  ];
  const colors = {
    Present: ["DCFCE7", "166534"],
    Absent: ["FEE2E2", "991B1B"],
    "Half day": ["FEF3C7", "92400E"],
    Attended: ["EDE9FE", "5B21B6"],
    "In progress": ["DBEAFE", "1E40AF"],
    Holiday: ["F3F4F6", "6B7280"],
    Unmarked: ["FFFFFF", "6B7280"],
  };
  for (const person of report.people) {
    const row = sheet.addRow({
      name: person.name,
      department: person.department,
      present: person.counts.Present - person.compOffPresent,
      compOffPresent: person.compOffPresent,
      absent: person.counts.Absent,
      half: person.counts["Half day"],
      attended: person.counts.Attended,
      total: person.totalMinutes / 1440,
      average:
        person.averageMinutes == null ? null : person.averageMinutes / 1440,
    });
    row.height = 42;
    if (!statusOnly) row.getCell("total").numFmt = "[h]:mm";
    if (!statusOnly && report.showDailyWorkingAverage !== false)
      row.getCell("average").numFmt = "[h]:mm";
    for (const entry of person.entries) {
      const cell = row.getCell(entry.date);
      cell.value = statusOnly
        ? {
            Present: "P",
            Absent: "A",
            "Half day": "H",
            Holiday: "Holiday",
            Attended: "AT",
            "In progress": "IP",
            Unmarked: "—",
          }[entry.status] || entry.status
        : entry.status +
          (entry.workedMinutes == null
            ? ""
            : `\n${Math.floor(entry.workedMinutes / 60)}h ${entry.workedMinutes % 60}m`);
      cell.alignment = {
        wrapText: true,
        vertical: "middle",
        horizontal: "center",
      };
      const [bg, fg] = colors[entry.status] || colors.Unmarked;
      cell.font = {
        name: "Calibri",
        size: 11,
        bold: true,
        color: { argb: "FF" + fg },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF" + bg },
      };
      if (entry.compOffPresent || entry.compOffHalfDay)
        cell.border = Object.fromEntries(["top", "bottom", "left", "right"].map((side) => [side, { style: "thin", color: { argb: "FF8B5CF6" } }]));
    }
  }
  sheet.getRow(1).eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF256B52" },
    };
  });
  sheet.getRow(1).height = 25;
  sheet.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
  return book;
}
export async function downloadMonthlyWorkbook(report, month, options = {}) {
  const book = await buildMonthlyWorkbook(report, month, options);
  const bytes = await book.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `monthly-attendance-${month}${options.statusOnly ? "-status-only" : ""}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
