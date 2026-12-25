import { coordinatorPersonaLimit, countCoordinatorPersona } from "../shared/coordinator.js"

export function personaField(text: string, errorCode?: string) {
  const count = countCoordinatorPersona(text)
  const overLimit = count > coordinatorPersonaLimit
  const error = overLimit ? "personaTooLong" : errorCode === "invalid_persona" ? "personaInvalid" : undefined
  return { count, overLimit, error } as const
}
