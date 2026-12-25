export const coordinatorPath = "api/bureau/coordinator"
export const labelKeys = ["coordinator", "employee", "department", "room", "direct", "progress", "report"] as const
export type Labels = Record<typeof labelKeys[number], string>
export const labelLimit = 40
export const coordinatorPersonaLimit = 4000
export const countCoordinatorPersona = (text: string) => [...text].length
export interface CoordinatorPersona { text: string; isDefault: boolean; defaultText: string }
export const defaultLabels = {
  zh: { coordinator: "秘书长", employee: "员工", department: "部门", room: "项目组", direct: "单聊", progress: "进度", report: "汇报" },
  en: { coordinator: "Coordinator", employee: "Employee", department: "Department", room: "Project group", direct: "Direct chat", progress: "Progress", report: "Report" },
} satisfies Record<"zh" | "en", Labels>

export interface Workspace { path: string; name: string }
export interface CoordinatorBinding {
  kind: "coordinator"
  sessionId: string
  workspace: Workspace
  preset: string
  createdAt: number
}
export interface Conversation extends CoordinatorBinding { title?: string; roomCount: number }
export interface CoordinatorSnapshot { workspaces: readonly Workspace[]; conversations: Conversation[]; labels: Partial<Labels>; persona: CoordinatorPersona }
