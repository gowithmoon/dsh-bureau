import { DatabaseSync } from "node:sqlite"
import { randomUUID } from "node:crypto"
import type { MessagePage, RoomMessage } from "../shared/rooms.js"
import { StorageError } from "./storage.js"

type Row = Omit<RoomMessage, "mentions"> & { mentions: string }
export function openRoomMessages(path: string) {
  const db = new DatabaseSync(path)
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; BEGIN IMMEDIATE")
    const version = db.prepare("PRAGMA user_version").get()?.user_version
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
    else if (version !== 1) throw new StorageError("storage_incompatible")
    db.exec("COMMIT")
    // The room/seq index supplies MAX and keyset pagination. A single statement assigns and inserts the next seq atomically.
    const insert = db.prepare(`INSERT INTO messages
      (id, room_id, seq, sender_kind, sender_employee_id, sender_name, kind, content, mentions, created_at)
      VALUES (?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM messages WHERE room_id = ?), ?, ?, ?, ?, ?, ?, ?) RETURNING seq`)
    const select = `SELECT id, seq, sender_kind senderKind, sender_employee_id senderEmployeeId, sender_name senderName,
      kind, content, mentions, created_at createdAt FROM messages WHERE room_id = ?`
    const older = db.prepare(`${select} AND seq < ? ORDER BY seq DESC LIMIT ?`)
    const newer = db.prepare(`${select} AND seq > ? ORDER BY seq ASC LIMIT ?`)
    return {
      append(roomId: string, message: Omit<RoomMessage, "seq" | "id" | "createdAt">) {
        const messageId = randomUUID()
        const { seq } = insert.get(messageId, roomId, roomId, message.senderKind, message.senderEmployeeId ?? null,
          message.senderName ?? null, message.kind, message.content, JSON.stringify(message.mentions), Date.now()) as { seq: number }
        return { messageId, seq }
      },
      page(roomId: string, direction: "before" | "after", seq: number, limit: number): MessagePage {
        const rows = (direction === "before" ? older : newer).all(roomId, seq, limit + 1) as unknown as Row[]
        const messages = rows.slice(0, limit).map(({ senderName, senderEmployeeId, mentions, ...row }) => ({
          ...row, senderName: senderName ?? undefined, senderEmployeeId: senderEmployeeId ?? undefined, mentions: JSON.parse(mentions) as string[],
        }))
        if (direction === "before") messages.reverse()
        return { messages, hasMore: rows.length > limit }
      },
      close: () => db.close(),
    }
  } catch (error) { db.close(); throw error }
}
