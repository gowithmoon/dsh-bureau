import { describe, expect, it } from "vitest"
import { decideMemberCall } from "../src/host/member-access.js"

describe("Bureau member call policy", () => {
  const member = { disabled: false, mcp: ["files"] }
  const configured = ["files", "other"]
  it("requires unambiguous configured server ownership for ordinary tools and loaders", () => {
    for (const name of ["mcp__files__echo", "mcp__files__load_tools"]) {
      const check = (owners: string[], employee = member) => decideMemberCall(employee, { name, owners, configured })
      expect(check(["files"])).toBeUndefined()
      for (const owners of [[], ["other"], ["files", "other"], ["gone"]])
        expect(check(owners)?.code).toBe("unknown_mcp")
      expect(check(["files"], { ...member, mcp: [] })?.code).toBe("unknown_mcp")
    }
  })
  it("checks the requested server for each resource operation", () => {
    for (const name of ["list_mcp_resources", "list_mcp_resource_templates", "read_mcp_resource"]) {
      const check = (args: unknown) => decideMemberCall(member, { name, args, configured })
      expect(check({ server: "files" })).toBeUndefined()
      for (const args of [{}, { server: "other" }, { server: "gone" }]) expect(check(args)?.code).toBe("unknown_mcp")
    }
  })
  it("denies cards and derives plugin permissions from the caller, not parameters", () => {
    expect(decideMemberCall(member, { name: "ask_user_question" })?.code).toBe("UNKNOWN_TOOL")
    expect(decideMemberCall(undefined, { name: "bureau_read", args: { employeeId: "files" } })?.code).toBe("unknown_caller")
    expect(decideMemberCall({ ...member, disabled: true }, { name: "bureau_read" })?.code).toBe("disabled_employee")
    expect(decideMemberCall(member, { name: "bureau_read" })).toBeUndefined()
  })
})
