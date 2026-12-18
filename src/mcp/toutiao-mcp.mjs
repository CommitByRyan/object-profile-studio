#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {StdioServerTransport} from "@modelcontextprotocol/sdk/server/stdio.js";
import {z} from "zod";
import {
  HOME_URL,
  MANAGE_URL,
  NeedsLoginError,
  PROFILE_URL,
  PUBLISH_URL,
  REPO_ROOT,
  bodyText,
  browserInfo,
  closeBrowser,
  cdpAlive,
  getPage,
  goto,
  launchEdge,
  loginState,
  readImage,
  relPath,
  screenshot,
} from "./toutiao-session.mjs";
import {
  listWorks,
  probePublishPage,
  publishVideo,
} from "./toutiao-publish.mjs";
import {getProfile, updateBio} from "./toutiao-profile.mjs";

const HEADLESS = process.env.TOUTIAO_HEADLESS === "1";
const json = (value) => JSON.stringify(value, null, 2);
const textResult = (value) => ({
  content: [{type: "text", text: typeof value === "string" ? value : json(value)}],
});
const errorResult = (message, details = null) => ({
  content: [
    {
      type: "text",
      text: details ? `${message}\n\n${json(details)}` : message,
    },
  ],
  isError: true,
});

const sha256 = (file) =>
  new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    fs.createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });

const signoffState = (slug) => {
  const file = path.join(REPO_ROOT, "work", slug, "06-publish-signoff.json");
  if (!fs.existsSync(file)) return {signed: false, file: relPath(file)};
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    const confirm = data.confirm ?? {};
    const signed = Boolean(
      data.reviewer &&
        data.date &&
        ["angle", "facts", "tone", "cover", "title"].every((key) => confirm[key] === true),
    );
    return {signed, file: relPath(file), reviewer: data.reviewer, date: data.date};
  } catch (error) {
    return {signed: false, file: relPath(file), error: error.message};
  }
};

const loadManifest = (slug) => {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(slug) || slug.includes("..")) {
    throw new Error("slug 只能包含字母、数字、点、下划线和连字符");
  }
  const manifestPath = path.join(
    REPO_ROOT,
    "outputs/publish",
    slug,
    "manifest.json",
  );
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `找不到发布包：${relPath(manifestPath)}；先运行 pnpm publish:toutiao -- pack ${slug}`,
    );
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!manifest.packet?.video) throw new Error("manifest 里没有视频路径");
  const video = path.resolve(REPO_ROOT, manifest.packet.video);
  if (!video.startsWith(REPO_ROOT + path.sep)) {
    throw new Error("manifest 的视频路径超出仓库范围，拒绝上传");
  }
  const recorded = (manifest.files ?? []).find(
    (file) => path.resolve(REPO_ROOT, file.path) === video,
  );
  if (!recorded) throw new Error("manifest 未记录视频 sha256；重新 pack 后再发布");
  return {manifest, manifestPath, video, recorded};
};

const server = new McpServer(
  {name: "toutiao-mcp", version: "0.1.0"},
  {
    instructions:
      "今日头条个人号发布工具。没有官方发布 API，所有操作通过独立的 Edge 配置驱动网页。" +
      "默认只保存草稿；真实发布需要 TOUTIAO_ALLOW_PUBLISH=1 且 confirm=PUBLISH。" +
      "上传默认勾选「AI生成」声明并选择公开；标题 1–30 字，简介 ≤400 字。" +
      "首次使用先调用 toutiao_open_login 扫码登录。",
  },
);

