#!/usr/bin/env node
/**
 * Toutiao publish pipeline (local-first, human-in-the-loop).
 *
 * Commands:
 *   doctor  Show local readiness (node, remotion, ffprobe, Edge, gates).
 *   pack    Validate an episode packet and write outputs/publish/<slug>/.
 *   feed    Emit 网站内容源 files (RSS full-text or videos JSON). Gated.
 *   open    Open mp.toutiao.com in an isolated Edge profile. Never publishes.
 *   check   Run the G4/G5 check_video.py against a rendered file.
 *
 * No credentials are read, written, or printed. No publish button is clicked.
 */

import {createHash} from "node:crypto";
import {execFileSync, spawn} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const VIDEO_DESC_LIMIT = 400;
const ARTICLE_DESC_LIMIT = 50000;
const TITLE_MIN = 5;
const TITLE_MAX = 100;
const VIDEO_TITLE_MAX = 30;
const FEED_MAX_ITEMS = 400;
const STALE_HOURS = 48;

const COMMANDS = new Set(["doctor", "pack", "feed", "open", "check"]);

const log = (message = "") => process.stdout.write(`${message}\n`);
const fail = (message) => {
  process.stderr.write(`错误：${message}\n`);
  process.exit(1);
};

const parseArgs = (argv) => {
  const out = {_: []};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      out._.push(token);
      continue;
    }
    const eq = token.indexOf("=");
    if (eq !== -1) {
      out[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      out[key] = true;
    } else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
};

