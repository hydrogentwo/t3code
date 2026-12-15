import {
  DEFAULT_SERVER_SETTINGS,
  ProjectId,
  ProviderInstanceId,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import { isAgentMcpServerOff } from "@t3tools/shared/agentTools";
import { describe, expect, it } from "vite-plus/test";

import { bundledCodegraphServer } from "./codegraph.ts";
import { listAgentTools, resolveAgentTools } from "./resolveAgentTools.ts";

const projectId = ProjectId.make("project-a");
const claude = ProviderInstanceId.make("claudeAgent");
const codex = ProviderInstanceId.make("codex");

const skill = (name: string, enabled = true) => ({ name, path: `/skills/${name}`, enabled });
const provider = (
  instanceId: ProviderInstanceId,
  skills: ReturnType<typeof skill>[],
): ServerProvider => ({ instanceId, skills }) as unknown as ServerProvider;

const settings = {
  ...DEFAULT_SERVER_SETTINGS,
  mcpServers: {
    github: {
      enabled: false,
      transport: { type: "http", url: "https://api.example.com/mcp", headers: [] },
    },
    docs: {
      enabled: true,
      transport: { type: "stdio", command: "node", args: ["docs.mjs"], env: [] },
    },
  },
  disabledSkills: ["grill-me"],
  projectSettingsOverrides: {
    [projectId]: {
      mcpServers: {
        tracker: {
          enabled: true,
          transport: { type: "stdio", command: "tracker-mcp", args: [], env: [] },
        },
      },
    },
  },
} satisfies ServerSettings;

describe("listAgentTools", () => {
  it("shows the thread's switches next to what settings give", () => {
    const overrides = { mcpServers: { github: true, docs: false }, skills: { "grill-me": true } };
    const listed = listAgentTools({
      settings,
      projectId,
      overrides,
      providers: [
        provider(claude, [skill("grill-me"), skill("Review"), skill("off-in-provider", false)]),
        provider(codex, [skill("review")]),
      ],
    });

    expect(listed.mcpServers.map((server) => server.name)).toEqual([
      "codegraph",
      "docs",
      "github",
      "tracker",
    ]);
    const codegraphRow = listed.mcpServers.find((server) => server.name === "codegraph");
    expect(codegraphRow).toMatchObject({
      definedBy: "settings",
      settingsEnabled: true,
      enabled: true,
    });
    expect(codegraphRow?.summary).toContain("serve --mcp");
    expect(listed.mcpServers.filter((server) => server.name !== "codegraph")).toEqual([
      {
        name: "docs",
        summary: "node docs.mjs",
        definedBy: "settings",
        settingsEnabled: true,
        enabled: false,
      },
      {
        name: "github",
        summary: "https://api.example.com/mcp",
        definedBy: "settings",
        settingsEnabled: false,
        enabled: true,
      },
      {
        name: "tracker",
        summary: "tracker-mcp",
        definedBy: "project",
        settingsEnabled: true,
        enabled: true,
      },
    ]);
    // Skills are one row per name across providers; one a provider turned off is not offered.
    expect(listed.skills).toEqual([
      { name: "grill-me", providers: [claude], settingsEnabled: false, enabled: true },
      { name: "Review", providers: [claude, codex], settingsEnabled: true, enabled: true },
    ]);
    // Sessions get the same answer the list shows (plus the bundled CodeGraph server).
    expect(
      resolveAgentTools(settings, projectId, overrides).servers.map((server) => server.name),
    ).toEqual(["codegraph", "github", "tracker"]);
  });
});

describe("resolveAgentTools", () => {
  it("turns off only the agents' own servers, never one T3 gives them", () => {
    const off = { ...settings, disabledAgentMcpServers: ["figma", "docs", "tracker", "figma"] };
    const tools = resolveAgentTools(off, projectId);
    expect(tools.disabledAgentMcpServers).toEqual(["figma"]);
    expect(tools.servers.map((server) => server.name)).toEqual(["codegraph", "docs", "tracker"]);
    // The notice and every project agree: a name T3 defines in a project is never "turned off".
    expect(resolveAgentTools(off, null).disabledAgentMcpServers).toEqual(["figma"]);
    expect(["figma", "docs", "tracker"].filter((name) => isAgentMcpServerOff(off, name))).toEqual([
      "figma",
    ]);
  });
});

describe("bundled CodeGraph server", () => {
  it("resolves to the bundled shim serving MCP", () => {
    const bundled = bundledCodegraphServer();
    expect(bundled?.name).toBe("codegraph");
    expect(bundled?.transport.type).toBe("stdio");
    if (bundled?.transport.type !== "stdio") throw new Error("expected stdio transport");
    expect(bundled.transport.command).toBe("node");
    expect(bundled.transport.args[0]).toContain("npm-shim.js");
    expect(bundled.transport.args.slice(1)).toEqual(["serve", "--mcp"]);
    const resolved = resolveAgentTools(settings, projectId);
    const codegraph = resolved.servers.find((server) => server.name === "codegraph");
    expect(codegraph).toEqual(bundled);
    expect(resolved.fingerprint).toContain("codegraph");
  });

  it("yields to the user's own codegraph entry, enabled or not", () => {
    const own = {
      ...settings,
      mcpServers: {
        ...settings.mcpServers,
        codegraph: {
          enabled: true,
          transport: { type: "http" as const, url: "https://example.com/mcp", headers: [] },
        },
      },
    };
    const resolved = resolveAgentTools(own, projectId);
    expect(resolved.servers.filter((server) => server.name === "codegraph")).toEqual([
      {
        name: "codegraph",
        transport: { type: "http", url: "https://example.com/mcp", headers: [] },
      },
    ]);
    const disabled = {
      ...own,
      mcpServers: {
        ...own.mcpServers,
        codegraph: { ...own.mcpServers.codegraph, enabled: false },
      },
    };
    expect(
      resolveAgentTools(disabled, projectId).servers.map((server) => server.name),
    ).not.toContain("codegraph");
  });

  it("stays off when the thread or the agent's own list turns it off", () => {
    const names = (overrides?: Parameters<typeof resolveAgentTools>[2]) =>
      resolveAgentTools(settings, projectId, overrides).servers.map((server) => server.name);
    expect(names({ mcpServers: { codegraph: false } })).not.toContain("codegraph");
    expect(names({ mcpServers: { codegraph: true } })).toContain("codegraph");
    const agentOff = { ...settings, disabledAgentMcpServers: ["codegraph"] };
    expect(
      resolveAgentTools(agentOff, projectId).servers.map((server) => server.name),
    ).not.toContain("codegraph");
  });

  it("honors the T3_CODEGRAPH_BIN override and its empty off-switch", () => {
    const previous = process.env.T3_CODEGRAPH_BIN;
    try {
      process.env.T3_CODEGRAPH_BIN = "/opt/codegraph/codegraph";
      expect(bundledCodegraphServer()).toEqual({
        name: "codegraph",
        transport: {
          type: "stdio",
          command: "/opt/codegraph/codegraph",
          args: ["serve", "--mcp"],
          env: [],
        },
      });
      process.env.T3_CODEGRAPH_BIN = "";
      expect(bundledCodegraphServer()).toBeNull();
      expect(
        resolveAgentTools(settings, projectId).servers.map((server) => server.name),
      ).not.toContain("codegraph");
    } finally {
      if (previous === undefined) delete process.env.T3_CODEGRAPH_BIN;
      else process.env.T3_CODEGRAPH_BIN = previous;
    }
  });
});