server.registerTool(
  "toutiao_status",
  {
    title: "头条号连接状态",
    description:
      "检查 MCP 是否连上 Edge、专用配置目录、当前登录状态。launch=true 时会在必要时启动 Edge。",
    inputSchema: {
      launch: z.boolean().optional().default(false).describe("必要时启动 Edge"),
    },
    annotations: {readOnlyHint: true, openWorldHint: true},
  },
  async ({launch}) => {
    const version = await cdpAlive();
    if (!version && !launch) {
      return textResult({
        结论: "未连接 Edge（CDP 未启动）",
        ...browserInfo(),
        下一步: "调用 toutiao_open_login 启动并扫码，或 status 传 launch=true",
      });
    }
    try {
      const page = await getPage({headless: HEADLESS});
      await goto(page, HOME_URL);
      let state = await loginState(page);
      if (state === "unknown") {
        await page.waitForTimeout(2500);
        state = await loginState(page);
      }
      const shot = await screenshot(page, "status");
      const liveVersion = version ?? (await cdpAlive());
      return textResult({
        结论:
          state === "logged_in"
            ? "已连接，头条号已登录"
            : state === "logged_out"
              ? "已连接，但未登录"
              : "已连接，登录状态未知",
        login: state,
        url: page.url(),
        browser: liveVersion?.Browser ?? liveVersion?.["User-Agent"] ?? null,
        ...browserInfo(),
        screenshot: shot.relative,
      });
    } catch (error) {
      return errorResult(`状态检查失败：${error.message}`, browserInfo());
    }
  },
);

server.registerTool(
  "toutiao_open_login",
  {
    title: "打开头条号登录",
    description:
      "用独立 Edge 配置打开头条号后台并截图。未登录时返回二维码截图，扫码后凭证只存在该配置目录。",
    inputSchema: {},
    annotations: {readOnlyHint: true, openWorldHint: true},
  },
  async () => {
    try {
      await launchEdge({headless: HEADLESS});
      const page = await getPage({headless: HEADLESS});
      await page.bringToFront().catch(() => {});
      await goto(page, HOME_URL);
      let state = await loginState(page);
      if (state === "unknown") {
        await page.waitForTimeout(2500);
        state = await loginState(page);
      }
      const shot = await screenshot(page, "login");
      const content = [
        {
          type: "text",
          text: json({
            结论:
              state === "logged_in"
                ? "已登录，无需扫码"
                : "浏览器已打开；如显示二维码，用头条 App 扫码",
            login: state,
            url: page.url(),
            profile: browserInfo().profile,
            screenshot: shot.relative,
          }),
        },
      ];
      if (state !== "logged_in") {
        const image = readImage(shot.file);
        if (image) content.push({type: "image", ...image});
      }
      return {content};
    } catch (error) {
      return errorResult(`打开登录页失败：${error.message}`, browserInfo());
    }
  },
);

server.registerTool(
  "toutiao_probe_publish_page",
  {
    title: "探测发布页控件",
    description:
      "打开视频发布页，返回输入框/按钮的属性与截图。用于页面改版后更新 work/mcp/selectors.json。",
    inputSchema: {},
    annotations: {readOnlyHint: true, openWorldHint: true},
  },
  async () => {
    try {
      return textResult(await probePublishPage({headless: HEADLESS}));
    } catch (error) {
      return errorResult(`探测失败：${error.message}`, {
        screenshot: error.screenshotPath ? relPath(error.screenshotPath) : null,
      });
    }
  },
);