const args = parseArgs(process.argv.slice(2));
const command = args._[0] ?? "pack";
if (!COMMANDS.has(command)) {
  fail(`未知命令 ${command}；可用：${[...COMMANDS].join(", ")}`);
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const sha256 = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const rel = (file) => path.relative(REPO_ROOT, file).split(path.sep).join("/");
const charLength = (value) => [...value].length;
const isUrl = (value) => {
  if (typeof value !== "string" || !value.trim()) return false;
  if (value.includes("\\")) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const formatDuration = (seconds) =>
  `${Number(seconds).toFixed(2)}s (${Math.floor(seconds / 60)}:${String(
    Math.round(seconds % 60),
  ).padStart(2, "0")})`;

const parsePubDate = (value) => {
  if (value instanceof Date) return value;
  if (typeof value !== "string") return null;
  const local = value.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (local) {
    const [, y, mo, d, h, mi, s] = local;
    return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}+08:00`);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const rfc822 = (date) => date.toUTCString();
const toutiaoJsonDate = (date) => {
  const shifted = new Date(date.getTime() + 8 * 3600 * 1000);
  return shifted.toISOString().slice(0, 19).replace("T", " ");
};

const cdata = (value) => {
  if (/\]\]>/.test(value)) fail("文本包含 ]]>，无法安全写入 CDATA");
  return `<![CDATA[${value}]]>`;
};

const escapeXmlAttr = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const findBinary = (name) => {
  const candidates = [
    path.join(process.env.LOCALAPPDATA ?? "", "ffmpeg", "bin", `${name}.exe`),
    path.join(process.env.ProgramFiles ?? "", "ffmpeg", "bin", `${name}.exe`),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  try {
    const found = execFileSync("where.exe", [name], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    return found || null;
  } catch {
    return null;
  }
};

const findEdge = () => {
  const candidates = [
    path.join(process.env["ProgramFiles(x86)"] ?? "", "Microsoft/Edge/Application/msedge.exe"),
    path.join(process.env.ProgramFiles ?? "", "Microsoft/Edge/Application/msedge.exe"),
    path.join(process.env.LOCALAPPDATA ?? "", "Microsoft/Edge/Application/msedge.exe"),
  ];
  return candidates.find((candidate) => candidate && fs.existsSync(candidate)) ?? null;
};

const probeVideo = (video) => {
  const ffprobe = findBinary("ffprobe");
  if (!ffprobe) return {ok: false, reason: "ffprobe 未找到"};
  try {
    const raw = execFileSync(
      ffprobe,
      ["-v", "error", "-show_streams", "-show_format", "-of", "json", video],
      {encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]},
    );
    const data = JSON.parse(raw);
    const videoStream = (data.streams ?? []).find((stream) => stream.codec_type === "video");
    const audioStream = (data.streams ?? []).find((stream) => stream.codec_type === "audio");
    if (!videoStream) return {ok: false, reason: "没有视频流"};
    const [num, den] = String(videoStream.avg_frame_rate ?? "0/1")
      .split("/")
      .map(Number);
    return {
      ok: true,
      duration: Number(data.format?.duration ?? 0),
      width: videoStream.width,
      height: videoStream.height,
      fps: den ? Number((num / den).toFixed(2)) : 0,
      videoCodec: videoStream.codec_name,
      pixFmt: videoStream.pix_fmt,
      audioCodec: audioStream?.codec_name ?? null,
      sampleRate: audioStream?.sample_rate ? Number(audioStream.sample_rate) : null,
      bytes: Number(data.format?.size ?? 0),
    };
  } catch (error) {
    return {ok: false, reason: `ffprobe 读取失败：${error.message.split("\n")[0]}`};
  }
};

const loadPacket = () => {
  const slug = args.slug ?? (command === "pack" || command === "feed" || command === "open" ? args._[1] : args._[0]);
  const configPath = args.config
    ? path.resolve(REPO_ROOT, args.config)
    : slug
      ? path.join(REPO_ROOT, "work", slug, "publish.json")
      : null;

  let config = {};
  if (configPath && fs.existsSync(configPath)) {
    config = readJson(configPath);
  } else if (configPath && args.config) {
    fail(`找不到配置文件 ${rel(configPath)}`);
  }

  const tagsInput = args.tags ?? config.tags ?? [];
  const tags = Array.isArray(tagsInput)
    ? tagsInput.map((tag) => String(tag).trim()).filter(Boolean)
    : String(tagsInput)
        .split(/[,，]/)
        .map((tag) => tag.trim())
        .filter(Boolean);

  const video = args.video ?? config.video;
  const cover = args.cover ?? config.cover;

  return {
    resolvedSlug: slug ?? config.slug ?? null,
    configPath,
    packet: {
      slug: slug ?? config.slug ?? null,
      title: String(args.title ?? config.title ?? "").trim(),
      description: String(args.description ?? config.description ?? "").trim(),
      tags,
      video: video ? path.resolve(REPO_ROOT, video) : null,
      cover: cover ? path.resolve(REPO_ROOT, cover) : null,
      pubDate: args["pub-date"] ?? config.pubDate ?? null,
      source: args.source ?? config.source ?? "",
      outsideUrl: args["outside-url"] ?? config.outsideUrl ?? null,
      aiDisclosure: args["ai-disclosure"] ?? config.aiDisclosure ?? "",
      coverText: args["cover-text"] ?? config.coverText ?? "",
      articleHtml: args.html ? path.resolve(REPO_ROOT, args.html) : null,
      videoUrl: args["video-url"] ?? config.videoUrl ?? null,
      coverUrl: args["cover-url"] ?? config.coverUrl ?? null,
      playCount: args["play-count"] ?? config.playCount ?? null,
      mode: args.article ? "article" : "video",
    },
  };
};

const validatePacket = (packet, options = {}) => {
  const requireVideo = options.requireVideo ?? true;
  const errors = [];
  const warnings = [];
  const check = (level, field, message) => {
    const entry = {level, field, message};
    if (level === "error") errors.push(entry);
    else warnings.push(entry);
  };

  if (!packet.slug) check("error", "slug", "缺少 slug");
  if (!packet.title) {
    check("error", "title", "缺少标题");
  } else {
    const length = charLength(packet.title);
    const titleMax = packet.mode === "article" ? TITLE_MAX : VIDEO_TITLE_MAX;
    if (length < TITLE_MIN || length > titleMax) {
      check("error", "title", `标题 ${length} 字，平台要求 ${TITLE_MIN}–${titleMax} 字`);
    }
    if (/[【\[]\s*(震惊|速看|必看)/.test(packet.title)) {
      check("warn", "title", "标题含强标题党用语");
    }
  }

  const limit = packet.mode === "article" ? ARTICLE_DESC_LIMIT : VIDEO_DESC_LIMIT;
  if (!packet.description) {
    check("error", "description", "缺少简介/描述");
  } else if (charLength(packet.description) > limit) {
    check(
      "error",
      "description",
      `描述 ${charLength(packet.description)} 字，超过上限 ${limit} 字`,
    );
  }

  if (packet.tags.length === 0) {
    check("warn", "tags", "没有标签；平台可选，但推荐填写");
  }
  if (packet.tags.some((tag) => /[\r\n]/.test(tag))) {
    check("error", "tags", "标签不能包含换行");
  }

  if (!packet.video && requireVideo) {
    check("error", "video", "缺少成片路径（--video 或 publish.json 的 video）");
  } else if (packet.video && !fs.existsSync(packet.video)) {
    check(
      requireVideo ? "error" : "warn",
      "video",
      `成片不存在：${rel(packet.video)}`,
    );
  } else if (path.extname(packet.video).toLowerCase() !== ".mp4") {
    check("error", "video", "内容源要求 mp4（Content-Type: video/mp4）");
  } else if (fs.statSync(packet.video).size === 0) {
    check("error", "video", "成片是空文件");
  }

  if (!packet.cover) {
    check("warn", "cover", "缺少封面；视频内容源要求 video_cover_url");
  } else if (!fs.existsSync(packet.cover)) {
    check("error", "cover", `封面不存在：${rel(packet.cover)}`);
  } else if (!/\.(jpe?g|png)$/i.test(packet.cover)) {
    check("warn", "cover", "封面建议 jpg/png");
  }

  if (!packet.pubDate) {
    check("error", "pubDate", "缺少发布时间");
  } else {
    const date = parsePubDate(packet.pubDate);
    if (!date) {
      check("error", "pubDate", "发布时间无法解析");
    } else {
      const ageHours = (Date.now() - date.getTime()) / 3600 / 1000;
      if (ageHours > STALE_HOURS) {
        check(
          "warn",
          "pubDate",
          `发布时间距今 ${ageHours.toFixed(1)} 小时；内容源把超过 ${STALE_HOURS} 小时的内容视为旧闻`,
        );
      }
      if (ageHours < -1) check("warn", "pubDate", "发布时间在未来");
    }
  }

  if (packet.outsideUrl && !isUrl(packet.outsideUrl)) {
    check("error", "outsideUrl", "站外链接必须是绝对 http(s) URL，且不能含反斜杠");
  }
  if (packet.mode === "article" && !packet.outsideUrl) {
    check("error", "outsideUrl", "全文 RSS 需要文章原始链接（item.link）");
  }
  if (packet.mode === "article" && !packet.articleHtml) {
    check("error", "html", "全文 RSS 需要 --html 指向正文 HTML 文件");
  }

  if (!packet.aiDisclosure) {
    check("warn", "aiDisclosure", "缺少 AI 内容标注；G6 要求按平台规则标注");
  }

  return {errors, warnings};
};

const loadSignoff = (slug) => {
  const file = path.join(REPO_ROOT, "work", String(slug), "06-publish-signoff.json");
  if (!fs.existsSync(file)) return {file, signed: false, data: null};
  const data = readJson(file);
  const confirm = data.confirm ?? {};
  const required = ["angle", "facts", "tone", "cover", "title"];
  const missing = required.filter((key) => confirm[key] !== true);
  const signed = Boolean(data.reviewer && data.date && missing.length === 0);
  return {file, signed, data, missing};
};

const writeManifest = (slug, packet, validation, probe, signoff) => {
  const outDir = path.join(REPO_ROOT, "outputs", "publish", slug);
  fs.mkdirSync(outDir, {recursive: true});
  const files = [packet.video, packet.cover]
    .filter((file) => file && fs.existsSync(file))
    .map((file) => ({
      path: rel(file),
      bytes: fs.statSync(file).size,
      sha256: sha256(file),
    }));
  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    platform: "toutiao",
    mode: packet.mode,
    slug,
    packet: {
      ...packet,
      video: packet.video ? rel(packet.video) : null,
      cover: packet.cover ? rel(packet.cover) : null,
      articleHtml: packet.articleHtml ? rel(packet.articleHtml) : null,
    },
    probe,
    validation,
    signoff: signoff.signed
      ? {signed: true, reviewer: signoff.data.reviewer, date: signoff.data.date}
      : {signed: false, expectedFile: rel(signoff.file)},
    files,
  };
  const manifestPath = path.join(outDir, "manifest.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return {outDir, manifestPath, manifest};
};

const writeCopy = (slug, packet, outDir) => {
  const lines = [
    `# 发布文案：${slug}`,
    "",
    "## 标题",
    "",
    packet.title,
    "",
    "## 简介",
    "",
    packet.description,
    "",
    "## 标签",
    "",
    packet.tags.join(",") || "（未填写）",
    "",
    "## 封面文案",
    "",
    packet.coverText || "（未填写）",
    "",
    "## 来源与标注",
    "",
    `- 来源：${packet.source || "（未填写）"}`,
    `- AI 标注：${packet.aiDisclosure || "（未填写）"}`,
    `- 站外链接：${packet.outsideUrl || "（未填写）"}`,
    "",
    "## 发布前人工确认（G6）",
    "",
    "- [ ] 角度、事实、语气已复核",
    "- [ ] 封面一件物 + 一句反常识 ≤12 字",
    "- [ ] 标题不超过两层意思，不做纯标题党",
    "- [ ] 数字都能在 01-sources.md 定位",
    "- [ ] AI 生成内容已按平台要求标注",
    "",
    "发布前必须人工签收 G6；真实发布由 MCP 在双门禁下执行。",
    "",
  ];
  const file = path.join(outDir, "copy.md");
  fs.writeFileSync(file, lines.join("\n"), "utf8");
  return file;
};

const printIssues = ({errors, warnings}) => {
  for (const item of warnings) log(`警告 [${item.field}] ${item.message}`);
  for (const item of errors) log(`错误 [${item.field}] ${item.message}`);
};

const ensureSigned = (slug) => {
  const signoff = loadSignoff(slug);
  if (!signoff.signed) {
    const missing = signoff.missing?.length
      ? `缺少确认：${signoff.missing.join(", ")}`
      : "缺少 reviewer/date 或文件不存在";
    fail(
      `未通过 G6 签收（${rel(signoff.file)}，${missing}）。先完成人工签字再生成内容源文件。`,
    );
  }
  return signoff;
};

const runPack = () => {
  const {packet, configPath} = loadPacket();
  if (!packet.slug) fail("缺少 slug：pnpm publish:toutiao -- pack <slug>");
  const validation = validatePacket(packet);
  const probe = packet.video && fs.existsSync(packet.video) ? probeVideo(packet.video) : null;

  if (probe?.ok) {
    if (probe.width !== 1080 || probe.height !== 1920) {
      validation.warnings.push({
        level: "warn",
        field: "video",
        message: `分辨率 ${probe.width}×${probe.height}；竖屏切片基准是 1080×1920`,
      });
    }
    if (probe.videoCodec !== "h264") {
      validation.warnings.push({
        level: "warn",
        field: "video",
        message: `视频编码 ${probe.videoCodec}；平台播放器优先 H.264`,
      });
    }
    if (probe.duration > 60.5) {
      validation.warnings.push({
        level: "warn",
        field: "video",
        message: `时长 ${formatDuration(probe.duration)}；竖屏切片目标是 45–60s`,
      });
    }
  } else if (probe && !probe.ok) {
    validation.warnings.push({level: "warn", field: "video", message: probe.reason});
  }

  const signoff = loadSignoff(packet.slug);
  const {outDir, manifestPath, manifest} = writeManifest(
    packet.slug,
    packet,
    {errors: validation.errors, warnings: validation.warnings},
    probe,
    signoff,
  );
  const copyPath = writeCopy(packet.slug, packet, outDir);

  log(`发布包：${rel(path.join(outDir, ""))}`);
  log(`清单：${rel(manifestPath)}`);
  log(`文案：${rel(copyPath)}`);
  if (configPath && fs.existsSync(configPath)) log(`配置：${rel(configPath)}`);
  if (probe?.ok) {
    log(
      `成片：${formatDuration(probe.duration)} / ${probe.width}×${probe.height} / ${probe.fps}fps / ${probe.videoCodec} / 音轨 ${probe.audioCodec ?? "无"}`,
    );
  }

  printIssues(validation);
  if (!signoff.signed) {
    log(`签收：未签收（${rel(signoff.file)}）；可以打包含，不能生成内容源 feed`);
  } else {
    log(`签收：${signoff.data.reviewer} / ${signoff.data.date}`);
  }
  if (validation.errors.length > 0) {
    log(`结论：${validation.errors.length} 个错误，先修复再发布。`);
    process.exit(1);
  }
  log(`结论：校验通过${validation.warnings.length ? `（${validation.warnings.length} 条警告）` : ""}`);
  log("下一步：人工复核后通过 MCP 显式发布；或资质账号走 feed（默认关闭）。");
  return manifest;
};

const contentSourceGate = () => {
  if (process.env.TOUTIAO_CONTENT_SOURCE_APPROVED !== "1") {
    fail(
      "内容源适配器默认关闭。确认账号是【新闻媒体/国家机构】且已在头条号后台开通后，设置 TOUTIAO_CONTENT_SOURCE_APPROVED=1 再运行。",
    );
  }
  const accountType = args["account-type"];
  if (!["news_media", "government"].includes(accountType)) {
    fail("需要 --account-type news_media|government 声明账号资质");
  }
};

const buildRss = (packet, siteUrl, channel) => {
  if (!fs.existsSync(packet.articleHtml)) {
    fail(`找不到正文 HTML：${rel(packet.articleHtml)}`);
  }
  const html = fs.readFileSync(packet.articleHtml, "utf8");
  if (/<script\b/i.test(html) || /<style\b/i.test(html)) {
    fail("正文含 <script>/<style>，平台会忽略或拒收；先清理 HTML");
  }
  if (/\sstyle\s*=/i.test(html)) {
    log("警告：正文含内联 style；平台会忽略样式，建议移除");
  }
  const date = parsePubDate(packet.pubDate);
  const items = [
    "    <item>",
    `      <title>${cdata(packet.title)}</title>`,
    `      <link>${cdata(packet.outsideUrl)}</link>`,
    `      <description>${cdata(html.trim())}</description>`,
    packet.source ? `      <source>${cdata(packet.source)}</source>` : null,
    packet.tags.length ? `      <category>${cdata(packet.tags.join(","))}</category>` : null,
    `      <pubDate>${rfc822(date)}</pubDate>`,
    "    </item>",
  ].filter(Boolean);

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    "  <channel>",
    `    <title>${cdata(channel.title)}</title>`,
    `    <link>${cdata(siteUrl)}</link>`,
    `    <description>${cdata(channel.description)}</description>`,
    "    <language>zh-cn</language>",
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
};

const buildVideosJson = (packet) => {
  if (!isUrl(packet.videoUrl)) fail("--video-url 必须是 mp4 绝对地址");
  if (!isUrl(packet.coverUrl)) fail("--cover-url 必须是封面绝对地址");
  if (packet.videoUrl.includes("\\") || packet.coverUrl.includes("\\")) {
    fail("URL 的 / 前不能加反斜杠");
  }
  const date = parsePubDate(packet.pubDate);
  const probed =
    args.duration ??
    (packet.video && fs.existsSync(packet.video) ? probeVideo(packet.video).duration : 0);
  const duration = Number(probed);
  if (!duration || Number.isNaN(duration)) {
    fail("缺少视频时长：--duration 秒（内容源要求两位小数）");
  }
  return `${JSON.stringify(
    {
      videos: [
        {
          link: packet.videoUrl,
          title: packet.title,
          pubDate: toutiaoJsonDate(date),
          video_cover_url: packet.coverUrl,
          duration: duration.toFixed(2),
          ...(packet.playCount ? {play_count: Number(packet.playCount)} : {}),
          tags: packet.tags.join(","),
          description: packet.description,
          editable: "1",
          ...(packet.outsideUrl ? {outside_video_url: packet.outsideUrl} : {}),
        },
      ],
    },
    null,
    2,
  )}\n`;
};

const runFeed = () => {
  contentSourceGate();
  const {packet} = loadPacket();
  if (!packet.slug) fail("缺少 slug");
  const validation = validatePacket(
    {...packet, mode: args.article ? "article" : packet.mode},
    {requireVideo: false},
  );
  if (validation.errors.length) {
    printIssues(validation);
    fail("校验未通过，不能生成内容源文件");
  }
  const signoff = ensureSigned(packet.slug);
  const outDir = path.join(REPO_ROOT, "outputs", "publish", packet.slug);
  fs.mkdirSync(outDir, {recursive: true});

  if (args.article) {
    const siteUrl = String(args["site-url"] ?? "").replace(/\/$/, "");
    if (!isUrl(siteUrl)) fail("--site-url 必须是站点绝对地址");
    const channel = {
      title: String(args["channel-title"] ?? packet.source ?? packet.slug),
      description: String(args["channel-description"] ?? packet.description).slice(0, 200),
    };
    const xml = buildRss(packet, siteUrl, channel);
    const file = path.join(outDir, "feed.rss");
    fs.writeFileSync(file, xml, "utf8");
    log(`RSS：${rel(file)}（1 条；单源上限 ${FEED_MAX_ITEMS} 篇）`);
  } else {
    const json = buildVideosJson(packet);
    const file = path.join(outDir, "videos.json");
    fs.writeFileSync(file, json, "utf8");
    log(`视频 JSON：${rel(file)}（1 条；单源上限 ${FEED_MAX_ITEMS} 篇）`);
  }

  log(`签收：${signoff.data.reviewer} / ${signoff.data.date}`);
  log("提醒：feed 文件只是本地产物；上传/提交仍需人工在头条号后台完成。");
  log("提醒：内容源只同步两天内内容；每天清理前一天文章，避免超过 400 篇。");
};

const probeCdp = async (port) => {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return null;
    const targets = await response.json();
    return targets.filter((target) => target.type === "page").slice(0, 3);
  } catch {
    return null;
  }
};

