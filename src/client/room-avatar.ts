import * as React from "react"
import { SessionRoleIcon } from "./session-roles.js"

const h = React.createElement

export function RoomAvatar({ name, kind = "employee", color, deleted }: {
  name: string; kind?: "employee" | "coordinator" | "user"; color?: string; deleted?: boolean
}) {
  return h("span", {
    className: `bureau-room-avatar bureau-room-avatar-${kind}${deleted ? " bureau-room-avatar-deleted" : ""}`,
    "aria-hidden": true,
    style: color ? { "--bureau-room-member-color": color } as React.CSSProperties : undefined,
  }, kind === "coordinator" ? h(SessionRoleIcon, { kind, label: name, decorative: true })
    : kind === "user" ? name : Array.from(name)[0])
}
