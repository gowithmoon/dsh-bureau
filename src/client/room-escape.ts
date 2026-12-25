const order = ["mention", "confirmation", "rename", "inspector"] as const
export type RoomEscapeLayer = typeof order[number]

export function createRoomEscape() {
  const layers = new Map<RoomEscapeLayer, () => boolean>()
  return {
    register(layer: RoomEscapeLayer, dismiss: () => boolean) {
      layers.set(layer, dismiss)
      return () => { if (layers.get(layer) === dismiss) layers.delete(layer) }
    },
    dismiss: () => order.some(layer => layers.get(layer)?.()),
  }
}
