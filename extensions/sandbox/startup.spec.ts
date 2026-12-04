import { RpcClient } from "@earendil-works/pi-coding-agent";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("accepts RPC commands on startup without sandbox configuration", async () => {
  const home = await mkdtemp(join(tmpdir(), "pi-sandbox-rpc-"));
  const agentDir = join(home, ".pi", "agent");
  const client = new RpcClient({
    cwd: home,
    cliPath: fileURLToPath(
      new URL(
        "./cli.js",
        import.meta.resolve("@earendil-works/pi-coding-agent/rpc-entry")
      )
    ),
    env: { HOME: home, USERPROFILE: home, PI_CODING_AGENT_DIR: agentDir },
    args: [
      "--no-session",
      "--no-extensions",
      "--extension",
      fileURLToPath(new URL("./index.ts", import.meta.url)),
    ],
  });

  try {
    await mkdir(join(agentDir, "sandboxes"), { recursive: true });
    await client.start();
    await expect(client.getCommands()).resolves.toContainEqual(
      expect.objectContaining({ name: "use-sandbox", source: "extension" })
    );
  } finally {
    await client.stop();
    await rm(home, { recursive: true, force: true });
  }
}, 15_000);
