import { matchedEmployee, reviewSuggestion } from "./review-suggestion.js";
import { withoutMentions } from "../../../../shared/message-text.js";
import GroupMessages from "./GroupMessages.jsx";
import React, { useEffect, useRef, useState } from "react";
import { TimeInput } from "../../components/common/TimeDisplay.jsx";
export default function WhatsAppSettings({ api, employees, onReload }) {
  const [state, setState] = useState(null),
    [draft, setDraft] = useState(null),
    [groups, setGroups] = useState([]),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [history, setHistory] = useState(false),
    [messageView, setMessageView] = useState("attendance"),
    [selectedDays, setSelectedDays] = useState([]),
    [syncDate, setSyncDate] = useState(""),
    [editing, setEditing] = useState(null);
  const messagePath = history ? "/whatsapp?history=archived" : "/whatsapp";
  async function load(forceDraft = false) {
    const data = await api(messagePath);
    setState(data);
    const suggestedTimeZone =
      !data.config.timeZone &&
      data.links?.some((link) => link.identity.startsWith("phone:91"))
        ? "Asia/Kolkata"
        : data.config.timeZone;
    setDraft((old) =>
      forceDraft
        ? { ...data.config, timeZone: suggestedTimeZone }
        : old || { ...data.config, timeZone: suggestedTimeZone },
    );
  }
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      api(messagePath)
        .then((data) => {
          if (alive) {
            setState(data);
            const suggestedTimeZone =
              !data.config.timeZone &&
              data.links?.some((link) => link.identity.startsWith("phone:91"))
                ? "Asia/Kolkata"
                : data.config.timeZone;
            setDraft(
              (old) => old || { ...data.config, timeZone: suggestedTimeZone },
            );
          }
        })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [messagePath]);
  useEffect(() => {
    setSelectedDays([]);
  }, [state?.config?.groupId, state?.config?.sessionId, history]);
  async function action(fn, forceDraft = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await load(forceDraft);
      if (onReload) await onReload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (!state || !draft)
    return (
      <section className="card whatsapp-settings">
        <h2>WhatsApp attendance</h2>
        <p>{error || "Loading WhatsApp settings…"}</p>
      </section>
    );
  async function loadGroups() {
    const list = await api("/whatsapp/groups");
    setGroups(list);
    const match = list.filter(
      (g) => g.subject.trim().toLowerCase() === "insight - attendance",
    );
    if (match.length === 1 && !draft.groupId)
      setDraft({ ...draft, groupId: match[0].id, groupName: match[0].subject });
  }
  async function save(event) {
    event.preventDefault();
    await action(async () => {
      const result = await api("/whatsapp/config", draft, "PUT");
      if (result.config) setDraft(result.config);
      setNotice(
        draft.enabled
          ? `Automatic attendance is enabled. Messages will be checked every ${draft.syncIntervalMinutes ?? 5} minute(s).`
          : "WhatsApp settings saved. Importing is paused.",
      );
    }, true);
  }
  const zone = state.config.timeZone || "UTC";
  const dateKey = (timestamp) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(timestamp));
  const today = dateKey(Date.now());
  const fallbackDays = new Map();
  for (const event of state.events) {
    const date = dateKey(Number(event.timestamp) * 1000);
    fallbackDays.set(date, (fallbackDays.get(date) || 0) + 1);
  }
  const days =
    state.days ||
    [...fallbackDays]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, count]) => ({ date, count }));
  async function syncMessages(selection = {}) {
    await action(async () => {
      const result = await api("/whatsapp/sync", selection);
      if (result.error) throw new Error(result.error);
      setNotice(
        result.progress ? "Sync in progress." : "Message sync completed.",
      );
    });
  }
  async function clearDays(dates) {
    if (
      window.confirm(
        "Move messages for the selected days to cleared history? Attendance stays unchanged.",
      )
    )
      await action(async () => {
        await api("/whatsapp/events", { dates }, "DELETE");
        setSelectedDays([]);
      });
  }
  async function retryDay(date, direction) {
    await action(async () => {
      const result = await api("/whatsapp/retry-day", {
        date,
        action: direction,
      });
      setNotice(
        `${date} ${direction.toUpperCase()}: ${result.applied} applied, ${result.review} still need review, ${result.skipped} skipped (edited or corrected), ${result.errors} errors. ${result.matched} matched.`,
      );
    });
  }
  function editEvent(event) {
    const saved =
      typeof event.correction === "string"
        ? JSON.parse(event.correction)
        : event.correction;
    setEditing({
      id: event.id,
      ...reviewSuggestion(event, employees, state.links, zone, state.config),
      ...saved,
      expectedText: event.text,
      overwrite: false,
    });
  }
  const renderEvent = (event) => (
    <tr key={event.id}>
      <td>
        {matchedEmployee(event, employees, state.links)?.name ||
          event.senderName ||
          "Unknown sender"}
        <br />
        <small>{event.senderId}</small>
      </td>
      <td>
        {withoutMentions(event.text) || "—"}
        {!!event.isEdited && <span className="badge">Edited</span>}
        {event.correction && <span className="badge">Corrected</span>}
        <br />
        <small>
          {new Date(Number(event.timestamp) * 1000).toLocaleString("en-GB", {
            timeZone: zone,
          })}
        </small>
      </td>
      <td>
        {event.state}
        <br />
        <small>
          {event.senderId === "unresolved"
            ? "Sender unavailable."
            : event.reason}
        </small>
      </td>
      <td>
        {event.state === "review" && (
          <>
            <button
              className="button"
              disabled={
                busy || (!!event.isEdited && !state.config.allowEditedMessages)
              }
              onClick={() => {
                editEvent(event);
              }}
            >
              Edit entry
            </button>
            {event.senderId !== "unresolved" && (
              <select
                aria-label={`Link sender ${event.senderName || event.senderId}`}
                defaultValue=""
                disabled={busy}
                onChange={(e) => {
                  const employeeId = Number(e.target.value);
                  if (employeeId)
                    action(() =>
                      api("/whatsapp/links", {
                        identity: event.senderId,
                        employeeId,
                      }),
                    );
                }}
              >
                <option value="">Link to employee…</option>
                {employees
                  .filter((e) => e.status === "Active")
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
              </select>
            )}
            {!event.isEdited && (
              <button
                className="button"
                disabled={busy}
                onClick={() =>
                  action(async () => {
                    const result = await api("/whatsapp/retry", {
                      id: event.id,
                    });
                    setNotice(result.reason);
                  })
                }
              >
                {event.senderId === "unresolved" ? "Fetch sender" : "Retry"}
              </button>
            )}
            {(event.employeeId || event.isEdited) && (
              <>
                <button
                  className="button"
                  disabled={
                    busy ||
                    (!!event.isEdited && !state.config.allowEditedMessages)
                  }
                  onClick={() =>
                    action(async () => {
                      if (event.isEdited && !state.config.allowEditedMessages)
                        return;
                      const result = await api("/whatsapp/approve", {
                        id: event.id,
                        expectedText: event.text,
                      });
                      setNotice(result.reason);
                    })
                  }
                >
                  Approve / overwrite
                </button>
              </>
            )}
          </>
        )}
      </td>
    </tr>
  );
  return (
    <section className="card whatsapp-settings">
      {editing && (
        <div className="modal-backdrop">
          <form
            className="modal whatsapp-entry-editor"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-wa-title"
            onSubmit={(e) => {
              e.preventDefault();
              action(async () => {
                const { id, overwrite, ...correction } = editing;
                const result = await api("/whatsapp/approve", {
                  id,
                  overwrite,
                  correction: {
                    ...correction,
                    employeeId: Number(correction.employeeId),
                  },
                });
                setNotice(result.reason);
                if (result.state === "applied") setEditing(null);
              });
            }}
          >
            <div className="modal-header">
              <h2 id="edit-wa-title">Edit attendance entry</h2>
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => setEditing(null)}
              >
                Close
              </button>
            </div>
            <div className="form-grid">
              <label>
                Employee
                <select
                  required
                  value={editing.employeeId}
                  onChange={(e) =>
                    setEditing({ ...editing, employeeId: e.target.value })
                  }
                >
                  <option value="">Select employee</option>
                  {employees
                    .filter((e) => e.status === "Active")
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Date
                <input
                  required
                  type="date"
                  value={editing.date}
                  onChange={(e) =>
                    setEditing({ ...editing, date: e.target.value })
                  }
                />
              </label>
              <label>
                Type
                <select
                  value={editing.action}
                  onChange={(e) =>
                    setEditing({ ...editing, action: e.target.value })
                  }
                >
                  <option value="in">In time</option>
                  <option value="out">Out time</option>
                </select>
              </label>
              <label>
                Time
                <TimeInput
                  required
                  value={editing.time}
                  onChange={(e) =>
                    setEditing({ ...editing, time: e.target.value })
                  }
                />
              </label>
            </div>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={editing.overwrite}
                onChange={(e) =>
                  setEditing({ ...editing, overwrite: e.target.checked })
                }
              />
              Overwrite existing attendance
            </label>
            {error && (
              <p role="alert" className="error-text">
                {error}
              </p>
            )}
            {notice && <p role="status">{notice}</p>}
            <div className="form-footer">
              <button className="primary" disabled={busy}>
                Approve entry
              </button>
            </div>
          </form>
        </div>
      )}
      <h2>WhatsApp attendance</h2>
      <p>
        <strong>Connection:</strong>{" "}
        <span
          style={{
            color: state.connection.isConnected ? "#22c55e" : "#ef4444",
          }}
        >
          ●
        </span>{" "}
        {state.connection.isConnected ? "Connected" : "Disconnected"} ·{" "}
        <strong>Import:</strong> {state.config.enabled ? "Enabled" : "Paused"}
      </p>
      {state.source?.stale && (
        <p role="alert" className="error-text">
          {state.source.lastGroupMessageAt
            ? `No group messages have reached Dayline since ${new Date(state.source.lastGroupMessageAt * 1000).toLocaleString("en-IN", { timeZone: state.config.timeZone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`
            : "No group messages have reached Dayline yet."}{" "}
          Attendance delivery is unverified even while WhatsApp shows Connected.
        </p>
      )}
      {state.connectionError && <p role="status">{state.connectionError}</p>}
      {state.recovery?.gaps?.length > 0 && (
        <p role="alert" className="error-text">
          WhatsApp IN/OUT pairs incomplete: {state.recovery.gaps.map((gap) =>
            `${String(gap.date).slice(0, 10)} ${gap.direction} (${gap.missing} employee${Number(gap.missing) === 1 ? "" : "s"})`
          ).join(", ")}. Automatic phone-history recovery is {state.recovery.state}.
        </p>
      )}
      {state.recovery?.gaps?.length > 0 &&
        state.connection.recentRecovery?.requestedAt &&
        !state.connection.recentRecovery.receivedAt &&
        Date.now() - Date.parse(state.connection.recentRecovery.requestedAt) > 5 * 60000 && (
          <p role="alert" className="error-text">
            The linked phone has not returned a matching reply to the latest history request. Dayline will keep checking WhatsApp automatically.
          </p>
        )}
      {state.recovery?.gaps?.length === 0 &&
        state.recovery.state === "waiting for phone history" && (
          <p role="status">
            Automatic check of yesterday's WhatsApp history is waiting for the linked phone.
          </p>
        )}
      {state.recovery?.error && (
        <p role="alert" className="error-text">
          Automatic phone-history recovery: {state.recovery.error}
        </p>
      )}
      {state.error && (
        <p role="alert" className="error-text">
          Last import error: {state.error}
        </p>
      )}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <div className="whatsapp-actions">
        <button
          className="button"
          disabled={busy || state.connection.isConnected}
          onClick={() =>
            action(async () => {
              await api("/whatsapp/connect", {});
              setNotice("Preparing QR code…");
            })
          }
        >
          Link WhatsApp / refresh QR
        </button>
        <button
          className="button"
          disabled={busy || !state.connection.isConnected}
          onClick={() => action(loadGroups)}
        >
          Load my groups
        </button>
        <button
          className="button"
          disabled={busy || !state.config.enabled}
          onClick={() => syncMessages()}
        >
          Sync latest messages
        </button>
        <button
          className="button"
          disabled={busy}
          onClick={() =>
            action(async () => {
              await api("/whatsapp/sync/clear", {});
              setNotice("Sync cleared.");
            })
          }
        >
          Clear stuck sync
        </button>
        <button
          className="button"
          disabled={busy || !state.connection.isConnected}
          onClick={() => {
            if (
              window.confirm(
                "Log out this WhatsApp device? You will need to scan the QR code again.",
              )
            )
              action(async () => api("/whatsapp/disconnect", {}));
          }}
        >
          Log out device
        </button>
        <button
          className="button"
          disabled={busy || history || !state.events.length}
          onClick={() => {
            if (
              window.confirm(
                "Move these messages to cleared history? Attendance and duplicate protection will remain.",
              )
            )
              action(async () => api("/whatsapp/events", undefined, "DELETE"));
          }}
        >
          Clear messages
        </button>
      </div>
      {state.qrCode && (
        <div className="whatsapp-qr">
          <img src={state.qrCode} alt="WhatsApp device linking QR code" />
        </div>
      )}
      <form onSubmit={save}>
        <div className="form-grid">
          <label>
            WhatsApp session
            <input
              value={draft.sessionId}
              disabled={false}
              onChange={(e) =>
                setDraft({ ...draft, sessionId: e.target.value })
              }
              required
              pattern="[a-zA-Z0-9_-]+"
            />
          </label>
          <label>
            Attendance group
            <select
              value={draft.groupId}
              disabled={false}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  groupId: e.target.value,
                  groupName:
                    groups.find((g) => g.id === e.target.value)?.subject || "",
                })
              }
            >
              <option value="">Select group</option>
              {draft.groupId && !groups.some((g) => g.id === draft.groupId) && (
                <option value={draft.groupId}>{draft.groupName}</option>
              )}
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.subject}
                </option>
              ))}
            </select>
          </label>
          <label>
            Timezone
            <input
              placeholder="For example Asia/Kolkata"
              list="whatsapp-timezones"
              value={draft.timeZone}
              disabled={false}
              onChange={(e) => setDraft({ ...draft, timeZone: e.target.value })}
            />
            <datalist id="whatsapp-timezones">
              {[
                ...new Set([
                  Intl.DateTimeFormat().resolvedOptions().timeZone,
                  "Asia/Kolkata",
                  "Asia/Dubai",
                  "Europe/London",
                  "America/New_York",
                  "UTC",
                ]),
              ].map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </label>
        </div>
        <div className="form-grid">
          <label>
            Messages per sync
            <input
              type="number"
              aria-label="Messages per sync"
              min="1"
              max="2000"
              step="1"
              required
              value={draft.messagesPerSync ?? 200}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  messagesPerSync:
                    e.target.value === "" ? "" : Number(e.target.value),
                })
              }
            />
          </label>
          <label>
            Auto-sync interval (minutes)
            <input
              type="number"
              aria-label="Auto-sync interval (minutes)"
              min="1"
              max="1440"
              step="1"
              required
              value={draft.syncIntervalMinutes ?? 5}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  syncIntervalMinutes:
                    e.target.value === "" ? "" : Number(e.target.value),
                })
              }
            />
          </label>
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) =>
              setDraft({
                ...draft,
                enabled: e.target.checked,
              })
            }
          />{" "}
          Enable automatic attendance
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.allowEditedMessages ?? false}
            onChange={(e) =>
              setDraft({ ...draft, allowEditedMessages: e.target.checked })
            }
          />
          Allow edited messages
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.autoApprove ?? false}
            onChange={(e) =>
              setDraft({ ...draft, autoApprove: e.target.checked })
            }
          />{" "}
          Auto-approve messages from matched employees
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.autoOverwrite ?? false}
            disabled={!draft.autoApprove}
            onChange={(e) =>
              setDraft({ ...draft, autoOverwrite: e.target.checked })
            }
          />{" "}
          Allow auto-approval to replace existing times
        </label>
        <fieldset>
          <legend>Times without AM/PM</legend>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={draft.attendanceWindowEnabled ?? true}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  attendanceWindowEnabled: e.target.checked,
                })
              }
            />
            Restrict times to the allowed window
          </label>
          <div className="form-grid">
            <label>
              Earliest allowed time
              <TimeInput
                required
                value={draft.attendanceWindowStart ?? "09:00"}
                onChange={(e) =>
                  setDraft({ ...draft, attendanceWindowStart: e.target.value })
                }
              />
            </label>
            <label>
              Latest allowed time
              <TimeInput
                required
                value={draft.attendanceWindowEnd ?? "20:00"}
                onChange={(e) =>
                  setDraft({ ...draft, attendanceWindowEnd: e.target.value })
                }
              />
            </label>
          </div>
          <p>
            Applies to IN/OUT messages with a time but no AM/PM. Hours 1–8 mean
            afternoon/evening; use 24-hour time (for example OUT 21:00) for
            later times. Explicit AM/PM and messages without a time are
            unaffected.
          </p>
        </fieldset>
        <button className="primary" disabled={busy}>
          Save WhatsApp settings
        </button>
      </form>
      <details className="whatsapp-link-details">
        <summary>Link an employee by phone number</summary>
        <form
          className="whatsapp-actions"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            action(async () => {
              await api("/whatsapp/links", {
                identity:
                  "phone:" + String(data.get("phone")).replace(/\D/g, ""),
                employeeId: Number(data.get("employeeId")),
              });
              form.reset();
              setNotice("Sender linked.");
            });
          }}
        >
          <div className="whatsapp-link-form">
            <input
              aria-label="WhatsApp number with country code"
              name="phone"
              placeholder="Number including country code"
              required
              pattern="[+0-9 ()-]{6,30}"
            />
            <select aria-label="Employee to link" name="employeeId" required>
              <option value="">Select employee</option>
              {employees
                .filter((e) => e.status === "Active")
                .map((e) => (
                  <option value={e.id} key={e.id}>
                    {e.name}
                  </option>
                ))}
            </select>
            <button className="button" disabled={busy}>
              Link sender
            </button>
          </div>
        </form>
        {state.links.length > 0 && (
          <p>
            Linked:{" "}
            {state.links.map((l) => `${l.name} (${l.identity})`).join(" · ")}
          </p>
        )}
      </details>
      {state.config.resumeFromCache && <p role="status">Sync paused.</p>}
      {state.config.syncProgress && (
        <p role="status">
          {state.config.syncProgress.phase === "fetch"
            ? `Checking history: ${state.config.syncProgress.scanned} messages fetched.`
            : "Applying messages…"}
        </p>
      )}
      <div className="whatsapp-actions" role="group" aria-label="Message view">
        <button
          className={messageView === "attendance" ? "primary" : "button"}
          aria-pressed={messageView === "attendance"}
          onClick={() => setMessageView("attendance")}
        >
          Attendance messages
        </button>
        <button
          className={messageView === "group" ? "primary" : "button"}
          aria-pressed={messageView === "group"}
          onClick={() => setMessageView("group")}
        >
          All group messages
        </button>
      </div>
      {messageView === "group" ? (
        <GroupMessages
          key={state.config.sessionId + ":" + state.config.groupId}
          api={api}
          employees={employees}
          links={state.links}
          zone={zone}
          onSelected={async (event) => {
            await load();
            setMessageView("attendance");
            if (
              event.state === "review" &&
              (!event.isEdited || state.config.allowEditedMessages)
            )
              editEvent(event);
          }}
        />
      ) : (
        <>
          <h3>
            {history ? "Cleared message history" : "Recent attendance messages"}
          </h3>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={history}
              disabled={busy}
              onChange={(e) => {
                setHistory(e.target.checked);
                setSelectedDays([]);
              }}
            />
            Show cleared history
          </label>
          <p>
            {state.lastSync
              ? `Last checked: ${new Date(state.lastSync).toLocaleString("en-GB", { timeZone: zone })}`
              : "No sync completed yet."}{" "}
            {zone}
          </p>
          <div className="whatsapp-day-actions">
            <label>
              Sync date
              <input
                type="date"
                value={syncDate}
                onChange={(e) => setSyncDate(e.target.value)}
              />
            </label>
            <button
              className="button"
              disabled={busy || !syncDate || !state.config.enabled}
              onClick={() => syncMessages({ dates: [syncDate] })}
            >
              Sync date
            </button>
            <button
              className="button"
              disabled={busy || !state.config.enabled}
              onClick={() => syncMessages({ dates: [today] })}
            >
              Sync today
            </button>
            <button
              className="button"
              disabled={busy || !state.config.enabled}
              onClick={() => syncMessages({ all: true })}
            >
              Sync all history
            </button>
          </div>
          <div className="whatsapp-day-actions">
            <label className="checkbox">
              <input
                type="checkbox"
                disabled={busy || !days.length}
                checked={
                  days.length > 0 &&
                  days.every((day) => selectedDays.includes(day.date))
                }
                onChange={(e) =>
                  setSelectedDays(
                    e.target.checked ? days.map((day) => day.date) : [],
                  )
                }
              />
              Select all days
            </label>
            <button
              className="button"
              disabled={busy || !selectedDays.length || !state.config.enabled}
              onClick={() => syncMessages({ dates: selectedDays })}
            >
              Sync selected days
            </button>
            <button
              className="button"
              disabled={busy || history || !selectedDays.length}
              onClick={() => clearDays(selectedDays)}
            >
              Clear selected days
            </button>
          </div>
          {days.map((day) => (
            <div
              className="whatsapp-message-day"
              key={`${history}:${state.config.groupId}:${day.date}`}
            >
              <MessageDay
                api={api}
                day={day}
                history={history}
                today={today}
                state={state}
                renderEvent={renderEvent}
                selected={selectedDays.includes(day.date)}
                busy={busy}
                onSelect={(checked) =>
                  setSelectedDays((old) =>
                    checked
                      ? [...old, day.date]
                      : old.filter((date) => date !== day.date),
                  )
                }
                onSync={() => syncMessages({ dates: [day.date] })}
                onRetryIn={() => retryDay(day.date, "in")}
                onRetryOut={() => retryDay(day.date, "out")}
                onClear={() => clearDays([day.date])}
              />
            </div>
          ))}
          {!days.length && <p>No messages.</p>}
        </>
      )}
    </section>
  );
}

