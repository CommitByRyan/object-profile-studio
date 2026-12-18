# 抖音创作者后台 MCP

结论：抖音小程序/小游戏工具不能发布视频。本 MCP 参考头条 MCP 架构，用独立 Edge 配置驱动 `creator.douyin.com` 网页，目标是完成上传、填标题/简介和存草稿。

## 安全边界

- 默认只保存草稿，不自动发布。
- 真实发布需要同时满足：环境变量 `DOUYIN_ALLOW_PUBLISH=1`、工具参数 `confirm="PUBLISH"`、G6 签收文件存在。
- 门禁不通过时不会启动浏览器、不会上传文件。
- 登录态只存在 `work/.edge-douyin`，不写入代码、日志或 MCP 配置。
- 不识别验证码、不绕过风控、不调用内部接口。
- 默认选择器来自公开适配器参考；首次使用必须 probe 并校准。

## 启动

```powershell
pnpm mcp:douyin:smoke
pnpm mcp:douyin
```

## MCP 配置

复制根目录 `mcp.example.json`，并把 `douyin.args` 改成仓库中 `src/mcp/douyin-mcp.mjs` 的绝对路径：

```json
{
  "mcpServers": {
    "douyin": {
      "command": "node",
      "args": ["<REPO_ROOT>/src/mcp/douyin-mcp.mjs"],
      "env": {"DOUYIN_CDP_PORT": "9445"}
    }
  }
}
```

要允许真实发布时再加 `DOUYIN_ALLOW_PUBLISH: "1"`；不加就是草稿模式。

## 工具

| 工具 | 作用 | 风险 |
| --- | --- | --- |
| `douyin_status` | 查看 CDP、登录态、专用配置目录 | 只读 |
| `douyin_open_login` | 打开后台并返回登录截图 | 只读 |
| `douyin_probe_publish_page` | 导出发布页输入框/按钮属性 | 只读 |
| `douyin_publish_video` | 上传 mp4、填标题/简介，默认存草稿 | 发布双门禁 |
| `douyin_publish_package` | 发布本地发布包，校验 sha256 与 G6 | 发布双门禁 |
| `douyin_list_works` | 抓取作品管理页文本列表 | 只读 |
| `douyin_open_page` | 打开首页/发布页/作品管理页供人工接管 | 只读 |
| `douyin_close_browser` | 关闭专用 Edge | 会丢失未保存编辑 |

## 首次使用

1. 调 `douyin_open_login`，如显示二维码用抖音 App 扫码。
2. 调 `douyin_status` 确认 `login: "logged_in"`。
3. 调 `douyin_probe_publish_page`，把返回的控件属性与默认选择器比对。
4. 复制 `scripts/mcp/douyin-selectors.example.json` 到 `work/mcp/douyin-selectors.json`，按真实 DOM 修改。
5. 用 `douyin_publish_video` 传一个测试 mp4，保持 `mode="draft"`。
6. 人工在后台检查草稿，再决定是否开放真实发布。

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `DOUYIN_CDP_PORT` | `9445` | Edge 调试端口，与头条的 9333 隔离 |
| `DOUYIN_EDGE_PROFILE` | `work/.edge-douyin` | 独立登录配置目录 |
| `DOUYIN_ALLOW_PUBLISH` | 未设置 | 必须为 `1` 才允许点发布 |
| `DOUYIN_HEADLESS` | 未设置 | 测试用；扫码登录不要开 |

## 已验证 / 未验证

已验证：

- MCP 工具注册、发布门禁、独立 Edge/CDP 配置。

未验证：

- 抖音真实登录后的发布页 DOM。
- 上传、草稿保存、发布按钮、审核结果。
- 风控短信墙、扫码二维码截取。

这些必须在真实账号登录后按「首次使用」流程逐项验证；没有证据不声称可用。
