import fs from "node:fs";
import path from "node:path";
import {
  MANAGE_URL,
  PUBLISH_URL,
  REPO_ROOT,
  bodyText,
  ensureLoggedIn,
  getPage,
  goto,
  loginState,
  screenshot,
} from "./douyin-session.mjs";

const DEFAULT_SELECTORS = {
  videoInput: [
    "#root div[class*='container-drag'] input[accept^='video']",
    'input[type="file"][accept*="video"]',
    'input[type="file"]',
  ],
  title: [
    'input[placeholder*="填写作品标题"]',
    'input[placeholder*="作品标题"]',
    'input[placeholder*="标题"]',
    "input.semi-input",
  ],
  description: [
    ".editor-kit-editor-container [contenteditable='true']",
    'div[data-placeholder*="简介"]',
    'div[data-placeholder*="描述"]',
    'div[contenteditable="true"]',
    "textarea",
  ],
  draft: ["text=存为草稿", "text=保存草稿", "text=存草稿"],
  publish: ["text=发布", "text=发布作品", ".button-publish"],
};

const SELECTOR_FILE = path.join(REPO_ROOT, "work/mcp/douyin-selectors.json");

const loadSelectors = () => {
  if (!fs.existsSync(SELECTOR_FILE)) return DEFAULT_SELECTORS;
  const extra = JSON.parse(fs.readFileSync(SELECTOR_FILE, "utf8"));
  return Object.fromEntries(
    Object.entries(DEFAULT_SELECTORS).map(([key, value]) => [
      key,
      Array.isArray(extra[key]) && extra[key].length ? extra[key] : value,
    ]),
  );
};

const resolvePath = (value) => {
  const resolved = path.isAbsolute(value) ? value : path.resolve(REPO_ROOT, value);
  if (!fs.existsSync(resolved)) throw new Error(`文件不存在：${value}`);
  return resolved;
};

const compact = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

const first = async (page, selectors, {state = "visible", timeout = 2000} = {}) => {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    try {
      await locator.waitFor({state, timeout});
      if ((await locator.count()) > 0) return {locator, selector};
    } catch {
      // Try the next selector.
    }
  }
  return null;
};

const pickVideoInput = async (page, selectors) => {
  for (const selector of selectors.videoInput) {
    const locator = page.locator(selector);
    const count = await locator.count().catch(() => 0);
    for (let index = 0; index < count; index += 1) {
      const candidate = locator.nth(index);
      const accept = (await candidate.getAttribute("accept").catch(() => "")) ?? "";
      if (!accept || /video|mp4/i.test(accept)) return candidate;
    }
  }
  return null;
};

const setVideoFileViaCdp = async (page, filePath) => {
  const session = await page.context().newCDPSession(page);
  try {
    const {result} = await session.send("Runtime.evaluate", {
      expression:
        '(() => { const inputs = Array.from(document.querySelectorAll(\'input[type="file"]\')); return inputs.find((el) => /video|mp4/i.test(el.accept || "")) || inputs[0] || null; })()',
      returnByValue: false,
    });
    if (!result?.objectId) throw new Error("未找到视频上传控件");
    await session.send("DOM.setFileInputFiles", {
      files: [filePath],
      objectId: result.objectId,
    });
  } finally {
    await session.detach().catch(() => {});
  }
};

const waitForUpload = async (page, timeoutMs) => {
  const start = Date.now();
  let last = "";
  while (Date.now() - start < timeoutMs) {
    const text = await bodyText(page, 20000);
    if (/上传失败|上传出错|解析失败|视频格式不支持/.test(text)) {
      throw new Error("视频上传失败；页面出现上传失败提示");
    }
    const progress = text.match(/(\d{1,3})%/);
    if (progress) last = `${progress[1]}%`;
    const hasVideo = await page
      .evaluate(() => Boolean(document.querySelector("video")?.currentSrc || document.querySelector("video")?.src))
      .catch(() => false);
    if (/重新上传|上传成功/.test(text) || hasVideo) return last || "完成";
    const titleField = page.locator(selectorsHint.title).first();
    if (
      (await titleField.count().catch(() => 0)) &&
      (await titleField.isVisible().catch(() => false))
    ) {
      return last || "form-ready";
    }
    await page.waitForTimeout(2500);
  }
  throw new Error(`等待抖音视频上传超时（最后进度 ${last || "未知"}）`);
};

