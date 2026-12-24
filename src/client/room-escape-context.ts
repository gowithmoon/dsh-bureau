import * as React from "react"
import type { createRoomEscape, RoomEscapeLayer } from "./room-escape.js"

export const RoomEscapeContext = React.createContext<ReturnType<typeof createRoomEscape> | null>(null)

export function useRoomEscapeLayer(layer: RoomEscapeLayer, dismiss: () => boolean) {
  const escape = React.useContext(RoomEscapeContext)
  React.useLayoutEffect(() => escape?.register(layer, dismiss), [escape, layer, dismiss])
}
