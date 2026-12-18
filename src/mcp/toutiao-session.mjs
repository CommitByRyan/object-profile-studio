import {spawn} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";

export const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
export const HOME_URL = "https://mp.toutiao.com/profile_v4/";
export const PUBLISH_URL = "https://mp.toutiao.com/profile_v4/xigua/upload-video";
export const MANAGE_URL =
  "https://mp.toutiao.com/profile_v4/xigua/content-manage-v2";
export const PROFILE_URL = "https://mp.toutiao.com/profile_v4/personal/info";

const PROFILE_DIR = path.resolve(
  REPO_ROOT,
  process.env.TOUTIAO_EDGE_PROFILE ?? "work/.edge-toutiao",
);
const SHOT_DIR = path.join(REPO_ROOT, "work/mcp/shots");
const CDP_PORT = Number(process.env.TOUTIAO_CDP_PORT ?? 9333);
const CDP_URL = `http://127.0.0.1:${CDP_PORT}`;

let browser = null;
let cachedPage = null;
let launchedPid = null;

export class NeedsLoginError extends Error {
  constructor(message, screenshotPath = null) {
    super(message);
    this.name = "NeedsLoginError";
    this.screenshotPath = screenshotPath;
  }
}

export const relPath = (file) =>
  path.relative(REPO_ROOT, file).split(path.sep).join("/");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const findEdge = () => {
  const roots = [
    process.env["ProgramFiles(x86)"],
    process.env.ProgramFiles,
    process.env.LOCALAPPDATA,
  ].filter(Boolean);
  const candidates = roots.map((root) =>
    path.join(root, "Microsoft/Edge/Application/msedge.exe"),
  );
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
};

export const cdpAlive = async () => {
  try {
    const response = await fetch(`${CDP_URL}/json/version`, {
      signal: AbortSignal.timeout(1000),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
};

const waitForCdp = async (timeoutMs = 20000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const version = await cdpAlive();
    if (version) return version;
    await sleep(500);
  }
  return null;
};

export const launchEdge = async ({headless = false} = {}) => {
  const existing = await cdpAlive();
  if (existing) return existing;

  const edge = findEdge();
  if (!edge) throw new Error("找不到 Microsoft Edge");
  fs.mkdirSync(PROFILE_DIR, {recursive: true});

  const launchArgs = [
    `--user-data-dir=${PROFILE_DIR}`,
    `--remote-debugging-port=${CDP_PORT}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-mode",
    ...(headless ? ["--headless=new"] : []),
    HOME_URL,
  ];
  const child = spawn(edge, launchArgs, {
    detached: true,
    stdio: "ignore",
    windowsHide: headless,
  });
  child.unref();
  launchedPid = child.pid ?? null;

  const version = await waitForCdp();
  if (!version) {
    throw new Error(
      `Edge 已启动但 CDP ${CDP_PORT} 未就绪；检查端口是否被占用或配置目录是否被锁。`,
    );
  }
  return version;
};

export const getBrowser = async ({headless = false} = {}) => {
  if (browser?.isConnected()) return browser;
  if (!(await cdpAlive())) await launchEdge({headless});
  browser = await chromium.connectOverCDP(CDP_URL, {timeout: 20000});
  browser.on("disconnected", () => {
    browser = null;
    cachedPage = null;
  });
  return browser;
};

export const getPage = async ({headless = false} = {}) => {
  const wasConnected = Boolean(browser?.isConnected());
  const connected = await getBrowser({headless});
  if (cachedPage && !cachedPage.isClosed()) return cachedPage;
  if (!wasConnected) await sleep(1200);
  const context = connected.contexts()[0] ?? (await connected.newContext());
  const pages = context.pages().filter((page) => !page.isClosed());
  cachedPage =
    pages.find((page) => /^https?:/i.test(page.url())) ??
    pages[0] ??
    (await context.newPage());
  return cachedPage;
};

export const goto = async (page, url, {timeout = 45000} = {}) => {
  try {
    await page.goto(url, {waitUntil: "domcontentloaded", timeout});
  } catch (error) {
    if (/Timeout/i.test(error.message) || /interrupted by another navigation/i.test(error.message)) {
      await page.waitForLoadState("domcontentloaded", {timeout: 15000}).catch(() => {});
    } else {
      throw error;
    }
  }
  await page.waitForTimeout(1500);
  return page.url();
};

export const bodyText = async (page, limit = 4000) => {
  const text = await page.locator("body").innerText().catch(() => "");
  return text.slice(0, limit);
};

export const loginState = async (page) => {
  const url = page.url();
  if (/sso\.toutiao\.com|passport|\/login/i.test(url)) return "logged_out";
  const text = await bodyText(page);
  if (/扫码登录|手机号登录|验证码登录/.test(text) && !/作品管理|创作中心/.test(text)) {
    return "logged_out";
  }
  if (
    /作品管理|创作中心|发布作品|账号设置|内容管理|开始创作|粉丝数|总阅读/.test(text)
  ) {
    return "logged_in";
  }
  return "unknown";
};

export const ensureLoggedIn = async (page) => {
  await goto(page, HOME_URL);
  let state = await loginState(page);
  if (state === "unknown") {
    await page.waitForTimeout(2500);
    state = await loginState(page);
  }
  if (state === "logged_in") return state;
  const shot = await screenshot(page, "login-required");
  throw new NeedsLoginError(
    state === "logged_out"
      ? "头条号未登录。先运行 toutiao_open_login 扫码登录。"
      : "无法确认登录状态；先运行 toutiao_open_login 查看页面。",
    shot.file,
  );
};

export const screenshot = async (page, name, {fullPage = false} = {}) => {
  fs.mkdirSync(SHOT_DIR, {recursive: true});
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(SHOT_DIR, `${stamp}-${name}.png`);
  try {
    await page.screenshot({path: file, fullPage, timeout: 20000});
  } catch {
    const client = await page.context().newCDPSession(page);
    const {data} = await client.send("Page.captureScreenshot", {format: "png"});
    fs.writeFileSync(file, Buffer.from(data, "base64"));
  }
  return {file, relative: relPath(file)};
};

export const readImage = (file) => {
  if (!file || !fs.existsSync(file)) return null;
  return {data: fs.readFileSync(file).toString("base64"), mimeType: "image/png"};
};

export const closeBrowser = async () => {
  const pid = launchedPid;
  if (browser?.isConnected()) await browser.close().catch(() => {});
  await sleep(1500);
  if (pid && (await cdpAlive())) {
    try {
      process.kill(pid);
    } catch {
      // Process already exited.
    }
    await sleep(1500);
  }
  browser = null;
  cachedPage = null;
  launchedPid = null;
};

export const browserInfo = () => ({
  profile: relPath(PROFILE_DIR),
  cdpPort: CDP_PORT,
  connected: Boolean(browser?.isConnected()),
});
