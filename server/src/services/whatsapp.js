import { createGroupMessages, saveGroupMessage } from "./group-messages.js";
import { collectLeaveRequest } from "./leave.js";
import { createHash } from "node:crypto";
import { withoutMentions } from "../../../shared/message-text.js";
import { z } from "zod";
import { calculate, resolveRules } from "./rules.js";
import {
  connectorRequest,
  ensureConnector,
} from "../integrations/connector.js";
import {
  dayBounds,
  isAttendanceCandidate,
  localMessageTime,
  parseAttendanceMessage,
  senderIdentity,
} from "../utils/whatsapp-parser.js";
const hash = (value) =>
  createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest("hex");
const parse = (value) =>
  typeof value === "string" ? JSON.parse(value) : value;
const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status });
const sourceKey = (cfg) => hash([cfg.sessionId, cfg.groupId]);
const earliest = (...values) => {
  const valid = values
    .map(Number)
    .filter((v) => Number.isSafeInteger(v) && v > 0);
  return valid.length ? Math.min(...valid) : 0;
};
// Keep each device/group's original import boundary. Cursors cannot be reused
// after switching because their queued pages belong to the previous source.
export async function rememberSource(c, old, target, now = Date.now()) {
  const groupHistory = { ...old.groupHistory };
  if (old.groupId) {
    const key = sourceKey(old);
    groupHistory[key] = {
      since: earliest(groupHistory[key]?.since, old.since),
    };
  }
  if (!target.groupId) return { groupHistory, since: 0 };
  const key = sourceKey(target);
  // Recover older installations whose group switch already moved the cutoff.
  // Existing message history is evidence of the earlier import boundary.
  const [history] = await c.execute(
    `SELECT MIN(timestamp) AS firstMessage FROM (
      SELECT timestamp FROM whatsapp_events WHERE sessionId=? AND groupId=?
      UNION ALL
      SELECT timestamp FROM leave_requests WHERE sessionId=? AND groupId=?
    ) AS messages`,
    [target.sessionId, target.groupId, target.sessionId, target.groupId],
  );
  const since =
    earliest(groupHistory[key]?.since, history[0].firstMessage) ||
    (target.enabled || target.leaveEnabled ? Math.floor(now / 1000) : 0);
  groupHistory[key] = { since };
  return { groupHistory, since };
}
export const configSchema = z
  .object({
    enabled: z.boolean(),
    leaveEnabled: z.boolean().default(false),
    sessionId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
    groupId: z.string().max(160),
    groupName: z.string().max(200).default(""),
    timeZone: z.string().max(100).default(""),
    attendanceWindowEnabled: z.boolean().default(true),
    attendanceWindowStart: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .default("09:00"),
    attendanceWindowEnd: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .default("20:00"),
    allowEditedMessages: z.boolean().default(false),
    autoApprove: z.boolean().default(false),
    autoOverwrite: z.boolean().default(false),
    messagesPerSync: z.number().int().min(1).max(2000).default(200),
    syncIntervalMinutes: z.number().int().min(1).max(1440).default(5),
  })
  .superRefine((c, ctx) => {
    if (c.attendanceWindowStart > c.attendanceWindowEnd)
      ctx.addIssue({
        code: "custom",
        message: "Earliest WhatsApp time must be at or before latest time.",
        path: ["attendanceWindowEnd"],
      });
    if (
      (c.enabled || c.leaveEnabled) &&
      (!c.groupId.endsWith("@g.us") || !c.timeZone)
    )
      ctx.addIssue({
        code: "custom",
        message: "Select a WhatsApp group and timezone before enabling.",
      });
    if (c.timeZone)
      try {
        new Intl.DateTimeFormat("en", { timeZone: c.timeZone });
      } catch {
        ctx.addIssue({ code: "custom", message: "Choose a valid timezone." });
      }
  });
