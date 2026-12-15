// oxlint-disable effecttsgo/node-builtin-import -- detached GUI launch; a scoped spawner would kill Eleven when the handler scope closes
import * as NodeChildProcess from "node:child_process";

import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as ElectronWindow from "../../electron/ElectronWindow.ts";
import * as IpcChannels from "../channels.ts";
import { makeIpcMethod } from "../DesktopIpc.ts";
import { getHostEnvironmentId } from "./localEnvironment.ts";

const ELEVEN_BINARY = "Eleven.app/Contents/MacOS/Eleven";

/** How to launch Eleven on a target: `open -a` for a bundled app, the binary itself otherwise. */
export function elevenLaunch(
  binary: string,
  target: string,
): { readonly command: string; readonly args: readonly string[] } {
  const marker = ".app/Contents/MacOS/";
  const at = binary.indexOf(marker);
  if (at >= 0) {
    return { command: "open", args: ["-a", binary.slice(0, at + ".app".length), "--args", target] };
  }
  return { command: binary, args: [target] };
}

export const elevenOpen = makeIpcMethod({
  channel: IpcChannels.ELEVEN_OPEN_CHANNEL,
  payload: Schema.Struct({ environmentId: Schema.String, path: Schema.String }),
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.eleven.open")(function* (input, event) {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const override = Option.getOrElse(
      yield* Config.String("T3_ELEVEN_BIN").pipe(Config.option),
      () => "",
    ).trim();
    const hasOverride = override !== "";
    if (environment.platform !== "darwin" && !hasOverride) return false;
    if (!environment.path.isAbsolute(input.path)) return false;
    const hostEnvironmentId = yield* getHostEnvironmentId.handler(undefined);
    if (hostEnvironmentId === null || input.environmentId !== hostEnvironmentId) return false;
    const window = yield* (yield* ElectronWindow.ElectronWindow).main;
    if (Option.isNone(window) || event?.sender.id !== window.value.webContents.id) return false;
    const fs = yield* FileSystem.FileSystem;
    if (!(yield* fs.exists(input.path))) return false;
    const candidates = [
      ...(hasOverride ? [override] : []),
      environment.path.join(environment.resourcesPath, "eleven", ELEVEN_BINARY),
      environment.path.join(
        environment.appPath,
        "..",
        "..",
        "..",
        "vendor/eleven/app/build",
        ELEVEN_BINARY,
      ),
      "/Applications/Eleven.app/Contents/MacOS/Eleven",
    ];
    let binary: string | null = null;
    for (const candidate of candidates) {
      if (yield* fs.exists(candidate)) {
        binary = candidate;
        break;
      }
    }
    if (binary === null) return false;
    const launch = elevenLaunch(binary, input.path);
    return yield* Effect.promise(
      () =>
        new Promise<boolean>((resolve) => {
          try {
            const child = NodeChildProcess.spawn(launch.command, [...launch.args], {
              detached: true,
              stdio: "ignore",
            });
            child.once("error", () => resolve(false));
            child.once("spawn", () => {
              child.unref();
              resolve(true);
            });
          } catch {
            resolve(false);
          }
        }),
    );
  }),
});
