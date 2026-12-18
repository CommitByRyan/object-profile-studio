import {
  PROFILE_URL,
  bodyText,
  ensureLoggedIn,
  getPage,
  goto,
  screenshot,
} from "./toutiao-session.mjs";

export const BIO_LIMIT = 70;

const compact = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

const normalizeBio = (value) =>
  String(value ?? "")
    .replace(/\r\n/g, "\n")
    .trim();

const normalizeForCompare = (value) => compact(value);

const findBlock = (page, label) =>
  page
    .locator(".block-item")
    .filter({has: page.locator(".label", {hasText: new RegExp(`^${label}$`)})})
    .first();

const waitForProfile = async (page, timeoutMs = 12000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const count = await page.locator(".block-item .label").count().catch(() => 0);
    if (count > 0) return true;
    await page.waitForTimeout(500);
  }
  return false;
};

const readProfile = async (page) => {
  const usernameBlock = findBlock(page, "用户名");
  const bioBlock = findBlock(page, "用户简介");
  const username = (await usernameBlock.locator(".content > div").first().innerText().catch(() => "")).trim();
  const bio = (await bioBlock.locator(".desc-container-wrapper").innerText().catch(() => "")).trim();
  const bioBlockText = await bioBlock.innerText().catch(() => "");
  return {
    username,
    bio,
    bioStatus: /审核中/.test(bioBlockText) ? "审核中" : null,
  };
};

const validateBio = (bio) => {
  if (!bio) throw new Error("简介不能为空");
  if (bio.length > BIO_LIMIT) {
    throw new Error(`简介上限 ${BIO_LIMIT} 字（当前 ${bio.length} 字）`);
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(bio)) {
    throw new Error("简介包含不可见控制字符");
  }
};

const bioWarnings = (bio) => {
  const warnings = [];
  if (/(微信|微博|QQ|手机号|联系电话|https?:\/\/)/i.test(bio)) {
    warnings.push("平台要求简介不得添加联系方式或外链，保存时可能审核不通过");
  }
  return warnings;
};

const closeDescModal = async (page) => {
  const modal = page.locator(".desc-edit-modal:visible").first();
  if (!(await modal.count().catch(() => 0))) return;
  const cancel = modal.locator("button:visible").filter({hasText: /^取消$/}).first();
  if (await cancel.count().catch(() => 0)) {
    await cancel.click({timeout: 3000}).catch(() => {});
  }
};

export const getProfile = async ({headless = false} = {}) => {
  const page = await getPage({headless});
  await ensureLoggedIn(page);
  await goto(page, PROFILE_URL);
  if (!(await waitForProfile(page))) {
    throw new Error("账号资料页未加载出资料项；页面可能改版或登录状态失效");
  }
  const profile = await readProfile(page);
  const shot = await screenshot(page, "profile");
  return {
    status: "ok",
    url: page.url(),
    username: profile.username,
    bio: profile.bio,
    bioStatus: profile.bioStatus,
    bioLimit: BIO_LIMIT,
    screenshot: shot.relative,
    note: "简介修改可能进入平台审核；以账号后台和公开主页显示为准",
  };
};

export const updateBio = async ({bio, confirm = null, headless = false}) => {
  const proposedBio = normalizeBio(bio);
  validateBio(proposedBio);
  if (confirm !== "UPDATE") {
    return {
      status: "update_blocked",
      reason: '写入简介需要显式确认：confirm 参数必须精确等于 "UPDATE"。',
      proposedBio,
      bioLimit: BIO_LIMIT,
      steps: [],
    };
  }

  const warnings = bioWarnings(proposedBio);
  const page = await getPage({headless});
  await ensureLoggedIn(page);
  await goto(page, PROFILE_URL);
  if (!(await waitForProfile(page))) {
    throw new Error("账号资料页未加载出资料项；页面可能改版或登录状态失效");
  }

  const before = await readProfile(page);
  if (normalizeForCompare(before.bio) === normalizeForCompare(proposedBio)) {
    return {
      status: "unchanged",
      previousBio: before.bio,
      bio: before.bio,
      bioStatus: before.bioStatus,
      username: before.username,
      warnings,
      steps: [],
      url: page.url(),
      note: "简介与当前内容一致，未打开保存流程",
    };
  }

  const bioBlock = findBlock(page, "用户简介");
  await bioBlock.locator("button.edit-button").click({timeout: 8000});
  const modal = page.locator(".desc-edit-modal:visible").first();
  await modal.waitFor({state: "visible", timeout: 8000});
  const textarea = modal.locator("textarea").first();
  await textarea.fill(proposedBio, {timeout: 8000});

  const save = modal.locator("button:visible").filter({hasText: /^保存$/}).first();
  const modalText = compact(await modal.innerText().catch(() => ""));
  const remainingEdits =
    modalText.match(/本月还能编辑简介\s*(\d+)\s*次/)?.[1] ?? null;
  if (await save.isDisabled().catch(() => true)) {
    await closeDescModal(page);
    return {
      status: "update_blocked",
      reason: compact(modalText).slice(0, 500) || "保存按钮不可用",
      previousBio: before.bio,
      proposedBio,
      remainingEdits,
      warnings,
      steps: [],
      url: page.url(),
    };
  }

  await save.click({timeout: 8000});
  let saved = false;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const visible = await page.locator(".desc-edit-modal:visible").count().catch(() => 0);
    if (!visible) {
      saved = true;
      break;
    }
    await page.waitForTimeout(500);
  }

  if (!saved) {
    const errorText = compact(
      await page.locator(".desc-edit-modal:visible").first().innerText().catch(() => modalText),
    );
    await closeDescModal(page);
    return {
      status: "rejected",
      reason: errorText.slice(0, 500) || "保存后弹窗未关闭",
      previousBio: before.bio,
      proposedBio,
      remainingEdits,
      warnings,
      steps: [{step: "edit", applied: true}, {step: "save", applied: false}],
      url: page.url(),
    };
  }

  await page.waitForTimeout(1500);
  const outcomeText = (await bodyText(page, 5000))
    .match(/保存成功|提交成功[^\n]*|审核中/)?.[0]
    ?.trim() ?? null;
  await goto(page, PROFILE_URL);
  if (!(await waitForProfile(page))) {
    throw new Error("保存后重新读取资料页失败");
  }
  const after = await readProfile(page);
  const shot = await screenshot(page, "profile-bio-updated");
  return {
    status: "updated",
    previousBio: before.bio,
    bio: after.bio,
    bioStatus: after.bioStatus ?? (/审核中/.test(outcomeText ?? "") ? "审核中" : null),
    username: after.username,
    remainingEdits,
    outcome: outcomeText,
    warnings,
    steps: [
      {step: "edit", applied: true},
      {step: "save", applied: true},
      {step: "verify", matched: normalizeForCompare(after.bio) === normalizeForCompare(proposedBio)},
    ],
    url: page.url(),
    screenshot: shot.relative,
    note:
      normalizeForCompare(after.bio) === normalizeForCompare(proposedBio)
        ? "页面已显示新简介；平台审核结果以账号后台为准"
        : "保存动作已完成，但重新读取未匹配新简介，请检查截图",
  };
};