const copyToClipboard = (text) => {
  const temp = path.join(os.tmpdir(), `toutiao-copy-${Date.now()}.txt`);
  fs.writeFileSync(temp, text, "utf8");
  try {
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `Get-Content -LiteralPath '${temp.replace(/'/g, "''")}' -Raw -Encoding UTF8 | Set-Clipboard`,
      ],
      {stdio: "ignore"},
    );
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(temp, {force: true});
  }
};

const runOpen = async () => {
  const {packet} = loadPacket();
  if (!packet.slug) fail("缺少 slug");
  const edge = findEdge();
  if (!edge) fail("找不到 Microsoft Edge");
  const profile = path.resolve(
    REPO_ROOT,
    process.env.TOUTIAO_EDGE_PROFILE ?? "work/.edge-toutiao",
  );
  const port = String(process.env.TOUTIAO_CDP_PORT ?? "9333");
  fs.mkdirSync(profile, {recursive: true});

  const signoff = loadSignoff(packet.slug);
  if (!signoff.signed) log("警告：尚未签收；只允许查看后台，不允许发布。");

  const launchArgs = [
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    "--no-first-run",
    "--no-default-browser-check",
    "https://mp.toutiao.com/profile_v4/",
  ];
  if (args["dry-run"]) {
    log(`[dry-run] ${edge} ${launchArgs.join(" ")}`);
    log("未启动浏览器、未写剪贴板。");
    return;
  }

  const child = spawn(edge, launchArgs, {detached: true, stdio: "ignore", windowsHide: false});
  child.unref();

  const documentText = [
    `标题：${packet.title}`,
    `简介：${packet.description}`,
    `标签：${packet.tags.join(",")}`,
  ].join("\n");
  const copied = args["no-copy"] ? false : copyToClipboard(documentText);
  log(`已启动独立 Edge 配置：${rel(profile)}`);
  log("登录态只存在该目录，不读取你的默认浏览器资料。");
  log(copied ? "标题/简介/标签已复制到剪贴板。" : "未能写入剪贴板，请从 copy.md 复制。");

  await new Promise((resolve) => setTimeout(resolve, 2500));
  const pages = await probeCdp(port);
  if (pages) {
    for (const page of pages) log(`CDP 页面：${page.title} ${page.url}`);
  } else {
    log(`CDP 未就绪；稍后访问 http://127.0.0.1:${port}/json/list 检查。`);
  }
  log("本命令不点上传、不点发布。上传与发布由你完成。");
};

