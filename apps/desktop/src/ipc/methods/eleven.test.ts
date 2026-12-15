import { assert, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";

import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as ElectronWindow from "../../electron/ElectronWindow.ts";
import { elevenLaunch, elevenOpen } from "./eleven.ts";

it("elevenLaunch opens a bundled app with `open -a` and runs other binaries directly", () => {
  assert.deepEqual(elevenLaunch("/res/eleven/Eleven.app/Contents/MacOS/Eleven", "/tmp/a.out"), {
    command: "open",
    args: ["-a", "/res/eleven/Eleven.app", "--args", "/tmp/a.out"],
  });
  assert.deepEqual(elevenLaunch("/opt/eleven", "/tmp/a.out"), {
    command: "/opt/eleven",
    args: ["/tmp/a.out"],
  });
});

it.effect("only opens existing absolute paths from the host environment and app window", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const stateDir = yield* fs.makeTempDirectoryScoped();
    const target = path.join(stateDir, "app binary");
    yield* fs.writeFileString(target, "binary");
    const record = path.join(stateDir, "launched-with");
    const fakeEleven = path.join(stateDir, "Eleven");
    yield* fs.writeFileString(fakeEleven, `#!/bin/sh\nprintf '%s' "$1" > "${record}"\n`, {
      mode: 0o755,
    });
    yield* fs.writeFileString(path.join(stateDir, "environment-id"), "host\n");
    const run = (
      environmentId: string,
      targetPath: string,
      platform = "darwin",
      sender = 1,
      withOverride = true,
    ) =>
      elevenOpen.handler({ environmentId, path: targetPath }, { sender: { id: sender } }).pipe(
        Effect.provideService(DesktopEnvironment.DesktopEnvironment, {
          path,
          stateDir,
          platform,
          resourcesPath: stateDir,
          appPath: path.join(stateDir, "apps/desktop"),
        } as DesktopEnvironment.DesktopEnvironment["Service"]),
        Effect.provideService(ElectronWindow.ElectronWindow, {
          main: Effect.succeedSome({ webContents: { id: 1 } }),
        } as unknown as ElectronWindow.ElectronWindow["Service"]),
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromUnknown(withOverride ? { T3_ELEVEN_BIN: fakeEleven } : {}),
        ),
      );
    assert.isFalse(yield* run("remote", target));
    assert.isFalse(yield* run("host", "relative.txt"));
    assert.isFalse(yield* run("host", target, "darwin", 2));
    assert.isFalse(yield* run("host", path.join(stateDir, "missing")));
    assert.isFalse(yield* fs.exists(record));
    const launched = yield* Deferred.make<string>();
    yield* Stream.runForEach(fs.watch(stateDir), (event) =>
      path.basename(event.path) === "launched-with"
        ? Effect.flatMap(fs.readFileString(record), (text) =>
            text === "" ? Effect.void : Deferred.succeed(launched, text),
          )
        : Effect.void,
    ).pipe(Effect.forkScoped);
    assert.isTrue(yield* run("host", target));
    assert.strictEqual(yield* Deferred.await(launched), target);
    // Without an override, non-macOS hosts never launch Eleven.
    assert.isFalse(yield* run("host", target, "linux", 1, false));
    assert.strictEqual(yield* fs.readFileString(record), target);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
