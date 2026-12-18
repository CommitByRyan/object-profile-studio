# 头条个人号 MCP

个人号没有可用的官方视频发布 API。这个 MCP 用 `playwright-core` 连接真实 Edge，操作 `mp.toutiao.com` 的网页完成上传、填表、存草稿和发布。

## 结论先说

- 默认只存草稿，不自动发布。
- 真实发布需要同时满足：环境变量 `TOUTIAO_ALLOW_PUBLISH=1`，工具参数 `confirm="PUBLISH"`。
- 门禁不通过时直接返回 `publish_blocked`，不会先上传或改表单。
- 发布本地发布包时，还要求 G6 签收且视频 sha256 与 manifest 一致。
- 登录态只存在 `work/.edge-toutiao`，不写入代码、日志或 MCP 配置。
- 上传默认勾选「AI生成」作品声明并选择「公开」；`mode="publish"` 时封面、AI 声明、可见性任一未写入成功，都会在点击「发布」前中止并返回 `publish_blocked_by_form`。

## 结构

```text
src/mcp/toutiao-mcp.mjs      MCP 工具注册（stdio）
src/mcp/toutiao-session.mjs  Edge 启动、CDP 连接、登录检测、截图
src/mcp/toutiao-publish.mjs  上传/填表/封面/草稿/发布适配
scripts/mcp/smoke.mjs        协议与浏览器冒烟测试
```

## 安装与启动

```powershell
pnpm install
pnpm mcp:smoke      # 可选：无头 Edge 冒烟测试
pnpm mcp:toutiao    # 手动启动（stdio，通常由 MCP 客户端拉起）
```

不下载 Chromium，直接使用本机 Edge。

## 接入 MCP 客户端

复制根目录 `mcp.example.json`，并把 `args` 改成仓库中 `src/mcp/toutiao-mcp.mjs` 的绝对路径：

```json
{
  "mcpServers": {
    "toutiao": {
      "command": "node",
      "args": ["<REPO_ROOT>/src/mcp/toutiao-mcp.mjs"],
      "env": {"TOUTIAO_CDP_PORT": "9333"}
    }
  }
}
```

要允许真实发布时再加 `TOUTIAO_ALLOW_PUBLISH: "1"`；不加就是草稿模式。不要把该开关长期写进客户端配置。

## 首次使用

1. 调用 `toutiao_open_login`。会弹出独立 Edge；未登录时工具返回二维码截图。
2. 用头条 App 扫码；调用 `toutiao_status` 确认 `login: "logged_in"`。
3. 需要改账号资料时，先调 `toutiao_get_profile`，确认当前用户名和简介。
4. 调用 `toutiao_probe_publish_page`，确认能识别标题、简介、标签、封面控件。
5. 用 `toutiao_publish_video` 传视频，先保持 `mode="draft"`。
6. 人工在后台检查草稿，再决定是否开放 `mode="publish"`。

## 工具

| 工具 | 作用 | 风险 |
| --- | --- | --- |
| `toutiao_status` | 查看 CDP、登录态、专用配置目录 | 只读 |
| `toutiao_open_login` | 打开后台并返回登录截图 | 只读 |
| `toutiao_probe_publish_page` | 导出发布页输入框/按钮属性 | 只读 |
| `toutiao_publish_video` | 上传 mp4、填标题/简介/标签/封面 | 默认草稿；发布双门禁 |
| `toutiao_publish_package` | 读取 `outputs/publish/<slug>/manifest.json` 发布 | sha256 + G6 门禁 |
| `toutiao_list_works` | 抓取作品管理页文本列表 | 只读 |
| `toutiao_get_profile` | 打开账号资料页，读取当前用户名和简介 | 只读 |
| `toutiao_update_bio` | 修改账号公开简介 | 必须 `confirm="UPDATE"` |
| `toutiao_open_page` | 打开首页/发布页/管理页/资料页供人工接管 | 只读 |
| `toutiao_close_browser` | 关闭专用 Edge | 会丢失未保存编辑 |

`toutiao_publish_video` 参数示例：

```json
{
  "videoPath": "outputs/demo/episode-silent.mp4",
  "title": "一件普通物件，为什么需要这么多人在背后维护？",
  "description": "拆开结构、系统和成本，再决定它值不值得被这样制造。",
  "tags": ["万物剖面", "产品设计"],
  "coverPath": "outputs/demo/cover.jpg",
  "aiGenerated": true,
  "visibility": "public",
  "mode": "draft"
}
```

标题 1–30 字，简介不超过 400 字（可不填；竖版发布页没有简介和话题字段，会跳过并告警），只接受 `.mp4`。`aiGenerated` 默认 `true`，`visibility` 取 `public` / `fans` / `private`（默认 `public`）；封面上限 20 MB，支持 jpg/jpeg/png/webp。

