import {spawn} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const profile = path.join(root, "work/.edge-mcp-smoke");
const child = spawn(process.execPath, ["src/mcp/toutiao-mcp.mjs"], {
  cwd: root,
  env: {
    ...process.env,
    TOUTIAO_CDP_PORT: "9444",
    TOUTIAO_EDGE_PROFILE: "work/.edge-mcp-smoke",
    TOUTIAO_HEADLESS: "1",
  },
  stdio: ["pipe", "pipe", "pipe"],
});

child.stderr.on("data", (chunk) => process.stderr.write(chunk));
const lines = readline.createInterface({input: child.stdout});
const pending = new Map();
let nextId = 1;

lines.on("line", (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    console.error("非 JSON 输出:", line);
    return;
  }
  const resolver = pending.get(message.id);
  if (resolver) {
    pending.delete(message.id);
    resolver(message);
  }
});

const call = (method, params = {}) => {
  const id = nextId++;
  child.stdin.write(`${JSON.stringify({jsonrpc: "2.0", id, method, params})}\n`);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`${method} 超时`));
    }, 90000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      resolve(message);
    });
  });
};

const notify = (method, params = {}) => {
  child.stdin.write(`${JSON.stringify({jsonrpc: "2.0", method, params})}\n`);
};

try {
  const init = await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: {name: "toutiao-smoke", version: "0.1.0"},
  });
  if (init.error) throw new Error(JSON.stringify(init.error));
  console.log("initialize:", init.result.serverInfo);
  notify("notifications/initialized");

  const tools = await call("tools/list");
  if (tools.error) throw new Error(JSON.stringify(tools.error));
  const toolNames = tools.result.tools.map((tool) => tool.name);
  console.log(
    "tools:",
    toolNames.join(", "),
  );
  for (const required of ["toutiao_get_profile", "toutiao_update_bio"]) {
    if (!toolNames.includes(required)) {
      throw new Error(`MCP 工具列表缺少 ${required}`);
    }
  }

  const blockedBio = await call("tools/call", {
    name: "toutiao_update_bio",
    arguments: {bio: "未确认的简介测试"},
  });
  const blockedText = blockedBio.result?.content?.[0]?.text ?? "";
  let blockedStatus = blockedText;
  try {
    blockedStatus = JSON.parse(blockedText).status ?? blockedText;
  } catch {
    // Keep the raw text when the response is not JSON.
  }
  console.log("bio-gate:", Boolean(blockedBio.result?.isError), blockedStatus);
  if (blockedBio.result?.isError || blockedStatus !== "update_blocked") {
    throw new Error("简介更新未按预期被 confirm 门禁拦截");
  }

  const status = await call("tools/call", {
    name: "toutiao_status",
    arguments: {launch: true},
  });
  if (status.error) throw new Error(JSON.stringify(status.error));
  console.log("status:", status.result.content?.[0]?.text);

  const login = await call("tools/call", {
    name: "toutiao_open_login",
    arguments: {},
  });
  const parts = login.result?.content ?? [];
  console.log(
    "open_login:",
    parts.map((part) => part.type).join("+"),
    parts[0]?.text?.slice(0, 120),
  );
  if (!parts.some((part) => part.type === "image")) {
    throw new Error("open_login 未返回二维码截图");
  }

  const pkg = await call("tools/call", {
    name: "toutiao_publish_package",
    arguments: {slug: "default-values-v03", mode: "publish", confirm: "PUBLISH"},
  });
  const pkgText = pkg.result?.content?.[0]?.text ?? "";
  console.log("package-gate:", pkg.result?.isError, pkgText.split("\n")[0]);
  if (!pkg.result?.isError || !/G6/.test(pkgText)) {
    throw new Error("发布包未按预期被 G6 签收门禁拦截");
  }

  const close = await call("tools/call", {
    name: "toutiao_close_browser",
    arguments: {confirm: "CLOSE"},
  });
  console.log(
    "close:",
    close.result?.isError ? "失败" : "已关闭",
    close.result?.content?.[0]?.text ?? "",
  );
} finally {
  try {
    await Promise.race([
      call("tools/call", {
        name: "toutiao_close_browser",
        arguments: {confirm: "CLOSE"},
      }),
      new Promise((resolve) => setTimeout(() => resolve(null), 8000)),
    ]);
  } catch {
    // Best-effort cleanup before terminating the child server.
  }
  child.kill();
  await new Promise((resolve) => setTimeout(resolve, 4000));
  if (process.argv.includes("--clean")) {
    const resolved = path.resolve(profile);
    if (resolved.startsWith(root + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.rmSync(resolved, {recursive: true, force: true, maxRetries: 5, retryDelay: 500});
        console.log("cleaned:", path.relative(root, resolved));
      } catch (error) {
        console.warn("清理测试配置失败（Edge 可能仍占用）：", error.code);
      }
    }
  }
}