const runCheck = () => {
  const video = args.video ?? args._[1];
  if (!video) fail("用法：pnpm publish:toutiao -- check --video outputs/<slug>/<name>.mp4");
  const file = path.resolve(REPO_ROOT, video);
  if (!fs.existsSync(file)) fail(`找不到成片：${rel(file)}`);
  const script = path.join(
    REPO_ROOT,
    ".agents/skills/default-values-video/scripts/check_video.py",
  );
  const python = findBinary("python") ?? "python";
  const passthrough = [
    ["width", "--width"],
    ["height", "--height"],
    ["fps", "--fps"],
    ["duration", "--duration"],
    ["frames", "--frames"],
    ["out", "--out"],
  ].flatMap(([key, flag]) => (args[key] ? [flag, String(args[key])] : []));
  const audio = args["expect-audio"] === "yes" ? ["--expect-audio", "yes"] : [];
  try {
    execFileSync(python, [script, file, ...audio, ...passthrough], {stdio: "inherit"});
  } catch {
    fail("check_video.py 未通过；先修片，不进入 G6");
  }
};

const runDoctor = async () => {
  const rows = [];
  rows.push(["node", process.version]);
  try {
    const version = execFileSync(
      process.env.ComSpec ?? "cmd.exe",
      ["/d", "/s", "/c", "pnpm --version"],
      {encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]},
    ).trim();
    rows.push(["pnpm", version]);
  } catch {
    rows.push(["pnpm", "未找到"]);
  }
  rows.push(["ffprobe", findBinary("ffprobe") ?? "未找到"]);
  rows.push(["python", findBinary("python") ?? "未找到"]);
  rows.push(["Edge", findEdge() ?? "未找到"]);
  rows.push([
    "内容源开关",
    process.env.TOUTIAO_CONTENT_SOURCE_APPROVED === "1" ? "已声明开通" : "关闭（默认）",
  ]);
  rows.push([
    "CDP",
    (await probeCdp(String(process.env.TOUTIAO_CDP_PORT ?? "9333")))
      ? "运行中"
      : "未启动",
  ]);
  for (const [key, value] of rows) log(`${key.padEnd(12)} ${value}`);
  log("");
  log("提醒：官方头条视频投稿 OpenAPI 已于 2023-11-15 下线；CLI 不点发布，真实发布走 MCP 双门禁。");
};

const usage = () => {
  log(`头条号本地发布链路（不自动发布）

  pnpm publish:toutiao -- doctor
  pnpm publish:toutiao -- pack <slug> [--config work/<slug>/publish.json]
  pnpm publish:toutiao -- feed <slug> --account-type news_media|government [--article]
  pnpm publish:toutiao -- open <slug> [--dry-run] [--no-copy]
  pnpm publish:toutiao -- check --video <file> [--duration 52] [--expect-audio yes]

内容源适配器默认关闭；需要 TOUTIAO_CONTENT_SOURCE_APPROVED=1。
详细限制见 docs/toutiao-publish.md。`);
};

if (args.help || args.h) {
  usage();
  process.exit(0);
}

switch (command) {
  case "doctor":
    await runDoctor();
    break;
  case "pack":
    runPack();
    break;
  case "feed":
    runFeed();
    break;
  case "open":
    await runOpen();
    break;
  case "check":
    runCheck();
    break;
  default:
    fail(`未知命令：${command}`);
}
