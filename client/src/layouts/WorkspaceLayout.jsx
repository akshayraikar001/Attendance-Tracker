import { holidayAdjustedRecords } from "../../../shared/calendar.js";
import { isHolidayWork } from "../../../shared/comp-off.js";
import SendEmployeeReport from "../pages/reports/SendEmployeeReport.jsx";
import LocationTracking from "../pages/locations/LocationTracking.jsx";
import TimeAway from "../pages/attendance/TimeAway.jsx";
import useTheme from "../hooks/useTheme.js";
import { today, fmt, shortDate, initials } from "../utils/display.js";
import { defaultRules } from "../constants/attendance.js";
import Topbar from "./Topbar.jsx";
import Sidebar from "./Sidebar.jsx";
import api from "../services/api.js";
import WorkedTime from "../components/common/WorkedTime.jsx";
import LeaveApproval from "../pages/leave/LeaveApproval.jsx";
import CompOff from "../pages/comp-off/CompOff.jsx";
import { savedPage } from "../utils/navigation.js";
import WhatsAppSettings from "../pages/whatsapp/WhatsAppSettings.jsx";
import EmployeeReport from "../pages/reports/EmployeeReport.jsx";
import UserManagement, {
  AccountSettings,
} from "../pages/account/UserManagement.jsx";
import {
  TimeFormatContext,
  TimeInput,
} from "../components/common/TimeDisplay.jsx";
import { formatTime } from "../../../shared/time.js";
import WorkspaceSettings from "../pages/settings/WorkspaceSettings.jsx";
import BulkAttendance from "../pages/attendance/BulkAttendance.jsx";
import MonthlyReport from "../pages/reports/MonthlyReport.jsx";
import DateNavigator, {
  RangeNavigator,
} from "../components/common/DateNavigator.jsx";
import { holidayForDate } from "../../../shared/calendar.js";
import AttendanceCalendar from "../pages/calendar/AttendanceCalendar.jsx";
import { downloadAttendanceWorkbook } from "../utils/exportWorkbook.js";
import TimingSettings, {
  effectiveRules,
} from "../pages/settings/TimingSettings.jsx";
import DailyReport from "../pages/reports/DailyReport.jsx";
import React, { useEffect, useState } from "react";
import {
  CalendarDays,
  Users,
  Settings,
  ArrowUpRight,
  ArrowDownRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  Search,
  Download,
  Clock,
  Check,
  CheckCheck,
  ArrowRight,
  Ellipsis,
  X,
  Sun,
  SlidersHorizontal,
  CheckCircle2,
  AlertCircle,
  Briefcase,
  Mail,
} from "lucide-react";
const initialDate = today();
export default function WorkspaceLayout({
  user = { name: "Workspace admin", role: "Admin" },
  onLogout = async () => {},
}) {
  const [theme, setTheme] = useTheme();
  const [page, setPage] = useState(() => savedPage(localStorage, user.role)),
    [employees, setEmployees] = useState([]),
    [savedRecords, setRecords] = useState([]),
    [holidays, setHolidays] = useState([]),
    [compOffData, setCompOffData] = useState(null),
    [catalog, setCatalog] = useState({ departments: [], roles: [] }),
    [bulkOpen, setBulkOpen] = useState(false),
    [rules, setRules] = useState(defaultRules),
    [date, setDate] = useState(initialDate),
    [search, setSearch] = useState(""),
    [department, setDepartment] = useState("All departments"),
    [filter, setFilter] = useState("All statuses"),
    [modal, setModal] = useState(null),
    [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [from, setFrom] = useState(initialDate.slice(0, 7) + "-01"),
    [to, setTo] = useState(initialDate),
    [reportTab, setReportTab] = useState("Daily report");
  const [calendarEmployee, setCalendarEmployee] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const reportTabLabel = (tab) => {
    if (tab === "Daily report") {
      const d = new Date(date + "T12:00:00");
      return `${d.toLocaleDateString("en-GB")} Daily report`;
    }
    if (tab === "Monthly report") {
      const d = new Date(date + "T12:00:00");
      return `${d.toLocaleDateString("en-US", { month: "long", year: "numeric" })} Monthly report`;
    }
    return tab;
  };
  useEffect(() => {
    try {
      localStorage.setItem("dayline-page", page);
    } catch {}
  }, [page]);
  async function load() {
    try {
      const [e, a, r, holidays, catalog, compOff] = await Promise.all([
        api("/employees"),
        api("/attendance"),
        api("/settings"),
        api("/holidays"),
        api("/catalog"),
        api("/comp-off").catch((e) => ({ error: e.message })),
      ]);
      setCompOffData(compOff);
      setHolidays(holidays);
      setCatalog(catalog);
      setEmployees(e);
      setRecords(a);
      setRules(r);
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (toast) {
      const id = setTimeout(() => setToast(""), 4000);
      return () => clearTimeout(id);
    }
  }, [toast]);
  const navigate = (p) => {
    setMobileMenuOpen(false);
    setPage(p);
    setSearch("");
    setFilter("All statuses");
    setDepartment("All departments");
  };
  const records = holidayAdjustedRecords(
    savedRecords,
    holidays,
    rules.weeklyOffDays ?? [0],
  );
  const creditAt = (employeeId, day) =>
    compOffData?.credits?.find(
      (c) => c.employeeId === employeeId && c.date === day,
    );
  const active = employees.filter((e) => e.status === "Active");
  const daily = records.filter((r) => r.date === date);
  const holiday = holidayForDate(date, holidays, rules.weeklyOffDays ?? [0]);
  const present = daily.filter((r) => r.status === "Present").length,
    absent = daily.filter((r) => r.status === "Absent").length,
    half = daily.filter((r) => r.status === "Half day").length,
    attended = daily.filter((r) => r.status === "Attended").length,
    late = daily.filter((r) => r.lateMinutes > 0).length;
  const inProgress = daily.filter((r) => r.status === "In progress").length;
  const unmarked = holiday
    ? 0
    : active.filter((e) => !daily.some((r) => r.employeeId === e.id)).length;
  const departments = [
    ...new Set([
      ...catalog.departments.map((d) => d.name),
      ...employees.map((e) => e.department),
    ]),
  ];
  const match = (e) =>
    (!search ||
      (e.name + " " + e.email + " " + (e.phone || ""))
        .toLowerCase()
        .includes(search.toLowerCase())) &&
    (department === "All departments" || department === e.department);
  const rows = employees
    .filter(
      (e) => e.status === "Active" || daily.some((r) => r.employeeId === e.id),
    )
    .map((e) => ({
      ...e,
      ...daily.find((r) => r.employeeId === e.id),
      employeeId: e.id,
      status:
        daily.find((r) => r.employeeId === e.id)?.status ||
        (holiday ? "Holiday" : "Unmarked"),
      compOffPresent: creditAt(e.id, date)?.presentCredit || 0,
      compOffHalfDay: creditAt(e.id, date)?.halfDayCredit || 0,
    }))
    .filter(match)
    .filter(
      (r) =>
        filter === "All statuses" ||
        r.status === filter ||
        (filter === "Late arrival" && r.lateMinutes > 0),
    );
  const report = records
    .filter((r) =>
      reportTab === "Attendance details"
        ? r.date === date
        : r.date >= from && r.date <= to,
    )
    .filter(match)
    .filter(
      (r) =>
        filter === "All statuses" ||
        r.status === filter ||
        (filter === "Late arrival" && r.lateMinutes > 0),
    )
    .map((r) => ({ ...r, compOffPresent: creditAt(r.employeeId, r.date)?.presentCredit || 0,
      compOffHalfDay: creditAt(r.employeeId, r.date)?.halfDayCredit || 0 }));
  const reportExtra = (employeeId) =>
    (compOffData?.credits || [])
      .filter(
        (c) =>
          c.employeeId === employeeId &&
          (reportTab === "Attendance details"
            ? c.date === date
            : c.date >= from && c.date <= to),
      )
      .reduce((n, c) => n + c.presentCredit + c.halfDayCredit * 0.5, 0);
  async function exportExcel(data = report) {
    try {
      await downloadAttendanceWorkbook(data, {
        employeeReport: reportTab === "Employee summary",
      });
      setToast("Excel report exported successfully");
    } catch {
      setToast("Could not export Excel. Please try again.");
    }
  }
  async function save(url, data, method, message) {
    setSaving(true);
    try {
      await api(url, data, method);
      await load();
      if (url !== "/attendance") setModal(null);
      setToast(
        message +
          (url === "/attendance"
            ? ". Select another employee to continue, or Cancel to close."
            : ""),
      );
    } catch (e) {
      setToast(e.message);
    } finally {
      setSaving(false);
    }
  }
  function selectAttendance(employeeId, entryDate) {
    const numericEmployeeId = Number(employeeId);
    const employee = employees.find((e) => e.id === numericEmployeeId);
    const existing = savedRecords.find(
      (r) => r.employeeId === numericEmployeeId && r.date === entryDate,
    );
    const timing = {
      ...defaultRules,
      ...(effectiveRules(rules || defaultRules, employee, entryDate) || {}),
    };
    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(entryDate || "")
      ? entryDate
      : initialDate;
    const automaticAbsence =
      existing?.wasAutoAbsent && existing.status === "Absent";
    setModal({
      type: "attendance",
      timeTouched: false,
      data: {
        employeeId: numericEmployeeId || active[0]?.id || "",
        date: safeDate,
        mode: automaticAbsence ? "time" : existing?.mode || "time",
        inTime:
          typeof existing?.inTime === "string"
            ? existing.inTime
            : existing
              ? ""
              : timing.shiftStart,
        outTime: typeof existing?.outTime === "string" ? existing.outTime : "",
        overnight: Boolean(existing?.overnight),
        status: ["Present", "Absent", "Half day", "Attended"].includes(
          existing?.status,
        )
          ? existing.status
          : "Present",
        notes:
          automaticAbsence &&
          existing.notes ===
            "Automatically marked Absent after day end: no attendance was recorded."
            ? ""
            : existing?.notes || "",
      },
    });
  }
  function openAttendance(row) {
    const employeeId = Number(row?.employeeId || active[0]?.id || 0);
    selectAttendance(employeeId, row?.date || date || initialDate);
  }
  const changeDate = (n) => {
    const d = new Date(date + "T12:00:00");
    d.setDate(d.getDate() + n);
    setDate(d.toLocaleDateString("en-CA"));
  };
  const statusBadge = (s) => (
    <span className={"badge " + s.toLowerCase().replaceAll(" ", "-")}>
      <i />
      {s}
    </span>
  );
  function person(row) {
    return (
      <div className="person">
        <span className={"avatar color-" + ((row.employeeId || row.id) % 5)}>
          {initials(row.name)}
        </span>
        <span>
          <strong>{row.name}</strong>
          <small>{row.email || "No email added"}</small>
        </span>
      </div>
    );
  }
  const searchBox = (
    <div className="search">
      <Search size={17} />
      <input
        aria-label="Search employees"
        placeholder="Search employees..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <span>⌘ K</span>
    </div>
  );
  const departmentSelect = (
    <select
      aria-label="Department filter"
      value={department}
      onChange={(e) => setDepartment(e.target.value)}
    >
      <option>All departments</option>
      {departments.map((d) => (
        <option key={d}>{d}</option>
      ))}
    </select>
  );
  function attendanceTable(data, reportMode = false) {
    return (
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Employee</th>
              {reportMode && <th>Date</th>}
              <th>Department</th>
              <th>Status</th>
              <th>Comp-off earned</th>
              <th>In time</th>
              <th>Out time</th>
              <th>Work hours</th>
              {!reportMode && <th>Notes</th>}
              {reportMode ? (
                <>
                  <th>Late</th>
                  <th>Early exit</th>
                  <th>Overtime</th>
                  <th>Method / notes</th>
                </>
              ) : (
                <th>Activity</th>
              )}
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((row) => (
              <tr key={row.employeeId + "-" + (row.date || date)} className={row.compOffPresent || row.compOffHalfDay ? "comp-off-earned" : ""}>
                <td>{person(row)}</td>
                {reportMode && <td>{shortDate(row.date)}</td>}
                <td>
                  <span className="department">{row.department}</span>
                </td>
                <td>{statusBadge(row.status)}</td>
                <td>{row.compOffPresent || row.compOffHalfDay ? `+${row.compOffPresent + row.compOffHalfDay * 0.5} day` : "—"}</td>
                <td>{formatTime(row.inTime, rules.timeFormat)}</td>
                <td>
                  {formatTime(row.outTime, rules.timeFormat)}
                  {row.overnight ? <small>Next day</small> : null}
                </td>
                <td className="work-hours">
                  <WorkedTime entry={row} />
                </td>
                {!reportMode && (
                  <td className="attendance-note">{row.notes || "—"}</td>
                )}
                {reportMode ? (
                  <>
                    <td>{fmt(row.lateMinutes)}</td>
                    <td>{fmt(row.earlyMinutes)}</td>
                    <td>{fmt(row.overtimeMinutes)}</td>
                    <td>
                      <small>
                        {row.mode === "manual"
                          ? "Direct status"
                          : "In / out time"}
                      </small>
                      <small>{row.notes || "—"}</small>
                    </td>
                  </>
                ) : (
                  <td>
                    {row.overtimeMinutes > 0 ? (
                      <span className="activity purple">
                        <Clock size={12} /> {fmt(row.overtimeMinutes)} OT
                      </span>
                    ) : row.mode === "manual" ? (
                      <span className="activity muted">Manual entry</span>
                    ) : row.status === "In progress" ? (
                      <span className="activity pending">
                        <Clock size={14} /> Awaiting clock out
                      </span>
                    ) : row.status === "Holiday" ? (
                      <span className="muted">
                        Holiday · no attendance required
                      </span>
                    ) : row.status === "Unmarked" ? (
                      <span className="muted">Not recorded</span>
                    ) : (
                      <span className="activity muted">
                        <CheckCheck size={14} />{" "}
                        {row.status === "Present"
                          ? "Full-day hours"
                          : row.status === "Half day"
                            ? "Half-day hours"
                            : row.status === "Attended"
                              ? "Attended · below half-day hours"
                              : "No qualifying hours"}
                      </span>
                    )}
                  </td>
                )}
                <td>
                  <button
                    className="icon-btn"
                    aria-label={"Edit attendance for " + row.name}
                    onClick={() => openAttendance(row)}
                  >
                    <Ellipsis size={18} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.length && (
          <div className="empty">
            <CalendarDays />
            <h3>
              {loading
                ? "Loading your workspace…"
                : "No attendance records found"}
            </h3>
          </div>
        )}
      </div>
    );
  }
  return (
    <TimeFormatContext.Provider value={rules.timeFormat ?? "12h"}>
      <div className="app">
        <Sidebar
          mobileMenuOpen={mobileMenuOpen}
          setMobileMenuOpen={setMobileMenuOpen}
          sidebarCollapsed={sidebarCollapsed}
          setSidebarCollapsed={setSidebarCollapsed}
          user={user}
          page={page}
          navigate={navigate}
          employees={employees}
          onLogout={onLogout}
          setToast={setToast}
        />
        <div className="main-shell" inert={mobileMenuOpen ? "" : undefined}>
          <Topbar
            mobileMenuOpen={mobileMenuOpen}
            onOpenMenu={() => setMobileMenuOpen(true)}
            page={page}
            theme={theme}
            setTheme={setTheme}
            user={user}
            navigate={navigate}
            onLogout={onLogout}
            setToast={setToast}
          />
          <main>
            <div className="page-heading">
              <div>
                <div className="eyebrow">YOUR WORKDAY, AT A GLANCE</div>
                <h1>
                  {[
                    "User management",
                    "My account",
                    "Time away",
                    "Comp-off",
                  ].includes(page)
                    ? page
                    : page === "Calendar"
                      ? "Attendance calendar"
                      : page === "Overview"
                        ? "Attendance overview"
                        : page === "Settings"
                          ? "Workspace settings"
                          : page === "Employees"
                            ? "Your people"
                            : page === "Reports"
                              ? "Attendance reports"
                              : page === "Leave Approval"
                                ? "Leave Approval"
                                : page === "WhatsApp attendance"
                                  ? "WhatsApp attendance"
                                  : "Attendance register"}
                </h1>
              </div>
              <div className="heading-actions">
                {page === "Employees" ? (
                  <button
                    className="primary"
                    onClick={() =>
                      setModal({
                        type: "employee",
                        data: {
                          name: "",
                          email: "",
                          phone: "",
                          department: departments.includes("Development")
                            ? "Development"
                            : departments[0] || "",
                          role: "",
                          status: "Active",
                          inactiveDate: "",
                        },
                      })
                    }
                  >
                    <Plus size={17} /> Add employee
                  </button>
                ) : (
                  ["Overview", "Attendance", "Calendar", "Reports"].includes(
                    page,
                  ) && (
                    <>
                      {page === "Reports" &&
                        ![
                          "Daily report",
                          "Monthly report",
                          "Employee report",
                          "Send Emp Report",
                        ].includes(reportTab) && (
                          <button
                            className="button"
                            onClick={() =>
                              exportExcel(page === "Reports" ? report : daily)
                            }
                          >
                            <Download size={16} /> Export Excel
                          </button>
                        )}
                      {(page === "Overview" || page === "Attendance") && (
                        <>
                          <button
                            className="button"
                            onClick={() => setBulkOpen("attendance")}
                          >
                            Bulk attendance
                          </button>
                          <button
                            className="button"
                            onClick={() => setBulkOpen("reset")}
                          >
                            Reset attendance
                          </button>
                        </>
                      )}
                      {page === "Calendar" && (
                        <select
                          className="calendar-employee-filter"
                          aria-label="Calendar employee"
                          value={calendarEmployee}
                          onChange={(e) => setCalendarEmployee(e.target.value)}
                        >
                          <option value="">All</option>
                          {employees.map((employee) => (
                            <option key={employee.id} value={employee.id}>
                              {employee.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        className="primary"
                        onClick={() =>
                          openAttendance(
                            page === "Calendar" && calendarEmployee
                              ? { employeeId: calendarEmployee, date }
                              : undefined,
                          )
                        }
                      >
                        <Plus size={17} /> Record attendance
                      </button>
                    </>
                  )
                )}
              </div>
            </div>
            {error && (
              <div className="error-banner">
                <AlertCircle size={18} />
                <div>
                  <strong>Couldn’t connect to your workspace</strong>
                  <p>{error}</p>
                </div>
                <button className="button" onClick={load}>
                  Retry
                </button>
              </div>
            )}
            {page === "Calendar" && (
              <AttendanceCalendar
                individual={Boolean(calendarEmployee)}
                employees={
                  calendarEmployee
                    ? employees.filter((e) => String(e.id) === calendarEmployee)
                    : employees
                }
                records={
                  calendarEmployee
                    ? records.filter(
                        (r) => String(r.employeeId) === calendarEmployee,
                      )
                    : records
                }
                holidays={holidays}
                weeklyOffDays={rules.weeklyOffDays ?? [0]}
                date={date}
                setDate={setDate}
                onEdit={openAttendance}
                canManageHolidays={user.role === "Admin"}
                onHolidaySave={async (holidayDate, data) => {
                  await api("/holidays/" + holidayDate, data, "PUT");
                  setHolidays(await api("/holidays"));
                  setToast(data.active ? "Holiday saved" : "Holiday removed");
                }}
              />
            )}
            {holiday && (page === "Overview" || page === "Attendance") && (
              <p className="holiday-banner">Holiday · {holiday.name}</p>
            )}
            {(page === "Overview" || page === "Attendance") && (
              <>
                <div className="date-toolbar">
                  <div className="date-control">
                    <CalendarDays size={16} />
                    <input
                      type="date"
                      aria-label="Attendance date"
                      value={date}
                      onChange={(e) =>
                        e.target.value && setDate(e.target.value)
                      }
                    />
                    <button
                      aria-label="Previous day"
                      onClick={() => changeDate(-1)}
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <button aria-label="Next day" onClick={() => changeDate(1)}>
                      <ChevronRight size={15} />
                    </button>
                  </div>
                  <button
                    className="today-button"
                    onClick={() => setDate(initialDate)}
                  >
                    Today
                  </button>
                  <span className="toolbar-note">
                    <span className="live-dot" />
                    {date === initialDate ? "Live overview" : "Daily overview"}
                    <span className="dot-separator">•</span>
                    {active.length} active employees
                  </span>
                </div>
                {page === "Overview" && (
                  <div className="stat-grid">
                    {[
                      {
                        title: "Total employees",
                        value: active.length,
                        icon: Users,
                        color: "gray",
                        sub: "Across " + departments.length + " departments",
                      },
                      {
                        title: "Present today",
                        value: present,
                        icon: CheckCircle2,
                        color: "green",
                        sub:
                          (active.length
                            ? Math.round((present / active.length) * 100)
                            : 0) + "% of your team",
                      },
                      {
                        title: "Comp-off Present",
                        value: (compOffData?.credits || [])
                          .filter((c) => c.date === date)
                          .reduce((n, c) => n + c.presentCredit + c.halfDayCredit * 0.5, 0),
                        icon: CheckCheck,
                        color: "green",
                        sub: "Comp-off credit today",
                      },
                      {
                        title: "Absent today",
                        value: absent,
                        icon: CalendarDays,
                        color: "red",
                        sub: unmarked + " not yet marked",
                      },
                      {
                        title: "Late arrivals",
                        value: late,
                        icon: Clock,
                        color: "orange",
                        sub:
                          half +
                          " half-day" +
                          (half === 1 ? "" : "s") +
                          " recorded",
                      },
                    ].map((s) => (
                      <div className="stat-card" key={s.title}>
                        <div className="stat-top">
                          <span>{s.title}</span>
                          <span className={"stat-icon " + s.color}>
                            <s.icon size={18} />
                          </span>
                        </div>
                        <div className="stat-value">
                          {s.value}
                          <span className={"stat-sub " + s.color}>{s.sub}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {page === "Overview" && (
                  <div className="chart-grid">
                    <section className="card trend-card">
                      <div className="card-heading">
                        <div>
                          <h2>
                            Attendance trends{" "}
                            <span className="tiny-tag">Last 7 days</span>
                          </h2>
                        </div>
                        <div className="chart-legend">
                          <span>
                            <i className="legend-green" />
                            Present
                          </span>
                          <span>
                            <i className="legend-yellow" />
                            Half day
                          </span>
                          <span>
                            <i className="legend-violet" />
                            Attended
                          </span>
                          <span>
                            <i className="legend-pink" />
                            Absent
                          </span>
                          <span>
                            <i className="legend-blue" />
                            In progress
                          </span>
                        </div>
                      </div>
                      <div className="chart">
                        <div className="chart-labels">
                          {[100, 75, 50, 25, 0].map((n) => (
                            <span key={n}>{n}%</span>
                          ))}
                        </div>
                        <div className="plot">
                          <div className="grid-lines">
                            {[0, 1, 2, 3, 4].map((n) => (
                              <div key={n} />
                            ))}
                          </div>
                          <div className="bars">
                            {Array.from({ length: 7 }, (_, i) => {
                              const d = new Date(date + "T12:00:00");
                              d.setDate(d.getDate() - 6 + i);
                              const ds = d.toLocaleDateString("en-CA");
                              const rs = records.filter((r) => r.date === ds);
                              const count = Math.max(
                                active.length,
                                rs.length,
                                1,
                              );
                              return (
                                <div
                                  className={
                                    "bar-column " +
                                    (ds === date ? "selected" : "")
                                  }
                                  key={ds}
                                >
                                  <div
                                    className="bar-track"
                                    title={`${shortDate(ds)}: ${rs.length} entries`}
                                  >
                                    {[
                                      "In progress",
                                      "Absent",
                                      "Half day",
                                      "Attended",
                                      "Present",
                                    ].map((status) => (
                                      <div
                                        key={status}
                                        className={
                                          "bar-segment " +
                                          status.toLowerCase().replace(" ", "-")
                                        }
                                        style={{
                                          height:
                                            (rs.filter(
                                              (r) => r.status === status,
                                            ).length /
                                              count) *
                                              100 +
                                            "%",
                                        }}
                                      />
                                    ))}
                                  </div>
                                  <span>
                                    {d.toLocaleDateString("en-US", {
                                      weekday: "short",
                                    })}
                                  </span>
                                  <small>
                                    {d.toLocaleDateString("en-US", {
                                      month: "short",
                                      day: "numeric",
                                    })}
                                  </small>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                      <div className="chart-footer">
                        <span>
                          <span className="live-dot" /> A consistent team is a
                          strong team.
                        </span>
                        <button onClick={() => navigate("Reports")}>
                          View reports <ArrowRight size={14} />
                        </button>
                      </div>
                    </section>
                    <section className="card day-card">
                      <div className="card-heading">
                        <div>
                          <h2>The shape of your day</h2>
                        </div>
                        <span className="sun-icon">
                          <Sun size={20} />
                        </span>
                      </div>
                      <div className="donut-wrap">
                        <div
                          className="donut"
                          style={{
                            background: `conic-gradient(#25775a 0 ${(present / Math.max(active.length, daily.length, 1)) * 100}%, #efc36b 0 ${((present + half) / Math.max(active.length, daily.length, 1)) * 100}%,#a78bda 0 ${((present + half + attended) / Math.max(active.length, daily.length, 1)) * 100}%,#e89b9a 0 ${((present + half + attended + absent) / Math.max(active.length, daily.length, 1)) * 100}%,#7aabd4 0 ${((present + half + attended + absent + inProgress) / Math.max(active.length, daily.length, 1)) * 100}%,#edf0ee 0 100%)`,
                          }}
                        >
                          <div>
                            <strong>
                              {active.length
                                ? Math.round(
                                    ((present + half * 0.5) / active.length) *
                                      100,
                                  )
                                : 0}
                              <span>%</span>
                            </strong>
                            <small>attendance rate</small>
                          </div>
                        </div>
                      </div>
                      <div className="breakdown">
                        {[
                          ["Present", present, "legend-green"],
                          ["Half day", half, "legend-yellow"],
                          ["Attended", attended, "legend-violet"],
                          ["Absent", absent, "legend-pink"],
                          ["In progress", inProgress, "legend-blue"],
                          [
                            holiday ? "Holiday" : "Unmarked",
                            holiday
                              ? active.filter(
                                  (e) =>
                                    !daily.some(
                                      (r) =>
                                        r.employeeId === e.id &&
                                        r.status !== "Holiday",
                                    ),
                                ).length
                              : unmarked,
                            "legend-gray",
                          ],
                        ].map(([n, v, c]) => (
                          <div key={n}>
                            <span>
                              <i className={c} />
                              {n}
                            </span>
                            <strong>
                              {v}
                              <small>
                                {Math.round(
                                  (v /
                                    Math.max(active.length, daily.length, 1)) *
                                    100,
                                )}
                                %
                              </small>
                            </strong>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                )}
                {page === "Attendance" && (
                  <section className="card register">
                    <div className="card-heading">
                      <div>
                        <h2>
                          Daily attendance{" "}
                          <span className="tiny-tag">
                            {date === initialDate ? "Today" : shortDate(date)}
                          </span>
                        </h2>
                      </div>
                      <span className="record-count">
                        {daily.length} of {active.length} recorded
                      </span>
                    </div>
                    <div className="table-toolbar">
                      {searchBox}
                      <div className="filters">
                        {departmentSelect}
                        <select
                          aria-label="Status filter"
                          value={filter}
                          onChange={(e) => setFilter(e.target.value)}
                        >
                          {[
                            "All statuses",
                            "In progress",
                            "Present",
                            "Absent",
                            "Half day",
                            "Attended",
                            "Comp off",
                            "Half comp off",
                            "Late arrival",
                            "Unmarked",
                            "Holiday",
                          ].map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {attendanceTable(rows)}
                    <div className="table-footer">
                      <span>Showing {rows.length} employees</span>
                    </div>
                  </section>
                )}
              </>
            )}
            {page === "Location tracking" && user.role === "Admin" && (
              <LocationTracking admin />
            )}
            {page === "Comp-off" && (
              <CompOff
                data={compOffData}
                onReload={load}
                canManage={user.role === "Admin"}
              />
            )}
            {page === "Time away" && user.role === "Admin" && (
              <TimeAway employees={employees} />
            )}
            {page === "User management" && user.role === "Admin" && (
              <UserManagement api={api} user={user} onLogout={onLogout} />
            )}
            {page === "My account" && (
              <AccountSettings api={api} onLogout={onLogout} />
            )}
            {page === "Employees" && (
              <section className="card">
                <div className="card-heading">
                  <div>
                    <h2>
                      Employee directory{" "}
                      <span className="tiny-tag">
                        {employees.length} people
                      </span>
                    </h2>
                  </div>
                </div>
                <div className="table-toolbar">
                  {searchBox}
                  {departmentSelect}
                </div>
                <div className="employee-grid">
                  {employees.filter(match).map((e) => (
                    <div className="employee-card" key={e.id}>
                      <div className="employee-card-top">
                        <span
                          className={"avatar large-avatar color-" + (e.id % 5)}
                        >
                          {initials(e.name)}
                        </span>
                        {statusBadge(e.status)}
                      </div>
                      <h3>{e.name}</h3>
                      <p>{e.role}</p>
                      <span className="department">{e.department}</span>
                      <div className="employee-email">
                        <Mail size={14} />
                        {e.email || "No email added"}
                      </div>
                      <div className="employee-email">
                        Phone: {e.phone || "Not added"}
                      </div>
                      {e.status === "Inactive" && e.inactiveDate && (
                        <div className="employee-email">
                          Left company: {shortDate(e.inactiveDate)}
                        </div>
                      )}
                      <button
                        className="button"
                        onClick={() => setModal({ type: "employee", data: e })}
                      >
                        Edit employee <ArrowUpRight size={14} />
                      </button>
                    </div>
                  ))}
                </div>
                {!employees.filter(match).length && (
                  <div className="empty">
                    <Users />
                    <h3>No employees yet</h3>
                  </div>
                )}
              </section>
            )}
            {page === "Reports" && (
              <div className="tabs report-tabs">
                {[
                  "Daily report",
                  "Monthly report",
                  "Employee report",
                  "Attendance details",
                  "Employee summary",
                  ...(user.role === "Admin" ? ["Send Emp Report"] : []),
                ].map((tab) => (
                  <button
                    key={tab}
                    className={reportTab === tab ? "selected" : ""}
                    onClick={() => setReportTab(tab)}
                  >
                    {reportTabLabel(tab)}
                  </button>
                ))}
              </div>
            )}
            {page === "Reports" && reportTab === "Daily report" && (
              <DailyReport
                employees={employees}
                records={records}
                date={date}
                setDate={setDate}
                holidays={holidays}
                weeklyOffDays={rules.weeklyOffDays ?? [0]}
                compOffCredits={compOffData?.credits || []}
              />
            )}
            {page === "Reports" &&
              reportTab === "Send Emp Report" &&
              user.role === "Admin" && <SendEmployeeReport />}
            {page === "Reports" && reportTab === "Employee report" && (
              <EmployeeReport
                employees={employees}
                records={records}
                holidays={holidays}
                rules={rules}
                compOffCredits={compOffData?.credits || []}
              />
            )}
            {page === "Reports" && reportTab === "Monthly report" && (
              <MonthlyReport
                employees={employees}
                records={records}
                holidays={holidays}
                rules={rules}
                compOffCredits={compOffData?.credits || []}
                onEdit={openAttendance}
                onBulkAttendance={() => setBulkOpen("attendance")}
              />
            )}
            {page === "Reports" &&
              ![
                "Daily report",
                "Monthly report",
                "Employee report",
                "Send Emp Report",
              ].includes(reportTab) && (
                <>
                  <div className="report-controls">
                    {reportTab === "Attendance details" ? (
                      <DateNavigator
                        label="Day"
                        value={date}
                        onChange={setDate}
                      />
                    ) : (
                      <>
                        <DateNavigator
                          label="From"
                          value={from}
                          onChange={setFrom}
                        />
                        <DateNavigator label="To" value={to} onChange={setTo} />
                        <RangeNavigator
                          from={from}
                          to={to}
                          onChange={(r) => {
                            setFrom(r.from);
                            setTo(r.to);
                          }}
                        />
                      </>
                    )}
                    {departmentSelect}
                  </div>
                  {reportTab !== "Attendance details" && from > to && (
                    <p className="error-text">
                      Start date must be before end date.
                    </p>
                  )}
                  <div className="stat-grid">
                    {[
                      [
                        "Attended days",
                        report.filter((r) => r.status === "Attended").length,
                      ],
                      [
                        "Comp-off Present",
                        employees
                          .filter(match)
                          .reduce((n, e) => n + reportExtra(e.id), 0),
                      ],
                      [
                        "Worked hours",
                        fmt(
                          report.reduce(
                            (s, r) => s + (r.workedMinutes || 0),
                            0,
                          ),
                        ),
                      ],
                      [
                        "Overtime",
                        fmt(
                          report.reduce(
                            (s, r) => s + (r.overtimeMinutes || 0),
                            0,
                          ),
                        ),
                      ],
                      [
                        "Late / early events",
                        report.filter((r) => r.lateMinutes > 0).length +
                          " / " +
                          report.filter((r) => r.earlyMinutes > 0).length,
                      ],
                    ]
                      .filter(
                        ([n]) =>
                          reportTab !== "Employee summary" ||
                          n !== "Late / early events",
                      )
                      .map(([n, v]) => (
                        <div className="stat-card" key={n}>
                          <div className="stat-top">{n}</div>
                          <div className="stat-value">{v}</div>
                          <small>Selected reporting period</small>
                        </div>
                      ))}
                  </div>
                  <section className="card">
                    {
                      <div className="table-toolbar">
                        {searchBox}
                        <select
                          value={filter}
                          onChange={(e) => setFilter(e.target.value)}
                          aria-label="Report status"
                        >
                          {[
                            "All statuses",
                            "In progress",
                            "Present",
                            "Absent",
                            "Half day",
                            "Attended",
                            "Comp off",
                            "Half comp off",
                            "Late arrival",
                          ].map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </div>
                    }
                    {reportTab === "Attendance details" ? (
                      attendanceTable(report, true)
                    ) : reportTab === "Employee summary" ? (
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              {[
                                "Employee",
                                "Attended",
                                "Present",
                                "Comp-off P",
                                "Comp-off ½",
                                "Worked",
                                "Overtime",
                              ].map((x) => (
                                <th key={x}>{x}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {employees.filter(match).map((e) => {
                              const rs = report.filter(
                                (r) => r.employeeId === e.id,
                              );
                              return (
                                <tr key={e.id}>
                                  <td>{person(e)}</td>
                                  <td>
                                    {
                                      rs.filter((r) => r.status === "Attended")
                                        .length
                                    }
                                  </td>
                                  <td>
                                    {rs.filter((r) => r.status === "Present" && !isHolidayWork(r, holidays, rules.weeklyOffDays ?? [0]))
                                      .length}
                                    {reportExtra(e.id) ? <small>{reportExtra(e.id) > 0 ? "+" : ""}{reportExtra(e.id)}={rs.filter((r) => r.status === "Present" && !isHolidayWork(r, holidays, rules.weeklyOffDays ?? [0])).length + reportExtra(e.id)}</small> : null}
                                  </td>
                                  <td>{reportExtra(e.id)}</td>
                                  <td>{(compOffData?.credits || []).filter((c) => c.employeeId === e.id && c.date >= from && c.date <= to).reduce((n, c) => n + c.halfDayCredit, 0)}</td>
                                  {["workedMinutes", "overtimeMinutes"].map(
                                    (s) => (
                                      <td key={s}>
                                        {fmt(
                                          rs.reduce(
                                            (a, r) => a + (r[s] || 0),
                                            0,
                                          ),
                                        )}
                                      </td>
                                    ),
                                  )}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </section>
                </>
              )}
            {page === "WhatsApp attendance" && user.role === "Admin" && (
              <WhatsAppSettings
                api={api}
                employees={employees}
                onEmployees={() => navigate("Employees")}
                onReload={load}
              />
            )}
            {page === "Leave Approval" && user.role === "Admin" && (
              <LeaveApproval
                api={api}
                employees={employees}
                onReload={load}
                onOpenWhatsApp={() => navigate("WhatsApp attendance")}
              />
            )}
            {page === "Settings" && (
              <WorkspaceSettings
                rules={rules}
                employees={employees}
                catalog={catalog}
                holidays={holidays}
                api={api}
                onReload={load}
                saving={saving}
                onSave={(next) =>
                  save("/settings", next, "PUT", "Settings saved")
                }
              />
            )}
          </main>
        </div>
        {toast && (
          <div className="toast" role="status">
            <AlertCircle size={18} />
            {toast}
            <button
              aria-label="Dismiss notification"
              onClick={() => setToast("")}
            >
              <X size={15} />
            </button>
          </div>
        )}
        {bulkOpen && (
          <BulkAttendance
            reset={bulkOpen === "reset"}
            records={records}
            holidays={holidays}
            rules={rules}
            employees={employees}
            date={date}
            api={api}
            onClose={() => setBulkOpen(false)}
            onApplied={async (r) => {
              await load();
              setToast(
                bulkOpen === "reset"
                  ? `${r.total} attendance entries reset`
                  : `${r.total} attendance entries saved`,
              );
            }}
          />
        )}
        {modal && (
          <div
            className="modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget && !saving) setModal(null);
            }}
          >
            <section
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="modal-title"
            >
              <div className="modal-header">
                <div>
                  <span className="eyebrow">
                    {modal.type === "employee"
                      ? "YOUR PEOPLE"
                      : "MAKE EVERY DAY COUNT"}
                  </span>
                  <h2 id="modal-title">
                    {modal.type === "employee"
                      ? modal.data.id
                        ? "Edit employee"
                        : "Add employee"
                      : "Record attendance"}
                  </h2>
                </div>
                {
                  <button
                    className="icon-btn"
                    aria-label="Close dialog"
                    onClick={() => setModal(null)}
                    disabled={saving}
                  >
                    <X size={20} />
                  </button>
                }
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = modal.data;
                  if (
                    modal.type === "attendance" &&
                    d.mode === "time" &&
                    !d.inTime &&
                    !d.outTime
                  ) {
                    setSaving(true);
                    api(
                      `/attendance/${Number(d.employeeId)}/${d.date}`,
                      undefined,
                      "DELETE",
                    )
                      .then(async () => {
                        await load();
                        setToast("Clock-in and clock-out cleared");
                      })
                      .catch((error) => setToast(error.message))
                      .finally(() => setSaving(false));
                    return;
                  }
                  modal.type === "employee"
                    ? save(
                        "/employees" + (d.id ? "/" + d.id : ""),
                        d,
                        d.id ? "PUT" : "POST",
                        "Employee saved",
                      )
                    : save(
                        "/attendance",
                        { ...d, employeeId: Number(d.employeeId) },
                        "POST",
                        "Attendance saved",
                      );
                }}
              >
                <fieldset className="modal-fields" disabled={saving}>
                  <datalist id="employee-roles">
                    {[
                      ...new Set([
                        ...catalog.roles.map((r) => r.name),
                        ...employees.map((e) => e.role),
                      ]),
                    ].map((role) => (
                      <option key={role} value={role} />
                    ))}
                  </datalist>
                  <datalist id="employee-departments">
                    {[...new Set(departments)].map((group) => (
                      <option key={group} value={group} />
                    ))}
                  </datalist>
                  {modal.type === "employee" ? (
                    <div className="form-grid">
                      {[
                        ["name", "Full name", "text"],
                        ["email", "Email address (optional)", "email"],
                        ["phone", "WhatsApp phone number (optional)", "tel"],
                        ["department", "Department", "text"],
                        ["role", "Job title", "text"],
                      ].map(([k, l, t]) => (
                        <label key={k}>
                          {l}
                          {k === "department" ? (
                            <select
                              required
                              value={modal.data.department ?? ""}
                              onChange={(e) =>
                                setModal({
                                  ...modal,
                                  data: {
                                    ...modal.data,
                                    department: e.target.value,
                                  },
                                })
                              }
                            >
                              <option value="">Select department</option>
                              {departments.map((department) => (
                                <option key={department} value={department}>
                                  {department}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              autoFocus={k === "name"}
                              required={!["email", "phone"].includes(k)}
                              type={t}
                              list={
                                k === "role"
                                  ? "employee-roles"
                                  : k === "department"
                                    ? "employee-departments"
                                    : undefined
                              }
                              maxLength={
                                k === "email" ? 160 : k === "phone" ? 40 : 80
                              }
                              placeholder={
                                k === "phone" ? "+919999999999" : undefined
                              }
                              value={modal.data[k] ?? ""}
                              onChange={(e) =>
                                setModal({
                                  ...modal,
                                  data: { ...modal.data, [k]: e.target.value },
                                })
                              }
                            />
                          )}
                          {k === "phone" && (
                            <small>
                              Include the country code. This number is used for
                              WhatsApp attendance.
                            </small>
                          )}
                        </label>
                      ))}
                      <label>
                        Status
                        <select
                          value={modal.data.status}
                          onChange={(e) =>
                            setModal({
                              ...modal,
                              data: {
                                ...modal.data,
                                status: e.target.value,
                                inactiveDate:
                                  e.target.value === "Active"
                                    ? ""
                                    : modal.data.inactiveDate || "",
                              },
                            })
                          }
                        >
                          <option>Active</option>
                          <option>Inactive</option>
                        </select>
                      </label>
                      {modal.data.status === "Inactive" && (
                        <label>
                          Left company on
                          <input
                            type="date"
                            required
                            value={modal.data.inactiveDate || ""}
                            onChange={(event) =>
                              setModal({
                                ...modal,
                                data: {
                                  ...modal.data,
                                  inactiveDate: event.target.value,
                                },
                              })
                            }
                          />
                        </label>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="form-grid">
                        <label>
                          Employee
                          <select
                            required
                            value={modal.data.employeeId}
                            onChange={(e) =>
                              selectAttendance(e.target.value, modal.data.date)
                            }
                          >
                            <option value="">Select employee</option>
                            {active.map((e) => (
                              <option value={e.id} key={e.id}>
                                {e.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <DateNavigator
                          label="Date"
                          value={modal.data.date}
                          onChange={(value) =>
                            selectAttendance(modal.data.employeeId, value)
                          }
                          required
                          disabled={saving}
                        />
                      </div>
                      <div className="mode-switch">
                        {[
                          ["time", "In / out time", Clock],
                          ["manual", "Direct status", CheckCircle2],
                        ].map(([v, l, I]) => (
                          <button
                            type="button"
                            key={v}
                            className={modal.data.mode === v ? "selected" : ""}
                            onClick={() =>
                              setModal({
                                ...modal,
                                data: {
                                  ...modal.data,
                                  mode: v,
                                  ...(v === "manual" &&
                                  !records.some(
                                    (row) =>
                                      row.employeeId ===
                                        Number(modal.data.employeeId) &&
                                      row.date === modal.data.date,
                                  ) &&
                                  !modal.timeTouched
                                    ? { inTime: "", outTime: "" }
                                    : {}),
                                },
                              })
                            }
                          >
                            <I size={16} />
                            {l}
                          </button>
                        ))}
                      </div>
                      {modal.data.mode === "time" ? (
                        <>
                          <div className="form-grid">
                            {[
                              ["inTime", "In time"],
                              ["outTime", "Out time"],
                            ].map(([k, l]) => (
                              <div className="time-field" key={k}>
                                <div className="time-field-heading">
                                  <label htmlFor={"attendance-" + k}>{l}</label>
                                  {k === "outTime" && <small>optional</small>}
                                  <button
                                    type="button"
                                    className="clear-time"
                                    aria-label={"Clear " + l.toLowerCase()}
                                    onClick={() =>
                                      setModal({
                                        ...modal,
                                        data:
                                          k === "inTime"
                                            ? {
                                                ...modal.data,
                                                inTime: "",
                                                outTime: "",
                                              }
                                            : { ...modal.data, [k]: "" },
                                        timeReset: {
                                          ...modal.timeReset,
                                          [k]: (modal.timeReset?.[k] || 0) + 1,
                                        },
                                      })
                                    }
                                  >
                                    Clear
                                  </button>
                                </div>
                                <TimeInput
                                  key={`${modal.data.employeeId}:${modal.data.date}:${modal.timeReset?.[k] || 0}`}
                                  id={"attendance-" + k}
                                  required={
                                    k === "inTime" &&
                                    Boolean(modal.data.outTime)
                                  }
                                  value={modal.data[k] ?? ""}
                                  onChange={(e) =>
                                    setModal({
                                      ...modal,
                                      timeTouched: true,
                                      data: {
                                        ...modal.data,
                                        [k]: e.target.value,
                                      },
                                    })
                                  }
                                />
                              </div>
                            ))}
                          </div>
                          <button
                            type="button"
                            className="button"
                            disabled={saving || !modal.data.employeeId}
                            onClick={async () => {
                              setSaving(true);
                              try {
                                await api(
                                  `/attendance/${modal.data.employeeId}/${modal.data.date}`,
                                  undefined,
                                  "DELETE",
                                );
                                await load();
                                setModal({
                                  ...modal,
                                  data: {
                                    ...modal.data,
                                    inTime: "",
                                    outTime: "",
                                  },
                                  timeReset: {},
                                });
                                setToast("Clock-in and clock-out cleared");
                              } catch (e) {
                                setToast(e.message);
                              } finally {
                                setSaving(false);
                              }
                            }}
                          >
                            Clear both times
                          </button>
                          <label className="checkbox">
                            <input
                              type="checkbox"
                              checked={modal.data.overnight}
                              onChange={(e) =>
                                setModal({
                                  ...modal,
                                  data: {
                                    ...modal.data,
                                    overnight: e.target.checked,
                                  },
                                })
                              }
                            />
                            Out time is the following day
                          </label>
                        </>
                      ) : (
                        <>
                          <div className="form-grid">
                            {[
                              ["inTime", "In time"],
                              ["outTime", "Out time"],
                            ].map(([key, label]) => (
                              <div key={key} className="time-field">
                                <label>
                                  {label}
                                  <TimeInput
                                    value={modal.data[key] || ""}
                                    onChange={(event) =>
                                      setModal({
                                        ...modal,
                                        timeTouched: true,
                                        data: {
                                          ...modal.data,
                                          [key]: event.target.value,
                                        },
                                      })
                                    }
                                  />
                                </label>
                                <button
                                  type="button"
                                  className="clear-time"
                                  aria-label={"Clear " + label.toLowerCase()}
                                  onClick={() =>
                                    setModal({
                                      ...modal,
                                      timeTouched: true,
                                      data: { ...modal.data, [key]: "" },
                                    })
                                  }
                                >
                                  Clear
                                </button>
                              </div>
                            ))}
                          </div>
                          <label>
                            Attendance status
                            <select
                              value={modal.data.status}
                              onChange={(e) =>
                                setModal({
                                  ...modal,
                                  data: {
                                    ...modal.data,
                                    status: e.target.value,
                                  },
                                })
                              }
                            >
                              <option>Present</option>
                              <option>Absent</option>
                              <option>Half day</option>
                              <option>Attended</option>
                            </select>
                          </label>
                        </>
                      )}
                      <label className="notes-label">
                        Notes <span>optional</span>
                        <textarea
                          maxLength={2000}
                          placeholder="Notes"
                          value={modal.data.notes}
                          onChange={(e) =>
                            setModal({
                              ...modal,
                              data: { ...modal.data, notes: e.target.value },
                            })
                          }
                        />
                      </label>
                    </>
                  )}
                </fieldset>
                <div className="form-footer">
                  <button
                    type="button"
                    className="button"
                    disabled={saving}
                    onClick={() => setModal(null)}
                  >
                    Cancel
                  </button>
                  <button
                    className="primary"
                    disabled={
                      saving || (modal.type === "attendance" && !active.length)
                    }
                  >
                    <Check size={16} />
                    {saving
                      ? "Saving…"
                      : modal.type === "employee"
                        ? "Save employee"
                        : "Save attendance"}
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}
      </div>
    </TimeFormatContext.Provider>
  );
}
