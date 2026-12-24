import type { Department, Language } from "../shared/directory.js"

const rows = [
  ["product", "产品", "需求与路线规划", "Product", "Requirements and roadmap"],
  ["engineering", "研发", "架构与实现", "Engineering", "Architecture and implementation"],
  ["design", "设计", "用户体验与界面设计", "Design", "User experience and interface design"],
  ["data", "数据", "数据分析与指标", "Data", "Analysis and metrics"],
  ["quality", "质量", "测试与质量保障", "Quality", "Testing and quality assurance"],
  ["security", "安全", "安全与风险管理", "Security", "Security and risk management"],
  ["content", "内容与市场", "内容制作与市场传播", "Content and Marketing", "Content and communications"],
  ["operations", "运营与行政", "运营与行政支持", "Operations and Administration", "Operations and administrative support"],
  ["research", "研究", "调研与探索", "Research", "Investigation and exploration"],
] as const
export function builtinDepartments(lang: Language, now: number): Department[] {
  return rows.map(([id, zh, zhDuty, en, enDuty], order) => ({
    id, order, name: lang === "zh" ? zh : en, duty: lang === "zh" ? zhDuty : enDuty,
    defaultPersona: "", defaultSkills: [], defaultMcp: [], builtin: true, createdAt: now, updatedAt: now,
  }))
}