server.registerTool(
  "toutiao_publish_video",
  {
    title: "上传视频到头条号",
    description:
      "上传 mp4、填写标题/简介/话题、上传并确认封面、勾选「AI生成」声明与可见性。" +
      "默认保存草稿；mode=publish 时必须同时满足 TOUTIAO_ALLOW_PUBLISH=1 和 confirm=PUBLISH，" +
      "且封面、AI 声明、可见性均写入成功后才会点击发布。",
    inputSchema: {
      videoPath: z.string().describe("mp4 绝对路径，或相对仓库根目录"),
      title: z.string().min(1).max(30).describe("标题，1–30 字"),
      description: z.string().max(400).optional().default("").describe("视频简介，≤400 字；竖版页面可不填"),
      tags: z.array(z.string()).max(10).optional(),
      coverPath: z.string().optional().describe("封面图片路径；不填用平台默认帧"),
      mode: z.enum(["draft", "publish"]).optional().default("draft"),
      aiGenerated: z
        .boolean()
        .optional()
        .default(true)
        .describe("是否勾选平台「AI生成」作品声明；本账号默认 true"),
      visibility: z
        .enum(["public", "fans", "private"])
        .optional()
        .default("public")
        .describe("谁可以看：public=公开，fans=粉丝可见，private=仅我可见"),
      confirm: z
        .string()
        .optional()
        .describe('真实发布时必须精确填写 "PUBLISH"'),
    },
    annotations: {destructiveHint: true, openWorldHint: true},
  },
  async (args) => {
    try {
      const result = await publishVideo({
        ...args,
        description: args.description ?? "",
        tags: args.tags ?? [],
        headless: HEADLESS,
      });
      return textResult(result);
    } catch (error) {
      if (error instanceof NeedsLoginError) {
        return errorResult(error.message, {
          screenshot: error.screenshotPath ? relPath(error.screenshotPath) : null,
          下一步: "调用 toutiao_open_login 扫码登录",
        });
      }
      return errorResult(`发布流程失败：${error.message}`);
    }
  },
);

server.registerTool(
  "toutiao_publish_package",
  {
    title: "发布本地发布包",
    description:
      "读取 outputs/publish/<slug>/manifest.json，校验 sha256 后上传。发布前要求 G6 签收；" +
      "真实发布仍需 TOUTIAO_ALLOW_PUBLISH=1 与 confirm=PUBLISH。",
    inputSchema: {
      slug: z.string().min(1),
      mode: z.enum(["draft", "publish"]).optional().default("draft"),
      confirm: z.string().optional(),
    },
    annotations: {destructiveHint: true, openWorldHint: true},
  },
  async ({slug, mode, confirm}) => {
    try {
      const {manifest, video, recorded} = loadManifest(slug);
      const {packet} = manifest;
      if ((await sha256(video)) !== recorded.sha256) {
        return errorResult("视频 sha256 与 manifest 不一致；重新打包后再发布");
      }
      if (
        packet.cover &&
        !path.resolve(REPO_ROOT, packet.cover).startsWith(REPO_ROOT + path.sep)
      ) {
        return errorResult("manifest 的封面路径超出仓库范围，拒绝上传");
      }
      const signoff = signoffState(slug);
      if (mode === "publish" && !signoff.signed) {
        return errorResult(
          `G6 未签收（${signoff.file}）；先完成人工签字，再发布。`,
          {signoff},
        );
      }
      const result = await publishVideo({
        videoPath: packet.video,
        title: packet.title,
        description: packet.description ?? "",
        tags: packet.tags ?? [],
        coverPath: packet.cover,
        mode,
        confirm,
        aiGenerated: packet.aiGenerated !== false,
        visibility: packet.visibility ?? "public",
        headless: HEADLESS,
      });
      if (packet.aiDisclosure) {
        result.aiDisclosure = packet.aiDisclosure;
      }
      return textResult({...result, slug, signoff});
    } catch (error) {
      if (error instanceof NeedsLoginError) {
        return errorResult(error.message, {
          screenshot: error.screenshotPath ? relPath(error.screenshotPath) : null,
        });
      }
      return errorResult(`发布包流程失败：${error.message}`);
    }
  },
);

server.registerTool(
  "toutiao_list_works",
  {
    title: "列出头条号作品",
    description: "打开作品管理页，按页面文本抓取作品列表，并返回截图。",
    inputSchema: {
      limit: z.number().int().min(1).max(50).optional().default(20),
    },
    annotations: {readOnlyHint: true, openWorldHint: true},
  },
  async ({limit}) => {
    try {
      return textResult(await listWorks({limit, headless: HEADLESS}));
    } catch (error) {
      if (error instanceof NeedsLoginError) {
        return errorResult(error.message, {
          screenshot: error.screenshotPath ? relPath(error.screenshotPath) : null,
        });
      }
      return errorResult(`读取作品列表失败：${error.message}`);
    }
  },
);

