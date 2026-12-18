# 头条号发布链路

结论：2026-12 个人号没有可用的官方发布 API。本仓库提供「本地发布包 + 独立 Edge
网页自动化（MCP）」，默认只存草稿，真实发布需要显式双门禁；并为具备资质的机构账号
保留一个默认关闭的内容源适配器。

## 官方接口现状（2026-12-15 核验）

| 通道 | 状态 | 证据 |
| --- | --- | --- |
| 头条视频投稿 OpenAPI（`toutiao.video.create`） | 已下线 | 官方公告《头条投稿接口服务下线通知》，2023-11-02 发布，2023-11-15 14:00 停止服务；不再新增接入，存量授权过期 |
| 头条视频数据（`toutiao.video.data`） | 已下线 | 同上 |
| 旧开放平台 `open.mp.toutiao.com` | 域名不再解析 | `Resolve-DnsName` 返回 `ENOTFOUND` |
| 网站内容源（RSS 全文 / 视频 JSON） | 可用，但仅限机构 | 头条号帮助中心「如何将网站内容源接入头条号」，页面实时返回 200 |
| 普通个人号 | 无官方发布接口 | 帮助中心明确：目前仅支持新闻媒体、国家机构等账号类型 |

帮助中心页：<https://baike.toutiao.com/detail/242/248/0>

## 官方限制

- 全文 RSS：`description` 上限 5 万字，最多 1 个视频；正文图片必须是绝对地址。
- 视频 JSON：`link` 指向 mp4（`Content-Type: video/mp4`），`duration` 为秒、两位小数，
  `description` 上限 400 字，`tags` 用英文逗号分隔。
- `pubDate` 超过两天视为旧闻，不同步；未来时间会被忽略。
- 单个内容源最多 400 篇，超出会失败；需要每天清理旧文章。
- 正文禁止 `<script>`、`<style>`、广告与「相关阅读」；平台会过滤样式。
- 内容源是抓取式同步，不是即时发布；审核与推荐仍由平台决定。

## 本地命令

```powershell
pnpm publish:toutiao -- doctor
pnpm publish:toutiao -- pack default-values-v03
pnpm publish:toutiao -- check --video outputs/default-values-v03-silent.mp4 --duration 52
pnpm publish:toutiao -- open default-values-v03
```

`pack` 读取 `work/<slug>/publish.json`（字段见 `scripts/toutiao/publish.example.json`），
校验视频标题 5–30 字、文章标题 5–100 字、视频描述 ≤400 字、mp4/封面存在、发布时间与 URL 格式，
然后用 ffprobe 记录时长、分辨率、编码、音轨，输出：

首次使用先复制示例：

```powershell
Copy-Item scripts/toutiao/publish.example.json work/<slug>/publish.json
pnpm publish:toutiao -- pack <slug>
```

```text
outputs/publish/<slug>/
  manifest.json   # 校验结果、ffprobe、文件 sha256、签收状态
  copy.md         # 标题/简介/标签/封面文案/G6 清单
```

`open` 用**独立 Edge 配置**打开头条号后台，把标题、简介、标签复制到剪贴板；
它不点上传、不点发布，也不读取默认浏览器的登录态。

`check` 直接调用 `.agents/skills/default-values-video/scripts/check_video.py`，
复用 G4/G5 的抽帧与技术验收。

## 内容源适配器（默认关闭）

只有确认账号为新闻媒体/国家机构，并在后台开通内容源后，才允许：

```powershell
$env:TOUTIAO_CONTENT_SOURCE_APPROVED = "1"
pnpm publish:toutiao -- feed <slug> --account-type news_media --article `
  --site-url https://example.com --html work/<slug>/article.html

pnpm publish:toutiao -- feed <slug> --account-type government `
  --video-url https://cdn.example.com/v.mp4 --cover-url https://cdn.example.com/c.jpg
```

生成 `feed.rss` 或 `videos.json` 仍然只是本地产物；上传到站点、在头条号后台提交，
都由人完成。开关只表示「账号资质已人工确认」，不代表平台已审核通过。

## G6 签收

`feed` 要求 `work/<slug>/06-publish-signoff.json`：

```json
{
  "reviewer": "姓名",
  "date": "2026-12-15",
  "confirm": {
    "angle": true,
    "facts": true,
    "tone": true,
    "cover": true,
    "title": true
  }
}
```

`pack` 允许未签收，但会在清单里标记 `signed: false`，并拒绝生成内容源文件。

## MCP 接入

`pnpm mcp:toutiao` 启动 stdio MCP，把「打包好的视频」直接送进独立 Edge 的发布页：

```powershell
pnpm mcp:smoke      # 协议 + 无头 Edge 冒烟
pnpm mcp:toutiao    # 由 MCP 客户端拉起
```

工具默认只存草稿；真实发布要同时设置 `TOUTIAO_ALLOW_PUBLISH=1` 并传
`confirm="PUBLISH"`。`toutiao_publish_package` 还会校验 manifest 的 sha256 和 G6 签收。
完整工具表、Codex/Claude 配置和选择器维护见 `docs/toutiao-mcp.md`。

## 边界

- 不做验证码识别、登录态复用、Cookie 导出或接口逆向。
- CLI 不自动点击发布；MCP 默认只存草稿，真实发布需显式双门禁，且建议先人工检查草稿。
- 不伪造授权、采访或实测数据。
- 不把账号、Cookie、token 写入文件、日志或清单。
- 未验证项：真实上传后的审核结果、账号资质审核、平台抓取频率。
