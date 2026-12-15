// oxlint-disable effecttsgo/node-builtin-import -- session resolution is synchronous and runs outside Effect
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";

import type { ResolvedMcpServer } from "@t3tools/contracts";

export const CODEGRAPH_SERVER_NAME = "codegraph";

/**
 * The bundled CodeGraph MCP server: its npm shim runs under the user's Node and then execs the per-platform bundle.
 * `T3_CODEGRAPH_BIN` overrides the command; an empty value disables the server.
 */
let cache:
  | { readonly override: string | undefined; readonly server: ResolvedMcpServer | null }
  | undefined;

function bundledShim(): string | null {
  try {
    const require = NodeModule.createRequire(import.meta.url);
    const shim = NodePath.join(
      NodePath.dirname(require.resolve("@colbymchenry/codegraph/package.json")),
      "npm-shim.js",
    );
    return NodeFS.existsSync(shim) ? shim : null;
  } catch {
    return null;
  }
}

export function bundledCodegraphServer(): ResolvedMcpServer | null {
  const override = process.env.T3_CODEGRAPH_BIN;
  if (cache !== undefined && cache.override === override) return cache.server;
  const server: ResolvedMcpServer | null = (() => {
    if (override !== undefined && override.trim() === "") return null;
    if (override !== undefined) {
      return {
        name: CODEGRAPH_SERVER_NAME,
        transport: { type: "stdio", command: override, args: ["serve", "--mcp"], env: [] },
      };
    }
    const shim = bundledShim();
    if (shim === null) return null;
    return {
      name: CODEGRAPH_SERVER_NAME,
      transport: { type: "stdio", command: "node", args: [shim, "serve", "--mcp"], env: [] },
    };
  })();
  cache = { override, server };
  return server;
}
