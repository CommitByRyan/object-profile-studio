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
} from "./toutiao-session.mjs";

const DEFAULT_SELECTORS = {
  videoInput: [
    'input[type="file"][accept*="video"]',
    'input[type="file"][accept*="mp4"]',
    'input[type="file"]',
  ],
  title: [
    'input[placeholder*="1～30"]',
    'input[placeholder*="0～30"]',
    'input[placeholder*="30 个字符"]',
    'input[placeholder*="个字符"]',
    'input.xigua-input.show-limit',
    'textarea[placeholder*="标题"]',
    'input[placeholder*="标题"]',
    'textarea[maxlength="30"]',
    'textarea[maxlength="50"]',
    '[contenteditable="true"][data-placeholder*="标题"]',
  ],
  description: [
    'textarea.byte-textarea.abstract',
    'textarea.abstract',
    'textarea[placeholder*="简介"]',
    'textarea[placeholder*="描述"]',
    'textarea[placeholder*="正文"]',
    '[contenteditable="true"][data-placeholder*="简介"]',
    '[contenteditable="true"][data-placeholder*="描述"]',
  ],
  tags: [
    'input.arco-input-tag-input',
    '.tag-select-wrapper input',
    'input[placeholder*="标签"]',
    'input[placeholder*="话题"]',
    '[contenteditable="true"][data-placeholder*="标签"]',
    '[contenteditable="true"][data-placeholder*="话题"]',
  ],
  coverButton: ["text=上传封面", "text=更换封面", "text=编辑封面"],
  coverInput: [
    '.m-xigua-dialog input[type="file"][accept*="image"]',
    '[role="dialog"] input[type="file"][accept*="image"]',
    'input[type="file"][accept*="image"]',
  ],
  draft: ["text=保存草稿", "text=存草稿"],
};

const SELECTOR_FILE = path.join(REPO_ROOT, "work/mcp/selectors.json");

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

const first = async (page, selectors, {state = "visible", timeout = 3000} = {}) => {
  if (!Array.isArray(selectors) || selectors.length === 0) return null;
  const deadline = Date.now() + timeout;
  while (true) {
    for (const selector of selectors) {
      const locator = page.locator(selector).first();
      try {
        if ((await locator.count()) === 0) continue;
        if (state === "attached" || (await locator.isVisible())) {
          return {locator, selector};
        }
      } catch {
        // Try the next selector.
      }
    }
    if (Date.now() >= deadline) return null;
    await page.waitForTimeout(250);
  }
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
    const text = await bodyText(page, 30000);
    if (/上传失败|上传出错|解析失败|视频格式不支持|上传异常/.test(text)) {
      const detail =
        text.match(/.{0,30}(上传失败|上传出错|解析失败|视频格式不支持|上传异常).{0,40}/)?.[0] ??
        "页面出现上传失败";
      throw new Error(`视频上传失败：${detail}`);
    }
    const progress = text.match(/(\d{1,3}(?:\.\d+)?)%/);
    if (progress) last = `${progress[1]}%`;
    if (/上传成功|上传完成|重新上传/.test(text) && !/上传中|正在上传/.test(text)) {
      return "完成";
    }
    await page.waitForTimeout(2500);
  }
  throw new Error(`等待视频上传超时（最后进度 ${last || "未知"}）`);
};