export function createWhatsAppService({
  query,
  transaction,
  audit,
  request = connectorRequest,
  now = Date.now,
}) {
  let running = false;
  let resetGeneration = 0;
  let lastAttempt = null;
  let recovering = false;
  let lastRecoveryAttempt = 0;
  let lastRoutineRecoveryAttempt = 0;
  let lastTodayRecoveryAttempt = 0;
  const status = { lastSync: null, error: null, syncing: false, recovery: null };
  async function missingOutGaps(cfg) {
    if (!cfg.enabled || !cfg.groupId) return [];
    const today = localMessageTime(Math.floor(now() / 1000), cfg.timeZone).date;
    const date = new Date(today + "T12:00:00Z");
    date.setUTCDate(date.getUTCDate() - 7);
    return query(
      `SELECT e.date,COUNT(DISTINCT e.employeeId) AS missing,MIN(e.timestamp) AS earliest
       FROM whatsapp_events e
       WHERE e.sessionId=? AND e.groupId=? AND e.state='applied'
         AND e.reason='Clock-in recorded.' AND e.date>=? AND e.date<?
         AND e.employeeId IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM whatsapp_events o
           WHERE o.sessionId=e.sessionId AND o.groupId=e.groupId
             AND o.employeeId=e.employeeId AND o.date=e.date
             AND o.state='applied' AND o.reason='Clock-out recorded.'
         )
       GROUP BY e.date ORDER BY e.date`,
      [cfg.sessionId, cfg.groupId, date.toISOString().slice(0, 10), today],
    );
  }
  async function missingInGaps(cfg) {
    if (!cfg.enabled || !cfg.groupId) return [];
    const today = localMessageTime(Math.floor(now() / 1000), cfg.timeZone).date;
    const date = new Date(today + "T12:00:00Z");
    date.setUTCDate(date.getUTCDate() - 7);
    return query(
      `SELECT e.date,COUNT(DISTINCT e.employeeId) AS missing,MIN(e.timestamp) AS earliest
       FROM whatsapp_events e
       WHERE e.sessionId=? AND e.groupId=? AND e.date>=? AND e.date<?
         AND ((e.state='review' AND e.reason=?) OR
           (e.state='applied' AND e.reason='Clock-out recorded.' AND NOT EXISTS (
             SELECT 1 FROM whatsapp_events i WHERE i.sessionId=e.sessionId
               AND i.groupId=e.groupId AND i.employeeId=e.employeeId
               AND i.date=e.date AND i.state='applied'
               AND i.reason='Clock-in recorded.'
           )))
       GROUP BY e.date ORDER BY e.date`,
      [cfg.sessionId, cfg.groupId,
        date.toISOString().slice(0, 10), today,
        "Clock-out arrived without a clock-in. Import or enter clock-in first.",
      ],
    );
  }
  async function attendanceGaps(cfg) {
    return [
      ...(await missingOutGaps(cfg)).map((gap) => ({ ...gap, direction: "OUT" })),
      ...(await missingInGaps(cfg)).map((gap) => ({ ...gap, direction: "IN" })),
    ];
  }
  async function recoverMissingOut() {
    if (recovering || running || now() - lastRecoveryAttempt < 30 * 60000) return;
    recovering = true;
    lastRecoveryAttempt = now();
    try {
      const cfg = await config();
      if (!cfg.enabled || !cfg.groupId) {
        status.recovery = null;
        return;
      }
      const gaps = await attendanceGaps(cfg);
      const routineDue = now() - lastRoutineRecoveryAttempt >= 6 * 3600000;
      const todayDue = now() - lastTodayRecoveryAttempt >= 30 * 60000;
      if (gaps.length === 0 && !routineDue && !todayDue) {
        status.recovery = null;
        return;
      }
      if (cfg.syncProgress || cfg.resumeFromCache) {
        status.recovery = { gaps, state: "waiting for current scan" };
        return;
      }
      if (request === connectorRequest) await ensureConnector();
      let pending = false;
      const [lastGroupMessage] = await query(
        `SELECT MAX(timestamp) AS latest FROM whatsapp_group_messages
         WHERE sessionId=? AND groupId=?`,
        [cfg.sessionId, cfg.groupId],
      );
      const latestGroupTimestamp = Number(lastGroupMessage?.latest || cfg.since || 0);
      if (routineDue &&
          (Math.floor(now() / 1000) - latestGroupTimestamp >= 3 * 3600 ||
            gaps.length > 0)) {
        try {
          // Older-message pagination cannot repair a gap after the newest
          // saved message. Ask the linked phone for its newest conversations.
          await request(`/sessions/${encodeURIComponent(cfg.sessionId)}/recover-recent`, {
            conversationCount: 100,
            messagesPerConversation: 100,
          });
          pending = true;
        } catch (error) {
          // A remote connector may not support the newer request yet. Keep
          // the existing per-day recovery path available in that case.
          console.error("Recent WhatsApp recovery:", error.message);
        }
      }
      const today = localMessageTime(Math.floor(now() / 1000), cfg.timeZone).date;
      // Check completed days even when every message from a day is missing:
      // no attendance event then exists to identify a gap.
      const recentDates = [];
      for (let offset = 1; offset <= 3; offset++) {
        const date = new Date(today + "T12:00:00Z");
        date.setUTCDate(date.getUTCDate() - offset);
        recentDates.push(date.toISOString().slice(0, 10));
      }
      const dates = [...new Map([
        ...gaps.map((gap) => [String(gap.date).slice(0, 10), gap]),
        ...(todayDue ? [[today, { date: today }]] : []),
        ...(routineDue ? recentDates.map((date) => [date, { date }]) : []),
      ]).values()];
      for (const gap of dates) {
        const end = dayBounds(String(gap.date).slice(0, 10), cfg.timeZone)[1];
        const [savedAnchor] = await query(
          `SELECT JSON_UNQUOTE(JSON_EXTRACT(message,'$.id')) AS messageId
           FROM whatsapp_group_messages WHERE sessionId=? AND groupId=?
             AND timestamp>=? ORDER BY timestamp,id LIMIT 1`,
          [cfg.sessionId, cfg.groupId, end],
        );
        const [eventAnchor] = savedAnchor ? [] : await query(
          `SELECT messageId FROM whatsapp_events
           WHERE sessionId=? AND groupId=? AND timestamp>=?
           ORDER BY timestamp,messageId LIMIT 1`,
          [cfg.sessionId, cfg.groupId, end],
        );
        const data = await request("/chats/messages", {
          sessionId: cfg.sessionId,
          chatId: cfg.groupId,
          cursor: savedAnchor?.messageId || eventAnchor?.messageId || null,
          limit: 50,
          recoverHistory: true,
        });
        pending ||= Boolean(data.historyPending);
      }
      if (routineDue) lastRoutineRecoveryAttempt = now();
      if (todayDue) lastTodayRecoveryAttempt = now();
      status.recovery = {
        gaps,
        state: pending ? "waiting for phone history" : "checking recovered messages",
        checkedAt: new Date(now()).toISOString(),
      };
      // The normal poll still owns import, ordering, matching and approval.
      lastAttempt = null;
    } catch (error) {
      status.recovery = { state: "recovery error", error: error.message };
    } finally {
      recovering = false;
    }
  }
  async function config() {
    const [row] = await query("SELECT config FROM whatsapp_config WHERE id=1");
    let stored = parse(row.config);
    if (stored.groupHistoryVersion !== 1) {
      stored = await transaction(async (c) => {
        await c.execute("SELECT id FROM settings WHERE id=1 FOR UPDATE");
        const [rows] = await c.execute(
          "SELECT config FROM whatsapp_config WHERE id=1",
        );
        const current = parse(rows[0].config);
        if (current.groupHistoryVersion === 1) return current;
        const history = await rememberSource(c, current, current, now());
        const repaired =
          history.since > 0 && history.since < (current.since || 0);
        const next = { ...current, ...history, groupHistoryVersion: 1 };
        if (repaired) {
          next.syncProgress = null;
          next.lastHistoryScan = 0;
          next.checkedThrough = 0;
          next.revision = Math.max(now(), (current.revision || 0) + 1);
        }
        await c.execute("UPDATE whatsapp_config SET config=? WHERE id=1", [
          JSON.stringify(next),
        ]);
        return next;
      });
    }
    return { ...stored, ...configSchema.parse(stored) };
  }
  async function ingest(
    message,
    sessionId,
    retry = false,
    overwrite = false,
    expectedRevision = null,
    manualApproval = false,
    correction = null,
    reviewOnly = false,
  ) {
    if (
      !message ||
      !message.isGroup ||
      message.type !== "text" ||
      typeof message.content !== "string" ||
      !message.id ||
      message.content.length > 2000 ||
      !Number.isSafeInteger(Number(message.timestamp))
    )
      return;
    const id = hash([sessionId, message.chatId, message.id]);
    return transaction(async (c) => {
      await c.execute("SELECT id FROM settings WHERE id=1 FOR UPDATE");
      const [configs] = await c.execute(
        "SELECT config FROM whatsapp_config WHERE id=1",
      );
      const cfg = parse(configs[0].config);
      if (
        (expectedRevision !== null &&
          (cfg.revision || 0) !== expectedRevision) ||
        (!cfg.enabled && !reviewOnly) ||
        cfg.sessionId !== sessionId ||
        cfg.groupId !== message.chatId ||
        (!reviewOnly &&
          !manualApproval &&
          Number(message.timestamp) < cfg.since) ||
        Number(message.timestamp) > Date.now() / 1000 + 86400
      )
        return;
      const [events] = await c.execute(
        "SELECT * FROM whatsapp_events WHERE id=?",
        [id],
      );
      const previous = events[0];
      if (manualApproval && previous && previous.text !== message.content)
        throw fail("Message changed. Refresh and review again.", 409);
      if (correction && correction.expectedText !== message.content)
        throw fail("Message changed. Refresh and review again.", 409);
      const changed = Boolean(previous && previous.text !== message.content);
      const isEdited = Boolean(
        previous?.isEdited || message.isEdited || changed,
      );
      const parsed =
        correction ||
        parseAttendanceMessage(
          message.content,
          Number(previous?.timestamp || message.timestamp),
          cfg.timeZone,
          cfg,
        );
      if (
        !parsed &&
        !previous &&
        !isEdited &&
        !reviewOnly &&
        !isAttendanceCandidate(message.content)
      )
        return;
      if (changed) {
        await c.execute(
          "UPDATE whatsapp_events SET previousText=text,text=?,isEdited=1,correction=NULL,state='review',clearedAt=NULL WHERE id=?",
          [message.content, id],
        );
      }
      if (reviewOnly && previous) {
        await c.execute(
          "UPDATE whatsapp_events SET clearedAt=NULL,manualOnly=1 WHERE id=?",
          [id],
        );
        if (!changed) return { state: previous.state, reason: previous.reason };
      }
      const identity = senderIdentity(message) || "unresolved";
      const recoveringSender =
        events[0]?.senderId === "unresolved" && identity !== "unresolved";
      if (
        events.length &&
        !changed &&
        ((!retry && !recoveringSender) || events[0].state !== "review")
      )
        return;
      if (events.length && identity !== "unresolved")
        await c.execute(
          "UPDATE whatsapp_events SET senderId=?,senderName=? WHERE id=?",
          [
            identity,
            String(message.senderName || events[0].senderName || "").slice(
              0,
              200,
            ),
            id,
          ],
        );
      if (!events.length)
        await c.execute(
          "INSERT INTO whatsapp_events (id,sessionId,groupId,messageId,senderId,senderName,text,timestamp,state,reason) VALUES (?,?,?,?,?,?,?,?,?,?)",
          [
            id,
            sessionId,
            message.chatId,
            String(message.id).slice(0, 160),
            identity,
            String(message.senderName || "").slice(0, 200),
            message.content,
            Number(message.timestamp),
            "review",
            "Awaiting processing",
          ],
        );
      const finish = async (state, reason, employeeId = null, date = null) => {
        await c.execute(
          "UPDATE whatsapp_events SET state=?,reason=?,employeeId=?,date=? WHERE id=?",
          [state, reason, employeeId, date, id],
        );
        return { state, reason };
      };
      if (reviewOnly) {
        await c.execute(
          "UPDATE whatsapp_events SET manualOnly=1,isEdited=? WHERE id=?",
          [isEdited ? 1 : 0, id],
        );
        return finish(
          "review",
          "Selected for review.",
          previous?.employeeId || null,
          parsed?.date || null,
        );
      }
      if (previous?.manualOnly && !manualApproval)
        return finish(
          "review",
          "Manual approval required.",
          previous.employeeId,
          previous.date,
        );
      if (previous?.correction && !manualApproval && !changed)
        return finish(
          "review",
          "Corrected entry: approval required.",
          previous.employeeId,
          previous.date,
        );
      if (isEdited) {
        await c.execute("UPDATE whatsapp_events SET isEdited=1 WHERE id=?", [
          id,
        ]);
        if (!manualApproval || !cfg.allowEditedMessages)
          return finish(
            "review",
            cfg.allowEditedMessages
              ? "Edited message: approval required."
              : "Edited messages disabled.",
            previous?.employeeId || null,
            previous?.date || parsed?.date || null,
          );
      }
      if (!parsed) return finish("review", "Unrecognized attendance message.");
      if (identity === "unresolved" && !correction)
        return finish(
          "review",
          "WhatsApp did not provide the sender identity. Retry to fetch the sender again.",
        );
      if (parsed.reason) return finish("review", parsed.reason);
      const [linked] = correction
        ? await c.execute(
            "SELECT * FROM employees WHERE id=? AND status='Active'",
            [correction.employeeId],
          )
        : await c.execute(
            identity.startsWith("phone:")
              ? "SELECT DISTINCT e.* FROM employees e LEFT JOIN whatsapp_links l ON l.employeeId=e.id WHERE e.status='Active' AND (e.phone=? OR l.identity=?)"
              : "SELECT e.* FROM whatsapp_links l JOIN employees e ON e.id=l.employeeId WHERE l.identity=? AND e.status='Active'",
            identity.startsWith("phone:")
              ? ["+" + identity.slice(6), identity]
              : [identity],
          );
      if (!linked.length)
        return finish(
          "review",
          "Link this WhatsApp sender to an active employee.",
        );
      const employee = linked[0];
      if (cfg.autoApprove === false && !retry)
        return finish("review", "Awaiting approval.", employee.id, parsed.date);
      if (correction)
        await c.execute("UPDATE whatsapp_events SET correction=? WHERE id=?", [
          JSON.stringify(correction),
          id,
        ]);
      let date = parsed.date,
        overnight = false;
      let [rows] = await c.execute(
        "SELECT * FROM attendance WHERE employeeId=? AND date=? FOR UPDATE",
        [employee.id, date],
      );
      if (!correction && !rows.length && parsed.action === "out") {
        const previous = new Date(date + "T12:00:00Z");
        previous.setUTCDate(previous.getUTCDate() - 1);
        const prevDate = previous.toISOString().slice(0, 10);
        const [prior] = await c.execute(
          "SELECT * FROM attendance WHERE employeeId=? AND date=? AND mode='time' AND outTime IS NULL FOR UPDATE",
          [employee.id, prevDate],
        );
        if (prior.length) {
          rows = prior;
          date = prevDate;
          overnight = true;
        }
      }
      const today = localMessageTime(
        Math.floor(now() / 1000),
        cfg.timeZone,
      ).date;
      const yesterday = new Date(today + "T12:00:00Z");
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const recentAutoStart = new Date(today + "T12:00:00Z");
      recentAutoStart.setUTCDate(recentAutoStart.getUTCDate() - 3);
      const recoveryLimit = new Date(today + "T12:00:00Z");
      recoveryLimit.setUTCDate(recoveryLimit.getUTCDate() - 7);
      const [generatedRows] =
        parsed.action === "out" && rows.length && rows[0].outTime
          ? await c.execute(
              "SELECT employeeId FROM auto_clockouts WHERE employeeId=? AND date=?",
              [employee.id, date],
            )
          : [[]];
      const replacingGeneratedOut =
        parsed.action === "out" && generatedRows.length > 0;
      const missingInReason =
        "Clock-out arrived without a clock-in. Import or enter clock-in first.";
      const [waitingOut] =
        parsed.action === "in" && date >= recoveryLimit.toISOString().slice(0, 10)
          ? await c.execute(
              `SELECT id FROM whatsapp_events WHERE sessionId=? AND groupId=?
               AND employeeId=? AND date=? AND
               ((state='review' AND reason=?) OR
                (state='applied' AND reason='Clock-out recorded.')) LIMIT 1`,
              [sessionId, message.chatId, employee.id, date, missingInReason],
            )
          : [[]];
      const recoveringMissingIn = waitingOut.length > 0;
      const recoveringWaitingOut =
        parsed.action === "out" && previous?.reason === missingInReason &&
        date >= recoveryLimit.toISOString().slice(0, 10);
      // Late phone history can arrive several days after a disconnect.
      // Fill missing times within three days, but preserve manual entries
      // and never use automatic overwrite for older dates.
      if (
        !manualApproval &&
        (date > today ||
          (date < recentAutoStart.toISOString().slice(0, 10) &&
            !((replacingGeneratedOut || recoveringMissingIn || recoveringWaitingOut) &&
              date >= recoveryLimit.toISOString().slice(0, 10))))
      )
        return finish(
          "review",
          "Automatic approval applies to the last three days, or a recent verified recovery. Approve this date manually.",
          employee.id,
          date,
        );
      const old = rows[0];
      if (
        !manualApproval &&
        date < yesterday.toISOString().slice(0, 10) &&
        old &&
        ((parsed.action === "in" && old.inTime) ||
          (parsed.action === "out" && old.outTime && !replacingGeneratedOut))
      )
        return finish(
          "review",
          "A time is already recorded for this older date; review it before replacing.",
          employee.id,
          date,
        );
      let automaticAbsence = false;
      if (
        old?.mode === "manual" &&
        old.status === "Absent" &&
        !old.inTime &&
        !old.outTime &&
        parsed.action === "in"
      ) {
        const [generated] = await c.execute(
          "SELECT snapshotHash FROM auto_absences WHERE employeeId=? AND date=?",
          [employee.id, date],
        );
        automaticAbsence = generated[0]?.snapshotHash === hash(old);
      }
      if (old) {
        const [owned] = await c.execute(
          "SELECT snapshotHash FROM whatsapp_days WHERE employeeId=? AND date=?",
          [employee.id, date],
        );
        if (
          (!owned.length || owned[0].snapshotHash !== hash(old)) &&
          (!overwrite || (!manualApproval && date < yesterday.toISOString().slice(0, 10))) &&
          !automaticAbsence
        )
          return finish(
            "review",
            "Existing attendance was entered or changed manually; review it in Attendance.",
            employee.id,
            date,
          );
        const existing = parsed.action === "in" ? old.inTime : old.outTime;
        if (existing && !overwrite && !replacingGeneratedOut)
          return finish(
            existing === parsed.time ? "ignored" : "review",
            existing === parsed.time
              ? "This time is already recorded."
              : "A different time is already recorded; review it in Attendance.",
            employee.id,
            date,
          );
      }
      if (parsed.action === "out" && !old?.inTime)
        return finish(
          "review",
          "Clock-out arrived without a clock-in. Import or enter clock-in first.",
          employee.id,
          date,
        );
      const entry = {
        employeeId: employee.id,
        date,
        mode: "time",
        inTime: parsed.action === "in" ? parsed.time : old.inTime,
        outTime: parsed.action === "out" ? parsed.time : old?.outTime || null,
        overnight,
        notes: automaticAbsence
          ? "Auto from WA; absence replaced."
          : replacingGeneratedOut
            ? String(old.notes || "")
                .split("\n")
                .filter((line) => line !== "!! Auto Out time Added")
                .join("\n") || "Auto from WA"
            : old?.notes || "Auto from WA",
      };
      const [settings] = await c.execute(
        "SELECT rules FROM settings WHERE id=1",
      );
      const rules = resolveRules(parse(settings[0].rules), employee, date);
      let result;
      try {
        result = calculate(entry, rules);
      } catch (error) {
        return finish("review", error.message, employee.id, date);
      }
      await c.execute(
        `INSERT INTO attendance (employeeId,date,mode,inTime,outTime,overnight,status,workedMinutes,lateMinutes,earlyMinutes,overtimeMinutes,notes,rules) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE mode=VALUES(mode),inTime=VALUES(inTime),outTime=VALUES(outTime),overnight=VALUES(overnight),status=VALUES(status),workedMinutes=VALUES(workedMinutes),lateMinutes=VALUES(lateMinutes),earlyMinutes=VALUES(earlyMinutes),overtimeMinutes=VALUES(overtimeMinutes),notes=VALUES(notes),rules=VALUES(rules)`,
        [
          employee.id,
          date,
          "time",
          entry.inTime,
          entry.outTime,
          entry.overnight,
          result.status,
          result.workedMinutes,
          result.lateMinutes,
          result.earlyMinutes,
          result.overtimeMinutes,
          entry.notes,
          JSON.stringify(rules),
        ],
      );
      if (replacingGeneratedOut)
        await c.execute(
          "DELETE FROM auto_clockouts WHERE employeeId=? AND date=?",
          [employee.id, date],
        );
      const [after] = await c.execute(
        "SELECT * FROM attendance WHERE employeeId=? AND date=?",
        [employee.id, date],
      );
      await c.execute(
        "INSERT INTO whatsapp_days (employeeId,date,snapshotHash) VALUES (?,?,?) ON DUPLICATE KEY UPDATE snapshotHash=VALUES(snapshotHash)",
        [employee.id, date, hash(after[0])],
      );
      await audit(
        c,
        "WhatsApp attendance recorded",
        "attendance",
        employee.id,
        {
          messageId: message.id,
          groupId: message.chatId,
          before: old || null,
          after: entry,
        },
      );
      return finish(
        "applied",
        `Clock-${parsed.action} recorded.`,
        employee.id,
        date,
      );
    });
  }
  async function retryEvent(
    id,
    overwrite = false,
    correction = null,
    expectedText = null,
  ) {
    const [row] = await query("SELECT * FROM whatsapp_events WHERE id=?", [id]);
    if (!row) throw fail("Message not found.", 404);
    if (expectedText !== null && row.text !== expectedText)
      throw fail("Message changed. Refresh and review again.", 409);
    const cfg = await config();
    if (
      !cfg.enabled ||
      cfg.sessionId !== row.sessionId ||
      cfg.groupId !== row.groupId
    )
      return {
        state: row.state,
        reason: "Enable this group to retry its messages.",
      };
    if (row.state !== "review") return { state: row.state, reason: row.reason };
    let message;
    if (row.senderId === "unresolved" && !correction) {
      // Retry must refresh the original message, not manufacture a LID from
      // the literal string 'unresolved'. Bound network work and detect loops.
      if (request === connectorRequest) await ensureConnector();
      let cursor = null;
      const cursors = new Set();
      for (let page = 0; page < 20; page++) {
        const data = await request("/chats/messages", {
          sessionId: row.sessionId,
          chatId: row.groupId,
          limit: 100,
          cursor,
        });
        if (!Array.isArray(data.messages))
          throw fail(
            "WhatsApp connector returned an invalid message list.",
            502,
          );
        message = data.messages.find(
          (m) => m.id === row.messageId && m.chatId === row.groupId,
        );
        if (message || !data.hasMore) break;
        if (!data.cursor || cursors.has(data.cursor))
          throw fail(
            "WhatsApp message pagination stalled. Try syncing again.",
            502,
          );
        cursor = data.cursor;
        cursors.add(cursor);
      }
      if (!message || !senderIdentity(message))
        return {
          state: "review",
          reason:
            "The sender is still unavailable from WhatsApp. Sync history and retry; no employee has been assigned.",
        };
    } else {
      const [kind, identity] = row.senderId.split(":");
      message = {
        id: row.messageId,
        chatId: row.groupId,
        isGroup: true,
        type: "text",
        content: row.text,
        timestamp: Number(row.timestamp),
        sender: identity + (kind === "phone" ? "@s.whatsapp.net" : "@lid"),
        senderName: row.senderName,
      };
    }
    return (
      (await ingest(
        message,
        row.sessionId,
        true,
        overwrite,
        cfg.revision || 0,
        true,
        correction,
      )) || {
        state: row.state,
        reason: "Message is not ready to approve. Refresh and retry.",
      }
    );
  }
  async function retryDay(date, action) {
    const cfg = await config();
    if (!cfg.enabled || !cfg.groupId)
      throw fail("Enable the WhatsApp attendance group before retrying.", 409);
    const [start, end] = dayBounds(date, cfg.timeZone || "UTC");
    const rows = await query(
      `SELECT id,text,isEdited,correction FROM whatsapp_events
       WHERE sessionId=? AND groupId=? AND clearedAt IS NULL AND state='review'
       AND timestamp>=? AND timestamp<? ORDER BY timestamp ASC,id ASC`,
      [cfg.sessionId, cfg.groupId, start, end],
    );
    const result = { matched: 0, applied: 0, review: 0, skipped: 0, errors: 0 };
    for (const row of rows) {
      const prefix = withoutMentions(String(row.text || ""))
        .trim()
        .match(/^(?:(?:clock|check)[ -]?)?(in|out)(?:\s*time)?\b/i);
      if (prefix?.[1]?.toLowerCase() !== action) continue;
      result.matched++;
      // Edited and manually corrected messages require individual review.
      if (row.isEdited || row.correction) {
        result.skipped++;
        continue;
      }
      try {
        const outcome = await retryEvent(row.id, false, null, row.text);
        if (outcome.state === "applied") result.applied++;
        else result.review++;
      } catch {
        // One unavailable sender or stale message must not block the day.
        result.errors++;
      }
    }
    return result;
  }
  async function clearStuckSync() {
    await transaction(async (c) => {
      await c.execute("SELECT id FROM settings WHERE id=1 FOR UPDATE");
      const [rows] = await c.execute(
        "SELECT config FROM whatsapp_config WHERE id=1",
      );
      const cfg = parse(rows[0].config);
      cfg.revision = Math.max(now(), (cfg.revision || 0) + 1);
      cfg.syncProgress = null;
      // Keep queued messages and checkpoints. The next automatic scan resumes
      // from cache without requesting phone history first.
      cfg.resumeFromCache = true;
      await c.execute("UPDATE whatsapp_config SET config=? WHERE id=1", [
        JSON.stringify(cfg),
      ]);
    });
    resetGeneration += 1;
    status.error = null;
    lastAttempt = null;
  }
  async function poll({ automatic = false } = {}) {
    if (running) return;
    running = true;
    const generation = resetGeneration;
    let fetchCursor = null;
    let fetchSource = null;
    status.syncing = true;
    try {
      const cfg = await config();
      if (!cfg.enabled && !cfg.leaveEnabled) return;
      if (
        automatic &&
        lastAttempt !== null &&
        now() - lastAttempt <
          (cfg.syncProgress?.waitingForHistory
            ? 15000
            : status.error
              ? 60000
              : cfg.syncProgress
                ? 15000
                : cfg.syncIntervalMinutes * 60000)
      )
        return;
      lastAttempt = now();
      if (request === connectorRequest) await ensureConnector();
      const revision = cfg.revision || 0;
      // Queue pages durably before applying them oldest-first. Connector pages
      // newest-first, so applying a page immediately could import OUT before IN.
      const fullScan =
        !cfg.lastHistoryScan || now() / 1000 - cfg.lastHistoryScan >= 86400;
      const progress = cfg.syncProgress || {
        phase: "fetch",
        cursor: null,
        scanned: 0,
        startedAt: Math.floor(now() / 1000),
        fullScan,
        recoverHistory: cfg.resumeFromCache ? false : !automatic,
        cutoff: fullScan
          ? cfg.since || 0
          : Math.max(cfg.since || 0, (cfg.checkedThrough || 0) - 86400),
      };
      const today = localMessageTime(
        Math.floor(now() / 1000),
        cfg.timeZone,
      ).date;
      const recentStart = new Date(today + "T12:00:00Z");
      recentStart.setUTCDate(recentStart.getUTCDate() - 3);
      const oldestAutomaticDate = recentStart.toISOString().slice(0, 10);
      const recoveryStart = new Date(today + "T12:00:00Z");
      recoveryStart.setUTCDate(recoveryStart.getUTCDate() - 7);
      // Reconnection can deliver older messages after today's checkpoint
      // advances. Always rescan the last three complete local days.
      // Also widen saved fetch progress from older versions; keep date selections
      // and the group's original import boundary intact.
      if (!progress.dates && progress.phase === "fetch") {
        progress.cutoff = Math.max(
          cfg.since || 0,
          Math.min(
            progress.cutoff,
            dayBounds(oldestAutomaticDate, cfg.timeZone)[0],
          ),
        );
      }
      // Revisit the earlier IN even when the OUT was imported on a previous
      // scan. Keep the wider cutoff in persisted progress across page limits.
      if (cfg.enabled && !progress.dates && progress.phase === "fetch") {
        const gaps = await missingOutGaps(cfg);
        if (gaps.length)
          progress.cutoff = Math.max(
            cfg.since || 0,
            Math.min(progress.cutoff, Number(gaps[0].earliest) - 86400),
          );
        const missingIn = await missingInGaps(cfg);
        if (missingIn.length)
          progress.cutoff = Math.max(
            cfg.since || 0,
            Math.min(
              progress.cutoff,
              dayBounds(String(missingIn[0].date).slice(0, 10), cfg.timeZone)[0] - 86400,
            ),
          );
        const waiting = await query(
          `SELECT MIN(timestamp) AS earliest FROM whatsapp_events
           WHERE sessionId=? AND groupId=? AND state='review' AND reason=?
             AND date>=? AND date<=?`,
          [
            cfg.sessionId,
            cfg.groupId,
            "Clock-out arrived without a clock-in. Import or enter clock-in first.",
            recoveryStart.toISOString().slice(0, 10),
            today,
          ],
        );
        if (waiting[0]?.earliest)
          progress.cutoff = Math.max(
            cfg.since || 0,
            Math.min(progress.cutoff, Number(waiting[0].earliest) - 2 * 86400),
          );
      }
      // Settings updates use the same lock: stale requests cannot advance or
      // discard the new source's queue. Page + cursor are committed together.
      async function update(fn) {
        return transaction(async (c) => {
          await c.execute("SELECT id FROM settings WHERE id=1 FOR UPDATE");
          const [rows] = await c.execute(
            "SELECT config FROM whatsapp_config WHERE id=1",
          );
          const latest = parse(rows[0].config);
          if (
            (!latest.enabled && !latest.leaveEnabled) ||
            latest.sessionId !== cfg.sessionId ||
            latest.groupId !== cfg.groupId ||
            (latest.revision || 0) !== revision
          )
            return false;
          await fn(c, latest);
          await c.execute("UPDATE whatsapp_config SET config=? WHERE id=1", [
            JSON.stringify(latest),
          ]);
          return true;
        });
      }
      if (cfg.resumeFromCache) {
        progress.recoverHistory = false;
        if (
          !(await update(async (_c, latest) => {
            latest.resumeFromCache = false;
            latest.syncProgress = progress;
          }))
        )
          return;
      }
      // A widened recovery scan may take many polls to reach its old cutoff.
      // Import the newest cached messages first so recent attendance
      // does not wait behind that scan. The normal scan still catches older
      // messages and retries OUT entries whose IN arrived later.
      if (cfg.enabled && !progress.dates) {
        const dayStart = dayBounds(oldestAutomaticDate, cfg.timeZone)[0];
        const cutoff = Math.max(cfg.since || 0, dayStart);
        const recentMessages = [];
        let recentCursor = null;
        const seenCursors = new Set();
        // The configured batch size limits durable history work, not how far
        // ordinary chat can push an attendance message down the recent cache.
        const recentPageLimit = 20;
        for (let page = 0; page < recentPageLimit; page++) {
          const recent = await request("/chats/messages", {
            sessionId: cfg.sessionId,
            chatId: cfg.groupId,
            limit: 50,
            cursor: recentCursor,
            recoverHistory: false,
          });
          if (!Array.isArray(recent.messages) || recent.messages.length > 50)
            throw new Error("WhatsApp connector returned an invalid message list.");
          recentMessages.push(...recent.messages);
          if (
            !recent.hasMore ||
            recent.messages.some((m) => Number(m.timestamp) < cutoff)
          )
            break;
          if (!recent.cursor || seenCursors.has(recent.cursor))
            throw new Error("Recent WhatsApp message pagination stalled.");
          // The durable history scan below continues past this quick pass.
          if (page === recentPageLimit - 1) break;
          seenCursors.add(recent.cursor);
          recentCursor = recent.cursor;
        }
        const fresh = recentMessages
          .filter(
            (m) =>
              m.id &&
              m.chatId === cfg.groupId &&
              m.isGroup &&
              Number.isSafeInteger(Number(m.timestamp)) &&
              Number(m.timestamp) >= cutoff &&
              Number(m.timestamp) <= now() / 1000 + 300,
          )
          .sort((a, b) => Number(a.timestamp) - Number(b.timestamp));
        if (fresh.length) {
          if (
            !(await update(async (c) => {
              for (const m of fresh) {
                await saveGroupMessage(c, cfg, m);
                if (
                  m.type === "text" &&
                  typeof m.content === "string" &&
                  m.content.length <= 2000
                )
                  await collectLeaveRequest(c, m, cfg);
              }
            }))
          )
            return;
          for (const m of fresh)
            if (
              m.type === "text" &&
              typeof m.content === "string" &&
              (m.isEdited || isAttendanceCandidate(m.content))
            )
              await ingest(
                m,
                cfg.sessionId,
                cfg.autoApprove,
                cfg.autoOverwrite,
                revision,
              );
        }
      }
      let fetched = 0;
      const cursors = new Set([progress.cursor]);
      while (progress.phase === "fetch" && fetched < cfg.messagesPerSync) {
        const limit = Math.min(100, cfg.messagesPerSync - fetched);
        fetchCursor = progress.cursor;
        fetchSource = { sessionId: cfg.sessionId, groupId: cfg.groupId };
        const data = await request("/chats/messages", {
          sessionId: cfg.sessionId,
          chatId: cfg.groupId,
          limit,
          cursor: progress.cursor,
          recoverHistory: progress.recoverHistory ?? !automatic,
        });
        if (!Array.isArray(data.messages) || data.messages.length > limit)
          throw new Error(
            "WhatsApp connector returned an invalid message list.",
          );
        if (data.historyPending) {
          // The phone may answer later. Its response enters the connector's
          // cache and a later poll will import it. Do not let that request
          // block messages already available in this cached page.
          progress.recoverHistory = false;
          status.recovery = {
            state: "waiting for phone history",
            checkedAt: new Date(now()).toISOString(),
          };
        }
        progress.waitingForHistory = false;
        const scannedCount = data.scannedCount ?? data.messages.length;
        if (
          !Number.isSafeInteger(scannedCount) ||
          scannedCount < data.messages.length ||
          scannedCount > limit
        )
          throw new Error(
            "WhatsApp connector returned an invalid message count.",
          );
        // Decide the boundary before discarding older messages on this page.
        // Looking behind recent OUTs also covers an overnight IN; normal
        // employee matching, deduplication and approval still happen in ingest.
        if (cfg.enabled && !progress.dates) {
          for (const message of data.messages) {
            if (
              message.chatId !== cfg.groupId ||
              !message.isGroup ||
              message.type !== "text" ||
              typeof message.content !== "string" ||
              message.content.length > 2000 ||
              !Number.isSafeInteger(Number(message.timestamp)) ||
              Number(message.timestamp) > now() / 1000 + 300
            )
              continue;
            const parsed = parseAttendanceMessage(
              message.content,
              Number(message.timestamp),
              cfg.timeZone,
              cfg,
            );
            if (
              parsed?.action === "out" &&
              !parsed.reason &&
              parsed.date >= oldestAutomaticDate &&
              parsed.date <= today
            )
              progress.cutoff = Math.max(
                cfg.since || 0,
                Math.min(
                  progress.cutoff,
                  Number(message.timestamp) - 2 * 86400,
                ),
              );
          }
        }
        const complete =
          !data.hasMore ||
          data.messages.some((m) => Number(m.timestamp) < progress.cutoff);
        if (
          !complete &&
          (!scannedCount || !data.cursor || cursors.has(data.cursor))
        )
          throw new Error(
            "WhatsApp message pagination stalled. Saved sync progress is preserved; try syncing again.",
          );
        const next = {
          ...progress,
          scanned: progress.scanned + scannedCount,
          cursor: complete ? null : data.cursor,
          phase: complete ? "apply" : "fetch",
        };
        const saved = await update(async (c, latest) => {
          for (const m of data.messages) {
            if (
              !m.id ||
              m.chatId !== cfg.groupId ||
              !m.isGroup ||
              !Number.isSafeInteger(Number(m.timestamp)) ||
              Number(m.timestamp) < progress.cutoff ||
              Number(m.timestamp) > now() / 1000 + 300
            )
              continue;
            if (
              progress.dates &&
              !progress.dates.includes(
                localMessageTime(Number(m.timestamp), cfg.timeZone).date,
              )
            )
              continue;
            await saveGroupMessage(c, cfg, m);
            if (
              m.type !== "text" ||
              typeof m.content !== "string" ||
              m.content.length > 2000
            )
              continue;
            await collectLeaveRequest(c, m, cfg);
            const id = hash([cfg.sessionId, m.chatId, m.id]);
            const [known] = await c.execute(
              "SELECT text FROM whatsapp_events WHERE id=?",
              [id],
            );
            if (
              !known.length &&
              !m.isEdited &&
              !isAttendanceCandidate(m.content) &&
              !parseAttendanceMessage(
                m.content,
                Number(m.timestamp),
                cfg.timeZone,
                cfg,
              )
            )
              continue;
            await c.execute(
              "INSERT IGNORE INTO whatsapp_sync_queue (id,timestamp,message) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM whatsapp_events WHERE id=? AND BINARY text=BINARY ? AND (state<>'review' OR (?=0 AND senderId<>'unresolved')))",
              [
                id,
                Number(m.timestamp),
                JSON.stringify(m),
                id,
                m.content,
                cfg.autoApprove ? 1 : 0,
              ],
            );
          }
          latest.syncProgress = next;
        });
        if (!saved) return;
        Object.assign(progress, next);
        fetched += scannedCount;
        cursors.add(data.cursor);
      }
      if (progress.phase === "apply") {
        const pending = await query(
          "SELECT * FROM whatsapp_sync_queue ORDER BY timestamp,id LIMIT ?",
          [cfg.messagesPerSync],
        );
        for (const row of pending) {
          await ingest(
            parse(row.message),
            cfg.sessionId,
            cfg.autoApprove,
            cfg.autoOverwrite,
            revision,
          );
          if (
            !(await update(async (c) => {
              await c.execute("DELETE FROM whatsapp_sync_queue WHERE id=?", [
                row.id,
              ]);
            }))
          )
            return;
        }
        // A delayed IN can arrive in a later scan than its OUT. Retry only
        // missing-IN reviews once a clock-in exists, even if the provider no
        // longer returns the OUT in the overlapping history window.
        if (cfg.enabled && cfg.autoApprove) {
          const waiting = await query(
            `SELECT e.* FROM whatsapp_events e
             WHERE e.sessionId=? AND e.groupId=? AND e.state='review'
               AND e.reason=? AND EXISTS (
                 SELECT 1 FROM attendance a WHERE a.employeeId=e.employeeId
                   AND a.inTime IS NOT NULL AND (a.date=e.date OR
                     (a.date=DATE_SUB(e.date, INTERVAL 1 DAY) AND a.outTime IS NULL))
               ) ORDER BY e.timestamp,e.id LIMIT ?`,
            [
              cfg.sessionId,
              cfg.groupId,
              "Clock-out arrived without a clock-in. Import or enter clock-in first.",
              cfg.messagesPerSync,
            ],
          );
          for (const event of waiting) {
            if (
              progress.dates &&
              !progress.dates.includes(
                localMessageTime(Number(event.timestamp), cfg.timeZone).date,
              )
            )
              continue;
            const [kind, identity] = event.senderId.split(":");
            await ingest(
              {
                id: event.messageId,
                chatId: event.groupId,
                isGroup: true,
                type: "text",
                content: event.text,
                timestamp: Number(event.timestamp),
                sender:
                  identity + (kind === "phone" ? "@s.whatsapp.net" : "@lid"),
                senderName: event.senderName,
              },
              cfg.sessionId,
              true,
              cfg.autoOverwrite,
              revision,
            );
          }
        }
        if (
          !(await update(async (c, latest) => {
            const [remaining] = await c.execute(
              "SELECT COUNT(*) AS total FROM whatsapp_sync_queue",
            );
            if (Number(remaining[0].total) === 0) {
              latest.syncProgress = null;
              if (!progress.dates) latest.checkedThrough = progress.startedAt;
              if (progress.fullScan)
                latest.lastHistoryScan = progress.startedAt;
            }
          }))
        )
          return;
      }
      status.lastSync = new Date(now()).toISOString();
      status.error = null;
    } catch (error) {
      if (
        generation === resetGeneration &&
        fetchCursor &&
        /history cursor is unavailable/i.test(error.message)
      ) {
        await transaction(async (c) => {
          await c.execute("SELECT id FROM settings WHERE id=1 FOR UPDATE");
          const [rows] = await c.execute(
            "SELECT config FROM whatsapp_config WHERE id=1",
          );
          const latest = parse(rows[0].config);
          if (
            latest.sessionId !== fetchSource.sessionId ||
            latest.groupId !== fetchSource.groupId ||
            latest.syncProgress?.cursor !== fetchCursor
          )
            return;
          latest.syncProgress.cursor = null;
          latest.syncProgress.scanned = 0;
          latest.syncProgress.recoverHistory = false;
          await c.execute("UPDATE whatsapp_config SET config=? WHERE id=1", [
            JSON.stringify(latest),
          ]);
        });
        lastAttempt = null;
        status.error = "WhatsApp cache changed during reconnection. Restarting the saved scan from the newest page.";
      } else if (generation === resetGeneration) status.error = error.message;
    } finally {
      running = false;
      status.syncing = false;
    }
  }
  const groupInbox = createGroupMessages({
    config,
    query,
    transaction,
    request,
    ensure: async () => {
      if (request === connectorRequest) await ensureConnector();
    },
  });
  async function groupMessages(input = {}) {
    return groupInbox.list(input);
  }
  async function scanGroupMessages(input = {}) {
    await groupInbox.scan(input);
    return groupInbox.list(input);
  }
  async function clearGroupMessages(input) {
    return groupInbox.clear(input);
  }
  async function selectGroupMessage({ messageId, sessionId, groupId }) {
    const cfg = await config();
    if (cfg.sessionId !== sessionId || cfg.groupId !== groupId)
      throw fail("Group changed. Refresh and try again.", 409);
    // Prefer the current connector message; retained scan history supports review
    // when the connector has since evicted the message.
    let message = await groupInbox.saved(messageId, cfg);
    if (request === connectorRequest) await ensureConnector();
    try {
      const latest = await request("/chats/group-messages", {
        sessionId,
        chatId: groupId,
        messageId,
      });
      message = latest.message || message;
    } catch (error) {
      if (!message) throw error;
    }
    if (
      !message ||
      message.id !== messageId ||
      message.chatId !== groupId ||
      !message.isGroup
    )
      throw fail("Message unavailable. Refresh the group messages.", 404);
    const result = await ingest(
      {
        ...message,
        type: "text",
        content:
          typeof message.content === "string"
            ? message.content
            : message.caption || "[" + message.type + "]",
      },
      sessionId,
      true,
      false,
      cfg.revision || 0,
      false,
      null,
      true,
    );
    if (!result)
      throw fail("Message could not be selected. Refresh and try again.", 409);
    const [event] = await query("SELECT * FROM whatsapp_events WHERE id=?", [
      hash([sessionId, groupId, messageId]),
    ]);
    return event;
  }
  return {
    config,
    ingest,
    poll,
    recoverMissingOut,
    attendanceGaps,
    retryEvent,
    retryDay,
    clearStuckSync,
    groupMessages,
    scanGroupMessages,
    clearGroupMessages,
    selectGroupMessage,
    status,
  };
}
