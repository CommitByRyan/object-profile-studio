import {spawn} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const profile = path.join(root, "work/.edge-douyin-smoke");
const child = spawn(process.execPath, ["src/mcp/douyin-mcp.mjs"], {
  cwd: root,
  env: {
    ...process.env,
    DOUYIN_CDP_PORT: "9446",
    DOUYIN_EDGE_PROFILE: "work/.edge-douyin-smoke",
    DOUYIN_HEADLESS: "1",
    DOUYIN_ALLOW_PUBLISH: "0",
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
    clientInfo: {name: "douyin-smoke", version: "0.1.0"},
  });
  if (init.error) throw new Error(JSON.stringify(init.error));
  console.log("initialize:", init.result.serverInfo);
  notify("notifications/initialized");

  const tools = await call("tools/list");
  if (tools.error) throw new Error(JSON.stringify(tools.error));
  const toolNames = tools.result.tools.map((tool) => tool.name);
  console.log("tools:", toolNames.join(", "));
  for (const required of ["douyin_status", "douyin_open_login", "douyin_probe_publish_page", "douyin_publish_video"]) {
    if (!toolNames.includes(required)) throw new Error(`MCP 工具列表缺少 ${required}`);
  }

  const blocked = await call("tools/call", {
    name: "douyin_publish_video",
    arguments: {
      videoPath: "outputs/default-values-v03-silent.mp4",
      title: "测试标题",
      mode: "publish",
      confirm: "PUBLISH",
    },
  });
  const blockedText = blocked.result?.content?.[0]?.text ?? "";
  console.log("publish-gate:", blocked.result?.isError, blockedText.split("\n")[0]);
  if (!/publish_blocked/.test(blockedText) || !/发布开关未开启/.test(blockedText)) {
    throw new Error("真实发布未按预期被双门禁拦截");
  }

  const status = await call("tools/call", {
    name: "douyin_status",
    arguments: {launch: true},
  });
  if (status.error) throw new Error(JSON.stringify(status.error));
  console.log("status:", status.result.content?.[0]?.text);

  const login = await call("tools/call", {name: "douyin_open_login", arguments: {}});
  const parts = login.result?.content ?? [];
  console.log(
    "open_login:",
    parts.map((part) => part.type).join("+"),
    parts[0]?.text?.slice(0, 120),
  );

  const close = await call("tools/call", {
    name: "douyin_close_browser",
    arguments: {confirm: "CLOSE"},
  });
  console.log(
    "close:",
    close.result?.isError ? "失败" : "已关闭",
    close.result?.content?.[0]?.text ?? "",
  );
} finally {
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