const fillField = async (page, selectors, name, value, {timeout = 12000} = {}) => {
  const candidates = selectors[name];
  if (!Array.isArray(candidates)) {
    return {applied: false, selector: null, reason: `missing selector: ${name}`};
  }
  if (value === undefined || value === null || value === "") {
    return {applied: false, selector: null, skipped: true, reason: "空内容，跳过"};
  }
  const found = await first(page, candidates, {timeout});
  if (!found) return {applied: false, selector: null, reason: "未找到输入框"};
  await found.locator.scrollIntoViewIfNeeded().catch(() => {});
  await found.locator.click({timeout: 5000}).catch(() => {});
  await found.locator.fill(value, {timeout: 10000});
  let actual = await found.locator.inputValue().catch(() => null);
  if (actual !== null && actual !== value) {
    await found.locator.click({timeout: 5000}).catch(() => {});
    await found.locator.press("Control+A").catch(() => {});
    await found.locator.pressSequentially(value, {delay: 10}).catch(() => {});
    await page.waitForTimeout(200);
    actual = await found.locator.inputValue().catch(() => actual);
  }
  const applied = actual === null || actual === value;
  return {
    applied,
    selector: found.selector,
    actual: actual ?? undefined,
    reason: applied ? null : "输入框内容与目标不一致",
  };
};