server.registerTool(
  "toutiao_open_page",
  {
    title: "打开头条页面",
    description: "打开首页/视频发布页/作品管理页/账号资料页，返回 URL 与截图，便于人工接管。",
    inputSchema: {
      target: z
        .enum(["home", "publish", "manage", "profile"])
        .optional()
        .default("publish"),
    },
    annotations: {readOnlyHint: true, openWorldHint: true},
  },
  async ({target}) => {
    const urls = {
      home: HOME_URL,
      publish: PUBLISH_URL,
      manage: MANAGE_URL,
      profile: PROFILE_URL,
    };
    try {
      const page = await getPage({headless: HEADLESS});
      await goto(page, urls[target]);
      const shot = await screenshot(page, `open-${target}`);
      return textResult({
        target,
        url: page.url(),
        login: await loginState(page),
        screenshot: shot.relative,
        pageText: (await bodyText(page, 400)).slice(0, 400),
      });
    } catch (error) {
      return errorResult(`打开页面失败：${error.message}`);
    }
  },
);

server.registerTool(
  "toutiao_get_profile",
  {
    title: "读取头条账号资料",
    description: "打开账号详情页，读取当前用户名和用户简介，并返回资料页截图。",
    inputSchema: {},
    annotations: {readOnlyHint: true, openWorldHint: true},
  },
  async () => {
    try {
      return textResult(await getProfile({headless: HEADLESS}));
    } catch (error) {
      if (error instanceof NeedsLoginError) {
        return errorResult(error.message, {
          screenshot: error.screenshotPath ? relPath(error.screenshotPath) : null,
          下一步: "调用 toutiao_open_login 扫码登录",
        });
      }
      return errorResult(`读取账号资料失败：${error.message}`);
    }
  },
);

server.registerTool(
  "toutiao_update_bio",
  {
    title: "更新头条用户简介",
    description:
      "修改账号公开简介（上限 70 字）。这是写操作，必须同时满足 confirm=\"UPDATE\"；" +
      "调用前先向用户确认最终文案。",
    inputSchema: {
      bio: z.string().min(1).max(70).describe("新的用户简介，1–70 字"),
      confirm: z
        .string()
        .optional()
        .describe('写入简介时必须精确填写 "UPDATE"'),
    },
    annotations: {destructiveHint: true, openWorldHint: true},
  },
  async ({bio, confirm}) => {
    try {
      return textResult(
        await updateBio({bio, confirm, headless: HEADLESS}),
      );
    } catch (error) {
      if (error instanceof NeedsLoginError) {
        return errorResult(error.message, {
          screenshot: error.screenshotPath ? relPath(error.screenshotPath) : null,
          下一步: "调用 toutiao_open_login 扫码登录",
        });
      }
      return errorResult(`更新简介失败：${error.message}`);
    }
  },
);

server.registerTool(
  "toutiao_close_browser",
  {
    title: "关闭专用浏览器",
    description:
      "关闭 MCP 连接的 Edge（仅 work/.edge-toutiao 专用配置）。正在编辑的内容会丢失；仅在没有上传任务时使用。",
    inputSchema: {
      confirm: z.literal("CLOSE").describe('必须填写 "CLOSE"'),
    },
    annotations: {destructiveHint: true},
  },
  async ({confirm}) => {
    if (confirm !== "CLOSE") return errorResult('需要 confirm="CLOSE"');
    await closeBrowser();
    return textResult({closed: true, ...browserInfo()});
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(
  `toutiao-mcp ready (profile=${browserInfo().profile}, cdp=${browserInfo().cdpPort}, ` +
    `publish=${process.env.TOUTIAO_ALLOW_PUBLISH === "1" ? "on" : "off"})`,
);