function MessageDay({
  api,
  day,
  history,
  today,
  state,
  renderEvent,
  selected,
  busy,
  onSelect,
  onSync,
  onRetryIn,
  onRetryOut,
  onClear,
}) {
  const [open, setOpen] = useState(day.date === today);
  const pages = useRef(1);
  useEffect(() => setOpen(day.date === today), [day.date, today]);
  const [events, setEvents] = useState([]),
    [hasMore, setHasMore] = useState(false),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  const source = `${state.config.sessionId}:${state.config.groupId}`;
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    setError("");
    if (!state.days) {
      setEvents(
        state.events.filter(
          (event) =>
            new Intl.DateTimeFormat("en-CA", {
              timeZone: state.config.timeZone || "UTC",
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            }).format(new Date(Number(event.timestamp) * 1000)) === day.date,
        ),
      );
      setLoading(false);
      return;
    }
    Promise.all(
      Array.from({ length: pages.current }, (_, index) =>
        api(
          `/whatsapp/messages?date=${day.date}&offset=${index * 100}${history ? "&history=archived" : ""}`,
        ),
      ),
    )
      .then((results) => {
        if (alive) {
          setEvents(results.flatMap((data) => data.events));
          setHasMore(results.at(-1).hasMore);
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, source, history, day.date, state]);
  async function more() {
    setLoading(true);
    setError("");
    try {
      const data = await api(
        `/whatsapp/messages?date=${day.date}&offset=${events.length}${history ? "&history=archived" : ""}`,
      );
      pages.current += 1;
      setEvents((old) => [...old, ...data.events]);
      setHasMore(data.hasMore);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="whatsapp-day-header">
        <input
          type="checkbox"
          className="whatsapp-day-select"
          aria-label={`Select ${day.date}`}
          checked={selected}
          disabled={busy}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onSelect(e.target.checked)}
        />
        <span className="whatsapp-day-title">
          <span className="whatsapp-day-date">
            <span aria-hidden="true" className="whatsapp-day-chevron">
              {open ? "▾" : "▸"}
            </span>
            {new Date(day.date + "T12:00:00Z").toLocaleDateString("en-GB", {
              timeZone: "UTC",
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </span>
          <small>
            {day.count} {day.count === 1 ? "message" : "messages"}
          </small>
        </span>
        <span className="whatsapp-day-buttons">
          {!history && (
            <>
              <button
                type="button"
                className="button"
                aria-label={`Retry all IN times for ${day.date}`}
                disabled={busy || !state.config.enabled}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onRetryIn();
                }}
              >
                Retry all IN
              </button>
              <button
                type="button"
                className="button"
                aria-label={`Retry all OUT times for ${day.date}`}
                disabled={busy || !state.config.enabled}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onRetryOut();
                }}
              >
                Retry all OUT
              </button>
            </>
          )}
          <button
            type="button"
            className="button"
            aria-label={`Sync day ${day.date}`}
            disabled={busy || !state.config.enabled}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSync();
            }}
          >
            Sync
          </button>
          <button
            type="button"
            className="button"
            aria-label={`Clear day ${day.date}`}
            disabled={busy || history}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onClear();
            }}
          >
            Clear
          </button>
        </span>
      </summary>
      {open && (
        <div className="whatsapp-day-content">
          {error && <p role="alert">{error}</p>}
          {loading && <p role="status">Loading messages…</p>}
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Sender</th>
                  <th>Message</th>
                  <th>Result</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>{events.map(renderEvent)}</tbody>
            </table>
          </div>
          {hasMore && (
            <button className="button" disabled={loading} onClick={more}>
              Load more messages
            </button>
          )}
        </div>
      )}
    </details>
  );
}