const normalizeTags = (tags) =>
  [
    ...new Set(
      (Array.isArray(tags) ? tags : [])
        .map((tag) => String(tag).trim().replace(/^#+/, ""))
        .filter(Boolean),
    ),
  ];

const applyTags = async (page, selectors, tags) => {
  const normalized = normalizeTags(tags);
  if (!normalized.length) {
    return {applied: false, skipped: true, reason: "没有标签", tags: []};
  }
  const found = await first(page, selectors.tags, {timeout: 5000});
  if (!found) {
    return {
      applied: false,
      reason: "当前页面没有话题输入框（竖版视频不支持话题）",
      tags: [],
    };
  }
  const applied = [];
  for (const tag of normalized) {
    try {
      await found.locator.scrollIntoViewIfNeeded().catch(() => {});
      await found.locator.click();
      await found.locator.fill(tag);
      await page.waitForTimeout(300);
      await found.locator.press("Enter");
      await page.waitForTimeout(450);
      const remaining = await found.locator.inputValue().catch(() => "");
      if (remaining.trim()) {
        await found.locator.press("Enter").catch(() => {});
        await page.waitForTimeout(350);
      }
      applied.push(tag);
    } catch {
      break;
    }
  }
  const containerText = await found.locator
    .evaluate((element) => {
      const wrapper =
        element.closest(".tag-select-wrapper") ??
        element.parentElement?.parentElement?.parentElement;
      return wrapper?.innerText ?? "";
    })
    .catch(() => "");
  const missing = normalized.filter((tag) => !containerText.includes(tag));
  return {
    applied: missing.length === 0,
    reason: missing.length
      ? `未能确认话题：${missing.join("、")}（已写入 ${applied.length}/${normalized.length}）`
      : null,
    tags: normalized.filter((tag) => !missing.includes(tag)),
    requested: normalized,
  };
};

const DIALOG_SELECTOR =
  '.m-xigua-dialog:visible, .byte-modal:visible, [role="dialog"]:visible';
const visibleDialogs = (page) => page.locator(DIALOG_SELECTOR);

const clickElement = async (locator, {timeout = 8000} = {}) => {
  try {
    await locator.click({timeout});
  } catch (error) {
    const message = String(error?.message ?? "");
    if (!/outside of the viewport|Timeout/i.test(message)) throw error;
    await locator.evaluate((element) => element.click());
  }
};

const confirmVisibleDialog = async (page) => {
  const dialogs = visibleDialogs(page);
  const count = await dialogs.count().catch(() => 0);
  for (let index = count - 1; index >= 0; index -= 1) {
    const dialog = dialogs.nth(index);
    const button = dialog
      .getByRole("button", {name: /^(确认发布|继续发布|确定|确认)$/})
      .last();
    const exists = await button.count().catch(() => 0);
    if (!exists) continue;
    if (!(await button.isVisible().catch(() => false))) continue;
    if (await button.isDisabled().catch(() => false)) continue;
    await clickElement(button);
    return true;
  }
  return false;
};

const applyCover = async (page, selectors, coverPath) => {
  if (!coverPath) return {applied: false, skipped: true, reason: "未提供封面"};
  const button = await first(page, selectors.coverButton, {timeout: 8000});
  if (!button) return {applied: false, reason: "未找到「上传封面/更换封面」入口"};
  await button.locator.scrollIntoViewIfNeeded().catch(() => {});
  await button.locator.click({timeout: 8000});
  await page.waitForTimeout(800);

  let deadline = Date.now() + 8000;
  while ((await visibleDialogs(page).count().catch(() => 0)) === 0 && Date.now() < deadline) {
    await page.waitForTimeout(300);
  }
  if ((await visibleDialogs(page).count().catch(() => 0)) === 0) {
    return {applied: false, reason: "点击封面入口后未出现弹窗"};
  }

  const dialog = visibleDialogs(page).last();
  const localTab = dialog.getByText("本地上传", {exact: true}).first();
  if (
    (await localTab.count().catch(() => 0)) > 0 &&
    (await localTab.isVisible().catch(() => false))
  ) {
    await localTab.click({timeout: 5000}).catch(() => {});
    await page.waitForTimeout(800);
  }

  const fileInput = dialog.locator('input[type="file"][accept*="image"]').first();
  deadline = Date.now() + 6000;
  while ((await fileInput.count().catch(() => 0)) === 0 && Date.now() < deadline) {
    await page.waitForTimeout(250);
  }
  if ((await fileInput.count().catch(() => 0)) === 0) {
    return {applied: false, reason: "封面弹窗内未出现图片文件选择器"};
  }
  await fileInput.setInputFiles(coverPath);

  deadline = Date.now() + 30000;
  let editorReady = false;
  while (Date.now() < deadline) {
    const text = await dialog.innerText().catch(() => "");
    const okButton = dialog.getByRole("button", {name: /^确定$/}).last();
    const hasOk =
      (await okButton.count().catch(() => 0)) > 0 &&
      (await okButton.isVisible().catch(() => false));
    if (/封面编辑/.test(text) || hasOk) {
      editorReady = true;
      break;
    }
    if (/上传失败|格式不支持|图片过大/.test(text)) {
      return {applied: false, reason: "封面上传失败：页面提示错误"};
    }
    await page.waitForTimeout(400);
  }
  if (!editorReady) return {applied: false, reason: "封面上传后未进入封面编辑弹窗"};

  const crop = dialog.getByText("完成裁剪", {exact: true}).first();
  let cropClicked = false;
  if (
    (await crop.count().catch(() => 0)) > 0 &&
    (await crop.isVisible().catch(() => false))
  ) {
    await crop.click({timeout: 5000}).catch(() => {});
    cropClicked = true;
    await page.waitForTimeout(1000);
  }

  const okButton = dialog.getByRole("button", {name: /^确定$/}).last();
  deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    if (
      (await okButton.count().catch(() => 0)) > 0 &&
      !(await okButton.isDisabled().catch(() => true))
    ) {
      break;
    }
    await page.waitForTimeout(250);
  }
  if (
    (await okButton.count().catch(() => 0)) === 0 ||
    (await okButton.isDisabled().catch(() => true))
  ) {
    return {
      applied: false,
      cropClicked,
      reason: cropClicked ? "裁剪后「确定」仍不可用" : "封面编辑弹窗的「确定」不可用",
    };
  }
  await clickElement(okButton);
  await page.waitForTimeout(1000);

  let confirmations = 0;
  while (confirmations < 4) {
    const confirmDialog = page
      .locator(DIALOG_SELECTOR)
      .filter({hasText: /完成后无法继续编辑|是否确定完成|确认完成/})
      .last();
    if ((await confirmDialog.count().catch(() => 0)) === 0) break;
    const confirmButton = confirmDialog
      .getByRole("button", {name: /^(确定|确认)$/})
      .last();
    if (
      (await confirmButton.count().catch(() => 0)) === 0 ||
      (await confirmButton.isDisabled().catch(() => true))
    ) {
      break;
    }
    await clickElement(confirmButton);
    confirmations += 1;
    await page.waitForTimeout(1200);
  }

  deadline = Date.now() + 8000;
  while ((await visibleDialogs(page).count().catch(() => 0)) > 0 && Date.now() < deadline) {
    await page.waitForTimeout(300);
  }
  const remainingDialogs = await visibleDialogs(page).count().catch(() => 0);
  const text = await bodyText(page);
  const previewVisible =
    (await page
      .locator('img[src^="blob:"]')
      .evaluateAll((images) => images.some((image) => image.getClientRects().length > 0))
      .catch(() => false)) || /更换封面|编辑封面/.test(text);
  return {
    applied: remainingDialogs === 0,
    selector: button.selector,
    cropClicked,
    confirmations,
    previewVisible,
    reason: remainingDialogs === 0 ? null : `封面弹窗未完全关闭（剩余 ${remainingDialogs} 个）`,
  };
};

const setCheckboxByValue = async (page, {value, label}, desired) => {
  if (typeof desired !== "boolean") {
    return {applied: false, skipped: true, reason: "未指定是否勾选"};
  }
  const input = page.locator(`input[type="checkbox"][value="${value}"]`).first();
  const hasInput = (await input.count().catch(() => 0)) > 0;
  const labelLocator = page
    .locator("label")
    .filter({hasText: new RegExp(`^${label}$`)})
    .first();
  const hasLabel = (await labelLocator.count().catch(() => 0)) > 0;
  if (!hasInput && !hasLabel) {
    return {applied: false, label, reason: `未找到「${label}」选项`};
  }
  if (!hasInput) {
    await labelLocator.click({timeout: 5000}).catch(() => {});
    return {applied: true, label, checked: desired, changed: true, reason: null};
  }
  let checked = await input.isChecked().catch(() => false);
  if (checked === desired) {
    return {applied: true, label, checked, changed: false, reason: null};
  }
  const targetLabel = page
    .locator("label")
    .filter({has: page.locator(`input[type="checkbox"][value="${value}"]`)})
    .first();
  if ((await targetLabel.count().catch(() => 0)) > 0) {
    await targetLabel.click({timeout: 5000}).catch(() => {});
  } else {
    await labelLocator.click({timeout: 5000}).catch(() => {});
  }
  await page.waitForTimeout(450);
  checked = await input.isChecked().catch(() => false);
  if (checked !== desired) {
    if (desired) await input.check({force: true}).catch(() => {});
    else await input.uncheck({force: true}).catch(() => {});
    await page.waitForTimeout(350);
    checked = await input.isChecked().catch(() => false);
  }
  return {
    applied: checked === desired,
    label,
    checked,
    changed: true,
    reason:
      checked === desired
        ? null
        : `无法将「${label}」${desired ? "设为勾选" : "取消勾选"}`,
  };
};

const VISIBILITY_OPTIONS = {
  public: {value: "0", label: "公开"},
  fans: {value: "2", label: "粉丝可见"},
  private: {value: "1", label: "仅我可见"},
};

const setVisibility = async (page, visibility) => {
  const option = VISIBILITY_OPTIONS[visibility];
  if (!option) return {applied: false, reason: `不支持的可见性：${visibility}`};
  const input = page.locator(`input[type="radio"][value="${option.value}"]`).first();
  if ((await input.count().catch(() => 0)) === 0) {
    return {applied: false, reason: `未找到「${option.label}」可见性选项`};
  }
  let checked = await input.isChecked().catch(() => false);
  if (!checked) {
    const label = page
      .locator("label")
      .filter({has: page.locator(`input[type="radio"][value="${option.value}"]`)})
      .first();
    if ((await label.count().catch(() => 0)) > 0) {
      await label.click({timeout: 5000}).catch(() => {});
    }
    await page.waitForTimeout(400);
    checked = await input.isChecked().catch(() => false);
    if (!checked) {
      await input.check({force: true}).catch(() => {});
      await page.waitForTimeout(300);
      checked = await input.isChecked().catch(() => false);
    }
  }
  return {
    applied: checked,
    visibility,
    label: option.label,
    value: option.value,
    checked,
    reason: checked ? null : `无法选择可见性「${option.label}」`,
  };
};

const clickButton = async (page, patterns) => {
  for (const pattern of patterns) {
    const locator = page.getByRole("button", {name: pattern}).first();
    const count = await locator.count().catch(() => 0);
    if (count && (await locator.isVisible().catch(() => false))) {
      await locator.click({timeout: 8000});
      return pattern.toString();
    }
  }
  return null;
};

const publishGate = ({mode, confirm}) => {
  if (mode !== "publish") return {allowed: false, reason: "draft mode"};
  if (process.env.TOUTIAO_ALLOW_PUBLISH !== "1") {
    return {
      allowed: false,
      reason:
        "发布开关未开启：设置环境变量 TOUTIAO_ALLOW_PUBLISH=1 后重启 MCP 服务。",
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
  description = "",
  tags = [],
  coverPath = null,
  mode = "draft",
  confirm = null,
  headless = false,
  aiGenerated = true,
  visibility = "public",
}) => {
  const video = resolvePath(videoPath);
  if (path.extname(video).toLowerCase() !== ".mp4") {
    throw new Error("只接受 mp4；头条视频要求 Content-Type: video/mp4");
  }
  if (fs.statSync(video).size === 0) throw new Error("视频是空文件");

  const titleValue = String(title ?? "").trim();
  const titleLength = [...titleValue].length;
  if (titleLength < 1 || titleLength > 30) {
    throw new Error(`标题需要 1–30 字（当前 ${titleLength} 字）`);
  }
  const descriptionValue = String(description ?? "").trim();
  if ([...descriptionValue].length > 400) {
    throw new Error("视频简介上限 400 字");
  }
  if (!VISIBILITY_OPTIONS[visibility]) {
    throw new Error(`不支持的可见性：${visibility}`);
  }

  const cover = coverPath ? resolvePath(coverPath) : null;
  if (cover) {
    if (!/\.(jpe?g|png|webp)$/i.test(cover)) {
      throw new Error("封面只接受 jpg/jpeg/png/webp");
    }
    if (fs.statSync(cover).size > 20 * 1024 * 1024) {
      throw new Error("封面超过 20MB，头条要求大小不超过 20M");
    }
  }

  const gate = mode === "publish" ? publishGate({mode, confirm}) : {allowed: true};
  if (mode === "publish" && !gate.allowed) {
    return {
      status: "publish_blocked",
      mode,
      title: titleValue,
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
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await goto(page, PUBLISH_URL);
    await page.waitForTimeout(2500);
    if (/upload-video/.test(page.url())) break;
    await page.waitForTimeout(1500);
  }
  if ((await loginState(page)) === "logged_out") {
    throw new Error("打开发布页后被重定向到登录页；请先扫码登录");
  }

  const steps = [];
  const warnings = [];
  let input = null;
  const inputDeadline = Date.now() + 10000;
  while (!input && Date.now() < inputDeadline) {
    input = await pickVideoInput(page, selectors);
    if (!input) await page.waitForTimeout(500);
  }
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

  const formReady = await first(page, selectors.title, {timeout: 20000});
  if (!formReady) {
    const shot = await screenshot(page, "form-fields-missing", {fullPage: true});
    throw new Error(
      `视频上传后未找到标题输入框；运行 toutiao_probe_publish_page 获取最新控件，` +
        `或写入 work/mcp/selectors.json。截图：${shot.relative}`,
    );
  }

  const titleResult = await fillField(page, selectors, "title", titleValue, {
    timeout: 8000,
  });
  steps.push({step: "title", ...titleResult});
  if (!titleResult.applied) {
    const shot = await screenshot(page, "form-fields-missing", {fullPage: true});
    throw new Error(
      `标题未写入（${titleResult.reason ?? "未知原因"}）；` +
        `截图：${shot.relative}`,
    );
  }

  const descriptionResult = descriptionValue
    ? await fillField(page, selectors, "description", descriptionValue, {timeout: 4000})
    : {applied: false, skipped: true, reason: "未提供简介"};
  steps.push({step: "description", ...descriptionResult});
  if (descriptionValue && !descriptionResult.applied) {
    warnings.push(`视频简介未填写：${descriptionResult.reason ?? "未知原因"}`);
  }

  const tagResult = await applyTags(page, selectors, tags);
  steps.push({step: "tags", ...tagResult});
  if (tagResult.requested?.length && !tagResult.applied) {
    warnings.push(tagResult.reason ?? "话题未完全写入");
  }

  const coverResult = await applyCover(page, selectors, cover);
  steps.push({step: "cover", ...coverResult});
  if (cover && !coverResult.applied) {
    warnings.push(coverResult.reason ?? "封面未应用");
  }

  const aiResult = await setCheckboxByValue(
    page,
    {value: "3", label: "AI生成"},
    Boolean(aiGenerated),
  );
  steps.push({step: "ai_declaration", ...aiResult});
  if (!aiResult.applied) {
    warnings.push(aiResult.reason ?? "未能确认「AI生成」声明");
  }

  const visibilityResult = await setVisibility(page, visibility);
  steps.push({step: "visibility", ...visibilityResult});
  if (!visibilityResult.applied) {
    warnings.push(visibilityResult.reason ?? "未能选择可见性");
  }

  const preflightBlockers = [];
  if (mode === "publish") {
    if (cover && !coverResult.applied) {
      preflightBlockers.push(`封面未完成：${coverResult.reason ?? "未知原因"}`);
    }
    if (aiGenerated && !aiResult.applied) {
      preflightBlockers.push(
        `AI 生成声明未勾选：${aiResult.reason ?? "未知原因"}`,
      );
    }
    if (!visibilityResult.applied) {
      preflightBlockers.push(
        `可见性未设置：${visibilityResult.reason ?? "未知原因"}`,
      );
    }
  }
  if (preflightBlockers.length) {
    const shot = await screenshot(page, "publish-preflight-blocked", {fullPage: true});
    return {
      status: "publish_blocked_by_form",
      mode,
      title: titleValue,
      url: page.url(),
      steps,
      warnings: [...warnings, ...preflightBlockers],
      outcome: "表单未达到发布条件，未点击「发布」",
      screenshot: shot.relative,
      pageText: (await bodyText(page, 800)).slice(0, 800),
    };
  }

  let status = "staged";
  let outcome = null;
  if (mode === "draft") {
    const beforeUrl = page.url();
    let draftClicked = await clickButton(page, [/^保存草稿$/, /^存草稿$/]);
    if (!draftClicked) {
      const fallback = await first(page, selectors.draft, {timeout: 4000});
      if (fallback) {
        await clickElement(fallback.locator);
        draftClicked = fallback.selector;
      }
    }
    if (!draftClicked) {
      status = "draft_button_missing";
      warnings.push("未找到「保存草稿」按钮；视频已上传但未保存");
    } else {
      await page.waitForTimeout(1200);
      let confirmations = 0;
      while (
        (await visibleDialogs(page).count().catch(() => 0)) > 0 &&
        confirmations < 2
      ) {
        if (!(await confirmVisibleDialog(page))) break;
        confirmations += 1;
        await page.waitForTimeout(1000);
      }
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline) {
        const text = await bodyText(page, 30000);
        const match = text.match(
          /.{0,30}(保存成功|草稿保存成功|已存为草稿|已保存为草稿|保存草稿成功).{0,30}/,
        );
        if (match) {
          outcome = match[0];
          break;
        }
        if (page.url() !== beforeUrl && !/upload-video/.test(page.url())) {
          outcome = `页面已跳转到 ${page.url()}`;
          break;
        }
        await page.waitForTimeout(500);
      }
      if (outcome) {
        status = "draft_saved";
      } else {
        status = "draft_unknown";
        warnings.push(
          "已点击「存草稿」，但未捕获到保存成功提示；请到草稿箱人工确认",
        );
      }
    }
  } else {
    const beforeUrl = page.url();
    const beforeText = await bodyText(page, 30000);
    const publishButton = page
      .getByRole("button", {name: /^(发布|立即发布|发布作品|发布视频)$/})
      .first();
    if (
      (await publishButton.count().catch(() => 0)) === 0 ||
      !(await publishButton.isVisible().catch(() => false))
    ) {
      status = "publish_button_missing";
      warnings.push("未找到发布按钮；表单已填好，可人工点击");
    } else if (await publishButton.isDisabled().catch(() => false)) {
      status = "publish_button_disabled";
      warnings.push("发布按钮不可用；请检查页面表单错误提示");
    } else {
      await clickElement(publishButton);
      await page.waitForTimeout(1200);
      let confirmations = 0;
      while (
        (await visibleDialogs(page).count().catch(() => 0)) > 0 &&
        confirmations < 3
      ) {
        const clicked = await confirmVisibleDialog(page);
        if (!clicked) break;
        confirmations += 1;
        await page.waitForTimeout(1000);
      }
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        const text = await bodyText(page, 30000);
        const url = page.url();
        const success = text.match(
          /.{0,30}(发布成功|发布完成|已发布成功|已提交审核|审核中).{0,30}/,
        );
        if (success && (!beforeText.includes(success[1]) || url !== beforeUrl)) {
          status = "published";
          outcome = success[0];
          break;
        }
        if (
          url !== beforeUrl &&
          /content-manage|success|publish/i.test(url) &&
          !/upload-video/.test(url)
        ) {
          status = "published";
          outcome = "页面已跳转到作品管理或结果页，疑似发布成功";
          break;
        }
        const error = text.match(
          /.{0,30}(发布失败|请选择.{0,30}|请填写.{0,30}|不能为空|无法发布).{0,40}/,
        );
        if (error && !beforeText.includes(error[1])) {
          status = "publish_failed";
          outcome = error[0];
          break;
        }
        await page.waitForTimeout(700);
      }
      if (status === "staged") {
        status = "publish_unknown";
        warnings.push(
          "已点击「发布」，但未收到明确成功/失败信号；请到作品管理页人工确认",
        );
      }
    }
  }

  const shot = await screenshot(page, `publish-${status}`, {
    fullPage: status !== "published",
  });
  return {
    status,
    mode,
    title: titleValue,
    url: page.url(),
    steps,
    warnings,
    outcome,
    aiGenerated: aiResult,
    visibility: visibilityResult,
    cover: coverResult,
    tags: tagResult,
    screenshot: shot.relative,
    pageText: (await bodyText(page, 800)).slice(0, 800),
  };
};

export const listWorks = async ({limit = 20, headless = false}) => {
  const page = await getPage({headless});
  await ensureLoggedIn(page);
  await goto(page, MANAGE_URL);
  await page.waitForTimeout(3500);
  const rows = await page
    .locator("table tbody tr, [class*='content-card'], [class*='video-item']")
    .allInnerTexts()
    .catch(() => []);
  const items = rows
    .map(compact)
    .filter((row) => row.length > 8 && row.length < 600)
    .slice(0, limit);
  const shot = await screenshot(page, "work-list", {fullPage: true});
  return {
    count: items.length,
    items,
    screenshot: shot.relative,
    url: page.url(),
    note: items.length
      ? "列表按页面文本抓取，字段顺序以截图为准"
      : "未解析到列表行；可能页面结构变化或账号没有作品",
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
  const shot = await screenshot(page, "publish-probe", {fullPage: true});
  return {
    url: page.url(),
    controls: controls.filter((item) => item.visible || item.tag === "input"),
    pageText: (await bodyText(page, 1200)).slice(0, 1200),
    screenshot: shot.relative,
    selectorsFile: "work/mcp/selectors.json",
  };
};
