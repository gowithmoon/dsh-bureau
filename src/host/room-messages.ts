import { DatabaseSync } from "node:sqlite"
import { randomUUID } from "node:crypto"
import type { MessagePage, RoomMessage, WakeWarning } from "../shared/rooms.js"
import { StorageError } from "./storage.js"
import type { RoomWake } from "./rooms.js"

type Row = Omit<RoomMessage, "mentions" | "notice"> & { mentions: string; notice: RoomMessage["notice"] | null }
type WakeTarget = Pick<RoomWake, "target" | "reason" | "author">
export type WakeBatch = {
  id: string; roomId: string; target: string; reason: WakeTarget["reason"]; senderKind: RoomMessage["senderKind"];
  senderName: string | null; sessionId: string | null; claimed: number; multipleSilent: number; hasStopped: number
}
export function openRoomMessages(path: string) {
  const db = new DatabaseSync(path)
  try {
    db.exec("PRAGMA busy_timeout = 5000; BEGIN IMMEDIATE")
    const version = db.prepare("PRAGMA user_version").get()?.user_version
    if (version === 0 && db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get())
      throw new StorageError("storage_incompatible")
    if (version === 0) db.exec(`
      CREATE TABLE messages (
        id TEXT PRIMARY KEY, room_id TEXT NOT NULL, seq INTEGER NOT NULL,
        sender_kind TEXT NOT NULL CHECK (sender_kind IN ('user','coordinator','employee','system')),
        sender_employee_id TEXT, sender_name TEXT,
        kind TEXT NOT NULL CHECK (kind IN ('text','report','system','error')),
        content TEXT NOT NULL, mentions TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE (room_id, seq)
      );
      PRAGMA user_version = 1;
    `)
    else if (typeof version !== "number" || version < 1 || version > 7) throw new StorageError("storage_incompatible")
    if (version === 0 || version === 1) db.exec(`
      CREATE TABLE wakes (
        id TEXT PRIMARY KEY, room_id TEXT NOT NULL, target TEXT NOT NULL,
        reason TEXT NOT NULL, sender_kind TEXT NOT NULL, sender_name TEXT,
        session_id TEXT, claimed INTEGER NOT NULL DEFAULT 0
      );
      CREATE UNIQUE INDEX pending_wakes ON wakes (room_id, target) WHERE claimed = 0;
      CREATE UNIQUE INDEX claimed_wakes ON wakes (room_id, target) WHERE claimed = 1;
      CREATE INDEX wakes_by_session ON wakes (session_id);
      CREATE INDEX wakes_by_target ON wakes (target);
      PRAGMA user_version = 2;
    `)
    if (version < 3) db.exec(`
      CREATE TABLE wake_warnings (room_id TEXT NOT NULL, target TEXT NOT NULL, code TEXT NOT NULL, PRIMARY KEY (room_id, target));
      PRAGMA user_version = 3;
    `)
    if (version < 4) db.exec(`
      CREATE TABLE error_events (event_id TEXT UNIQUE, room_id TEXT NOT NULL, employee_id TEXT NOT NULL, seq INTEGER NOT NULL);
      CREATE INDEX unread_errors ON error_events (room_id, employee_id, seq);
      PRAGMA user_version = 4;
    `)
    if (version < 5) db.exec(`
      ALTER TABLE messages ADD COLUMN notice TEXT CHECK (notice IS NULL OR (notice = 'silent' AND kind = 'system'));
      CREATE TABLE silent_reminders (room_id TEXT NOT NULL, employee_id TEXT NOT NULL, PRIMARY KEY (room_id, employee_id));
      CREATE TABLE task_wake_origins (id TEXT PRIMARY KEY, session_id TEXT NOT NULL);
      CREATE INDEX task_wake_session ON task_wake_origins (session_id);
      CREATE TABLE task_wake_rounds (session_id TEXT PRIMARY KEY, turn INTEGER NOT NULL,
        wake_id TEXT NOT NULL, signal INTEGER NOT NULL);
      CREATE INDEX task_signals ON messages (room_id, sender_employee_id, seq)
        WHERE sender_kind = 'employee' AND (kind = 'report' OR mentions <> '[]');
      PRAGMA user_version = 5;
    `)
    if (version < 6) db.exec(`
      ALTER TABLE wakes ADD COLUMN multiple_silent INTEGER NOT NULL DEFAULT 0 CHECK (multiple_silent IN (0, 1));
      PRAGMA user_version = 6;
    `)
    if (version < 7) db.exec(`
      ALTER TABLE wakes ADD COLUMN has_stopped INTEGER NOT NULL DEFAULT 0 CHECK (has_stopped IN (0, 1));
      PRAGMA user_version = 7;
    `)
    db.exec("COMMIT")
    db.exec("PRAGMA journal_mode = WAL")
    // The room/seq index supplies MAX and keyset pagination. A single statement assigns and inserts the next seq atomically.
    const insert = db.prepare(`INSERT INTO messages
      (id, room_id, seq, sender_kind, sender_employee_id, sender_name, kind, content, mentions, created_at, notice)
      VALUES (?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM messages WHERE room_id = ?), ?, ?, ?, ?, ?, ?, ?, ?) RETURNING seq`)
    const select = `SELECT id, seq, sender_kind senderKind, sender_employee_id senderEmployeeId, sender_name senderName,
      kind, content, mentions, created_at createdAt, notice FROM messages WHERE room_id = ?`
    const older = db.prepare(`${select} AND seq < ? ORDER BY seq DESC LIMIT ?`)
    const newer = db.prepare(`${select} AND seq > ? ORDER BY seq ASC LIMIT ?`)
    const latest = db.prepare("SELECT created_at AS at FROM messages WHERE room_id = ? ORDER BY seq DESC LIMIT 1")
    // Keep the interrupted-room instruction independently of later ordinary work.
    // The ordinary reason retains its existing coalescing priority (notably silent).
    const enqueue = db.prepare(`INSERT INTO wakes (id, room_id, target, reason, sender_kind, sender_name, has_stopped)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (room_id, target) WHERE claimed = 0 DO UPDATE SET
      has_stopped = wakes.has_stopped OR excluded.has_stopped,
      multiple_silent = CASE WHEN wakes.reason = 'silent' AND excluded.reason = 'silent' THEN 1 ELSE wakes.multiple_silent END,
      reason = CASE WHEN wakes.reason = 'silent' OR excluded.reason = 'stopped' THEN wakes.reason ELSE excluded.reason END,
      sender_kind = CASE WHEN wakes.reason = 'silent' OR excluded.reason = 'stopped' THEN wakes.sender_kind ELSE excluded.sender_kind END,
      sender_name = CASE WHEN wakes.reason = 'silent' OR excluded.reason = 'stopped' THEN wakes.sender_name ELSE excluded.sender_name END`)
    const next = db.prepare(`SELECT id, room_id roomId, target, reason, sender_kind senderKind, sender_name senderName,
      session_id sessionId, claimed, multiple_silent multipleSilent, has_stopped hasStopped
      FROM wakes WHERE room_id = ? AND target = ? ORDER BY claimed DESC LIMIT 1`)
    const forTarget = db.prepare("SELECT id, session_id sessionId, claimed, reason FROM wakes WHERE room_id = ? AND target = ?")
    const all = db.prepare("SELECT DISTINCT room_id roomId, target FROM wakes")
    const forRoom = db.prepare("SELECT DISTINCT target FROM wakes WHERE room_id = ?")
    const forSession = db.prepare("SELECT DISTINCT room_id roomId, target FROM wakes WHERE session_id = ?")
    // Repoint even a claimed wake after the owning task session was replaced. Keep the
    // claim and its ID so it can still be reconciled against a receipt in the new session.
    const bind = db.prepare("UPDATE wakes SET session_id = ? WHERE room_id = ? AND target = ? AND session_id IS NOT ?")
    const claim = db.prepare("UPDATE wakes SET claimed = 1 WHERE id = ? AND session_id IS NOT NULL")
    const acknowledge = db.prepare("DELETE FROM wakes WHERE id = ?")
    const cancel = db.prepare("DELETE FROM wakes WHERE room_id = ? AND target = ?")
    const cancelRegular = db.prepare("DELETE FROM wakes WHERE room_id = ? AND target = ? AND has_stopped = 0")
    const stripRegular = db.prepare(`UPDATE wakes SET reason = 'stopped', sender_kind = 'system', sender_name = NULL, multiple_silent = 0
      WHERE room_id = ? AND target = ? AND has_stopped = 1 AND reason <> 'stopped'`)
    const hasStopped = db.prepare("SELECT 1 FROM wakes WHERE room_id = ? AND target = ? AND has_stopped = 1 LIMIT 1")
    const cancelEmployee = db.prepare("DELETE FROM wakes WHERE target = ?")
    const warn = db.prepare(`INSERT INTO wake_warnings (room_id, target, code) VALUES (?, ?, ?)
      ON CONFLICT (room_id, target) DO UPDATE SET code = excluded.code WHERE code <> excluded.code`)
    const clear = db.prepare("DELETE FROM wake_warnings WHERE room_id = ? AND target = ?")
    const clearEmployee = db.prepare("DELETE FROM wake_warnings WHERE target = ?")
    const warnings = db.prepare("SELECT target, code FROM wake_warnings WHERE room_id = ? ORDER BY target")
    const seenError = db.prepare("SELECT 1 FROM error_events WHERE event_id = ?")
    const unreadError = db.prepare("SELECT seq FROM error_events WHERE room_id = ? AND employee_id = ? AND seq > ? ORDER BY seq DESC LIMIT 1")
    const recordError = db.prepare("INSERT INTO error_events (event_id, room_id, employee_id, seq) VALUES (?, ?, ?, ?)")
    const remind = db.prepare("INSERT OR IGNORE INTO silent_reminders (room_id, employee_id) VALUES (?, ?)")
    const resetReminder = db.prepare("DELETE FROM silent_reminders WHERE room_id = ? AND employee_id = ?")
    const taskSignal = db.prepare(`SELECT seq FROM messages WHERE room_id = ? AND sender_employee_id = ?
      AND sender_kind = 'employee' AND (kind = 'report' OR mentions <> '[]') ORDER BY seq DESC LIMIT 1`)
    const rememberTaskWake = db.prepare(`INSERT INTO task_wake_origins (id, session_id) VALUES (?, ?)
      ON CONFLICT (id) DO UPDATE SET session_id = excluded.session_id`)
    const forgetTaskWake = db.prepare("DELETE FROM task_wake_origins WHERE id = ? AND session_id = ?")
    const forgetTaskSession = db.prepare("DELETE FROM task_wake_origins WHERE session_id = ?")
    const forgetTaskRound = db.prepare("DELETE FROM task_wake_rounds WHERE session_id = ?")
    const claimTaskRound = db.prepare(`INSERT OR IGNORE INTO task_wake_rounds (session_id, turn, wake_id, signal)
      SELECT session_id, ?, id, ? FROM task_wake_origins WHERE id = ? AND session_id = ?`)
    const stepTaskRound = db.prepare(`DELETE FROM task_wake_origins WHERE session_id = ? AND id =
      (SELECT wake_id FROM task_wake_rounds WHERE session_id = ? AND turn = ?)`)
    const endTaskRound = db.prepare(`DELETE FROM task_wake_rounds WHERE session_id = ? AND turn = ?
      RETURNING wake_id AS wakeId, signal`)
    type Message = Omit<RoomMessage, "seq" | "id" | "createdAt">
    function transaction<T>(task: () => T): T {
      db.exec("BEGIN IMMEDIATE")
      try { const result = task(); db.exec("COMMIT"); return result }
      catch (error) { db.exec("ROLLBACK"); throw error }
    }
    function write(roomId: string, message: Message, targets: readonly WakeTarget[]) {
      const messageId = randomUUID()
      const { seq } = insert.get(messageId, roomId, roomId, message.senderKind, message.senderEmployeeId ?? null,
        message.senderName ?? null, message.kind, message.content, JSON.stringify(message.mentions), Date.now(), message.notice ?? null) as { seq: number }
      // A successful send always has durable delivery intent. Warning writes are not part of this transaction.
      for (const { target, reason, author } of targets)
        enqueue.run(randomUUID(), roomId, target, reason, author.senderKind, author.senderName ?? null, Number(reason === "stopped"))
      if (message.senderKind === "employee" && message.senderEmployeeId) resetReminder.run(roomId, message.senderEmployeeId)
      return { messageId, seq }
    }
    return {
      latestAt: (roomId: string) => (latest.get(roomId) as { at: number } | undefined)?.at,
      append: (roomId: string, message: Message, targets: readonly WakeTarget[] = []) => transaction(() => write(roomId, message, targets)),
      taskSignal: (roomId: string, employeeId: string) => (taskSignal.get(roomId, employeeId) as { seq: number } | undefined)?.seq ?? 0,
      taskWakeOrigins: {
        remember: (id: string, sessionId: string) => { rememberTaskWake.run(id, sessionId) },
        forget: (id: string, sessionId: string) => { forgetTaskWake.run(id, sessionId) },
        forgetSession: (sessionId: string) => transaction(() => {
          forgetTaskSession.run(sessionId)
          forgetTaskRound.run(sessionId)
        }),
        start: (sessionId: string) => { forgetTaskRound.run(sessionId) },
        claim: (sessionId: string, turn: number, id: string, signal: number) => { claimTaskRound.run(turn, signal, id, sessionId) },
        step: (sessionId: string, turn: number) => { stepTaskRound.run(sessionId, sessionId, turn) },
        end: (sessionId: string, turn: number) => endTaskRound.get(sessionId, turn) as { wakeId: string; signal: number } | undefined,
      },
      appendSilent(roomId: string, employeeId: string, message: Omit<Message, "kind">, targets: readonly WakeTarget[]) {
        return transaction(() => {
          if (!remind.run(roomId, employeeId).changes) return
          return write(roomId, { ...message, kind: "system", notice: "silent" }, targets)
        })
      },
      appendError(roomId: string, employeeId: string, ownerReadSeq: number, eventId: string | undefined,
        message: Omit<Message, "kind">, targets: readonly WakeTarget[]) {
        return transaction(() => {
          if (eventId !== undefined && seenError.get(eventId)) return
          const unread = unreadError.get(roomId, employeeId, ownerReadSeq) as { seq: number } | undefined
          if (unread) {
            if (eventId !== undefined) recordError.run(eventId, roomId, employeeId, unread.seq)
            return
          }
          const saved = write(roomId, { ...message, kind: "error" }, targets)
          recordError.run(eventId ?? null, roomId, employeeId, saved.seq)
          return saved
        })
      },
      wakes: {
        next: (roomId: string, target: string) => next.get(roomId, target) as WakeBatch | undefined,
        forTarget: (roomId: string, target: string) => forTarget.all(roomId, target) as Pick<WakeBatch, "id" | "sessionId" | "claimed" | "reason">[],
        hasStopped: (roomId: string, target: string) => !!hasStopped.get(roomId, target),
        forRoom: (roomId: string) => forRoom.all(roomId) as { target: string }[],
        list: (sessionId?: string) => (sessionId === undefined ? all.all() : forSession.all(sessionId)) as Pick<WakeBatch, "roomId" | "target">[],
        bind: (roomId: string, target: string, sessionId: string) => { bind.run(sessionId, roomId, target, sessionId) },
        claim: (id: string) => { claim.run(id) },
        acknowledge: (id: string) => { acknowledge.run(id) },
        cancel: (roomId: string, target: string) => {
          const removed = cancel.run(roomId, target).changes
          const cleared = clear.run(roomId, target).changes
          return !!(removed || cleared)
        },
        cancelRegular: (roomId: string, target: string) => transaction(() => {
          const removed = cancelRegular.run(roomId, target).changes
          const stripped = stripRegular.run(roomId, target).changes
          const cleared = (removed || stripped) && !hasStopped.get(roomId, target) && clear.run(roomId, target).changes
          return !!(removed || stripped || cleared)
        }),
        cancelEmployee: (id: string) => { cancelEmployee.run(id); clearEmployee.run(id) },
        warn: (roomId: string, target: string, code: WakeWarning) => !!warn.run(roomId, target, code).changes,
        clearWarning: (roomId: string, target: string) => !!clear.run(roomId, target).changes,
        warnings: (roomId: string) => warnings.all(roomId) as { target: string; code: WakeWarning }[],
      },
      page(roomId: string, direction: "before" | "after", seq: number, limit: number): MessagePage {
        const rows = (direction === "before" ? older : newer).all(roomId, seq, limit + 1) as unknown as Row[]
        const messages = rows.slice(0, limit).map(({ senderName, senderEmployeeId, mentions, notice, ...row }) => ({
          ...row, senderName: senderName ?? undefined, senderEmployeeId: senderEmployeeId ?? undefined,
          mentions: JSON.parse(mentions) as string[], ...(notice && { notice }),
        }))
        if (direction === "before") messages.reverse()
        return { messages, nextAfterSeq: messages.at(-1)?.seq ?? (direction === "after" ? seq : 0), hasMore: rows.length > limit }
      },
      close: () => db.close(),
    }
  } catch (error) { db.close(); throw error }
}