const selectorsHint = {
  title: 'input[placeholder*="标题"], input[placeholder*="填写作品标题"]',
};

const fillField = async (page, selectors, name, value, {timeout = 45000} = {}) => {
  const candidates = selectors[name];
  if (!Array.isArray(candidates)) {
    return {applied: false, selector: null, reason: `missing selector: ${name}`};
  }
  const found = await first(page, candidates, {timeout});
  if (!found) return {applied: false, selector: null};
  await found.locator.scrollIntoViewIfNeeded().catch(() => {});
  await found.locator.fill(value, {timeout: 10000});
  return {applied: true, selector: found.selector};
};

const clickButton = async (page, patterns) => {
  for (const pattern of patterns) {
    const locator = page.locator(pattern).first();
    const count = await locator.count().catch(() => 0);
    if (count && (await locator.isVisible().catch(() => false))) {
      const name = (await locator.innerText().catch(() => "")).trim();
      try {
        await locator.click({timeout: 8000});
      } catch (error) {
        if (!/outside of the viewport|Timeout/i.test(String(error?.message ?? ""))) {
          throw error;
        }
        await locator.evaluate((element) => element.click());
      }
      return {selector: pattern, name};
    }
  }
  return null;
};

const publishGate = ({mode, confirm}) => {
  if (mode !== "publish") return {allowed: false, reason: "draft mode"};
  if (process.env.DOUYIN_ALLOW_PUBLISH !== "1") {
    return {
      allowed: false,
      reason: "发布开关未开启：设置环境变量 DOUYIN_ALLOW_PUBLISH=1 后重启 MCP 服务。",
    };
  }
  if (confirm !== "PUBLISH") {
    return {allowed: false, reason: '确认真实发布需要 confirm 参数精确等于 "PUBLISH"。'};
  }
  return {allowed: true, reason: null};
};

export const publishVideo = async ({
  videoPath,
  title,
  description,
  mode = "draft",
  confirm = null,
  headless = false,
}) => {
  const video = resolvePath(videoPath);
  if (path.extname(video).toLowerCase() !== ".mp4") {
    throw new Error("只接受 mp4");
  }
  if (fs.statSync(video).size === 0) throw new Error("视频是空文件");
  if ([...title].length < 2 || [...title].length > 30) {
    throw new Error("抖音标题需要 2–30 字");
  }
  if ([...description].length > 1000) throw new Error("抖音简介过长");
  const gate = mode === "publish" ? publishGate({mode, confirm}) : {allowed: true};
  if (mode === "publish" && !gate.allowed) {
    return {
      status: "publish_blocked",
      mode,
      title,
      url: null,
      steps: [],
      warnings: [gate.reason],
      outcome: null,
      screenshot: null,
      pageText: null,
    };
  }

  const selectors = loadSelectors();
  const page = await getPage({headless});
  await ensureLoggedIn(page);
  await goto(page, PUBLISH_URL);
  await page.waitForTimeout(2500);
  if ((await loginState(page)) === "logged_out") {
    throw new Error("打开发布页后被重定向到登录页；请先扫码登录");
  }

  const steps = [];
  const input = await pickVideoInput(page, selectors);
  if (!input) {
    const shot = await screenshot(page, "upload-input-missing", {fullPage: true});
    throw new Error(`未找到视频上传控件；截图：${shot.relative}`);
  }
  const transferViaCdp = fs.statSync(video).size > 50 * 1024 * 1024;
  if (transferViaCdp) {
    await setVideoFileViaCdp(page, video);
  } else {
    await input.setInputFiles(video);
  }
  steps.push({
    step: "select_video",
    file: video,
    method: transferViaCdp ? "cdp" : "playwright",
  });

  const upload = await waitForUpload(
    page,
    Math.min(1800000, Math.max(180000, fs.statSync(video).size / 250)),
  );
  steps.push({step: "upload", result: upload});
  await page.waitForTimeout(1500);

  const titleResult = await fillField(page, selectors, "title", title);
  steps.push({step: "title", ...titleResult});
  const descResult = description
    ? await fillField(page, selectors, "description", description)
    : {applied: true, reason: "empty description"};
  steps.push({step: "description", ...descResult});
  if (!titleResult.applied) {
    const shot = await screenshot(page, "title-missing", {fullPage: true});
    throw new Error(
      `未找到抖音标题输入框；运行 douyin_probe_publish_page 获取控件。截图：${shot.relative}`,
    );
  }

  const warnings = [];
  if (description && !descResult.applied) warnings.push("未找到简介编辑器，简介未写入");

  let status = "staged";
  let outcome = null;
  if (mode === "draft") {
    const clicked = await clickButton(page, selectors.draft);
    if (!clicked) {
      warnings.push("未找到「存为草稿」按钮；视频已上传但未保存");
    } else {
      await page.waitForTimeout(3000);
      const text = await bodyText(page);
      status = /草稿|保存成功/.test(text) ? "draft_saved" : "draft_clicked";
      outcome = text.match(/.{0,20}(草稿|保存成功).{0,20}/)?.[0] ?? null;
    }
  } else {
    const clicked = await clickButton(page, selectors.publish);
    if (!clicked) {
      status = "publish_button_missing";
      warnings.push("未找到发布按钮；表单已填好，可人工点击");
    } else {
      await page.waitForTimeout(6000);
      const text = await bodyText(page);
      status = /发布成功|审核中|已发布/.test(text) ? "published" : "publish_unknown";
      outcome = text.match(/.{0,30}(发布成功|审核中|已发布).{0,30}/)?.[0] ?? null;
    }
  }

  const shot = await screenshot(page, `publish-${status}`, {
    fullPage: status !== "published",
  });
  return {
    status,
    mode,
    title,
    url: page.url(),
    steps,
    warnings,
    outcome,
    screenshot: shot.relative,
    pageText: (await bodyText(page, 800)).slice(0, 800),
    note: "未在抖音真实登录态验证；首次使用先 probe 并校准 work/mcp/douyin-selectors.json",
  };
};