草稿模式会写标题、简介、话题、封面、AI 声明和可见性后点击「存草稿」；发布模式会在点击「发布」前检查封面、AI 声明和可见性，处理二次确认，并返回最终 URL、步骤记录、警告与截图。`publish` 模式仍受 `TOUTIAO_ALLOW_PUBLISH=1` + `confirm="PUBLISH"` 双门禁保护。

## 个人资料与简介

`toutiao_get_profile` 会打开账号资料页，返回 `username`、`bio`、`bioStatus` 和截图。

`toutiao_update_bio` 修改账号公开简介：

```json
{
  "bio": "拆开日常，算清代价。每期剖一个普通物件，讲清结构、系统和谁在承担成本。",
  "confirm": "UPDATE"
}
```

- 上限 70 字；页面要求内容通顺、无特殊符号、不得添加联系方式。
- 没有 `confirm="UPDATE"` 时返回 `update_blocked`，不会打开浏览器或改资料。
- 当前简介与目标文案一致时返回 `unchanged`，不会重复保存。
- 后台还可能限制每月可编辑次数；保存后以账号后台和公开主页为准。

## 选择器维护

平台改版导致页面结构变化时：

1. 调 `toutiao_probe_publish_page`，看返回的 `controls` 和截图。
2. 复制 `scripts/mcp/selectors.example.json` 到 `work/mcp/selectors.json`。
3. 按实际 DOM 改数组；数组按顺序尝试，第一个命中的生效。

`selectors.json` 支持：`videoInput`、`title`、`description`、`tags`、`coverButton`、`coverInput`、`draft`。

截至 2026-12 的页面实测参考：

| 控件 | 选择器 / 流程 |
| --- | --- |
| 视频上传 | `input[type="file"]`；上传成功后页面出现「上传成功」 |
| 标题（横版） | `input[placeholder*="1～30"]` |
| 标题（竖版） | `input[placeholder*="0～30"]` |
| 简介（仅横版） | `textarea.byte-textarea.abstract` |
| 话题（仅横版） | `input.arco-input-tag-input`；输入后按 `Enter` |
| 封面入口 | `上传封面` / `更换封面` / `编辑封面` |
| 封面弹窗 | `.m-xigua-dialog` → `本地上传` → `input[type="file"][accept*="image"]` |
| 封面确认 | 出现「完成裁剪」先点；再点「确定」；如出现二次确认再点一次 |
| AI 声明 | `input[type="checkbox"][value="3"]` |
| 可见性 | `input[type="radio"][value="0|2|1"]` 对应公开/粉丝可见/仅我可见 |
| 保存草稿 | `存草稿`；成功后跳转草稿箱并提示「全部保存成功」 |

AI 声明与可见性当前按 DOM 写在 `src/mcp/toutiao-publish.mjs`；平台改版时需要同步维护。

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `TOUTIAO_CDP_PORT` | `9333` | Edge 调试端口，与 CLI `publish:toutiao -- open` 共用 |
| `TOUTIAO_EDGE_PROFILE` | `work/.edge-toutiao` | 独立登录配置目录 |
| `TOUTIAO_ALLOW_PUBLISH` | 未设置 | 必须为 `1` 才允许点发布 |
| `TOUTIAO_HEADLESS` | 未设置 | 测试用；`1` 时无头启动，扫码登录不要开 |

## 已验证 / 未验证

作者环境已验证（2026-12）：

- MCP `initialize`、`tools/list` 与工具注册。
- 无头 Edge 启动、CDP 连接、未登录跳转识别。
- 未签收时 `toutiao_publish_package` 被 G6 门禁拦截。
- `mode="publish"` 且发布开关关闭时，在浏览器启动前返回 `publish_blocked`。
- 真实登录后的资料读取、简介保存与草稿表单：标题、简介、话题、封面、AI 声明、可见性。
- 草稿保存成功后跳转草稿箱，提示「全部保存成功」。

未验证或依赖平台改版：

- `mode="publish"` 自动点击发布后的最终成功信号与审核结果。
- 定时发布、合集、活动、双标题等进阶字段。
- 不同账号类型、地区与风控状态下的页面结构。

自动发布前仍应人工看草稿和发布前截图；没有证据不声称审核通过。

## 边界

- 不提供官方 API，也不伪造内部接口；只操作网页。
- 不做自动删除、自动改价、自动投放。
- 不绕过验证码、实名、资质或审核。
- 账号风控与平台条款由使用者承担；默认先草稿、人工复核再发布。