export const listWorks = async ({limit = 20, headless = false}) => {
  const page = await getPage({headless});
  await ensureLoggedIn(page);
  await goto(page, MANAGE_URL);
  await page.waitForTimeout(3500);
  const rows = await page
    .locator("[class*='content-item'], [class*='video-card'], table tbody tr")
    .allInnerTexts()
    .catch(() => []);
  const items = rows
    .map(compact)
    .filter((row) => row.length > 8 && row.length < 600)
    .slice(0, limit);
  const shot = await screenshot(page, "douyin-work-list", {fullPage: true});
  return {
    count: items.length,
    items,
    screenshot: shot.relative,
    url: page.url(),
    note: items.length ? "按页面文本抓取，字段顺序以截图为准" : "未解析到列表行；可能页面结构变化或账号没有作品",
  };
};

export const probePublishPage = async ({headless = false}) => {
  const page = await getPage({headless});
  await ensureLoggedIn(page);
  await goto(page, PUBLISH_URL);
  await page.waitForTimeout(4000);
  const controls = await page
    .$$eval(
      'input, textarea, [contenteditable="true"], button, [role="button"]',
      (elements) =>
        elements.slice(0, 120).map((element) => ({
          tag: element.tagName.toLowerCase(),
          type: element.getAttribute("type"),
          name: element.getAttribute("name"),
          placeholder: element.getAttribute("placeholder"),
          ariaLabel: element.getAttribute("aria-label"),
          maxlength: element.getAttribute("maxlength"),
          accept: element.getAttribute("accept"),
          text: (element.innerText || element.value || "").trim().slice(0, 60),
          className: String(element.className || "").slice(0, 80),
          visible: Boolean(element.getClientRects().length),
        })),
    )
    .catch(() => []);
  const shot = await screenshot(page, "douyin-publish-probe", {fullPage: true});
  return {
    url: page.url(),
    controls: controls.filter((item) => item.visible || item.tag === "input"),
    pageText: (await bodyText(page, 1200)).slice(0, 1200),
    screenshot: shot.relative,
    selectorsFile: "work/mcp/douyin-selectors.json",
    note: "首次登录后必须校准选择器；默认选择器来自公开适配器参考，未在本账号验证。",
  };
};
