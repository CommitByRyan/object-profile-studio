# 万物剖面 · 内容生产模板

把一件普通物件拆开，让观众看见它背后的系统、成本和代价。

这个仓库不是演示工程，而是一套可复刻的内容生产底座：G0–G7 编辑门禁、已验收的 Remotion 视觉基准、唯一配音链，以及默认只存草稿的头条/抖音发布 MCP。

固定判断：**普通不是默认，普通是被计算过的结果。**

<img src="docs/preview-v03.jpg" width="320" alt="V03 视觉基准抽帧">

## 包含什么

- **编辑流程**：`.agents/skills/object-profile-video/` 固定 G0–G3 与 G6–G7 的选题、研究、脚本、分镜、合规和复盘规则。
- **制作流程**：`.agents/skills/default-values-video/` 固定 G4–G5 的抽帧、渲染、验收和配音工艺。
- **视觉基准**：`src/v03/` 是 52 秒竖屏样片源码，也是画面质量下限；主片和竖屏切片必须是独立 composition。
- **唯一配音链**：`scripts/voice/build_narration.py` 固定 `edge-tts` 声线、语速上限、房间底噪与响度，不提供候选音色。
- **发布工具**：`src/mcp/` 通过独立 Edge 配置操作头条/抖音网页，默认草稿；真实发布需要双门禁。
- **第三方字体**：仓库附带 Noto Sans SC / Noto Serif SC 与 SIL OFL 许可文本。

## 快速开始

环境：Node.js、pnpm 10、Python 3.11+、FFmpeg、Microsoft Edge。配音另需安装 `scripts/voice/requirements.txt`。

```powershell
pnpm install
pnpm studio --no-open --port 3000
```

先抽帧检查视觉基准，再渲染静音样片：

```powershell
pnpm exec remotion compositions src/index.tsx
pnpm exec remotion still src/index.tsx DefaultValuesV03 work/v03-review/frame-0760.png --frame=760 --overwrite
pnpm exec remotion render src/index.tsx DefaultValuesV03 outputs/default-values-v03-silent.mp4
python .agents/skills/default-values-video/scripts/check_video.py outputs/default-values-v03-silent.mp4
```

`outputs/` 与 `work/` 不入库。V03 渲染只用于建立本地质量基准，不代替新一期制作。

## G0–G7 工作流

| Gate | 产物 | 通过标准 |
| --- | --- | --- |
| G0 选题 | `work/<slug>/00-topic.md` | 一个物件、一个反常识、一条可核验的系统/代价链 |
| G1 研究 | `work/<slug>/01-sources.md` | 3 个一手来源 + 1 次真实采访；数字可定位 |
| G2 脚本 | `work/<slug>/02-script.md` | 五段式、8 分钟主叙事、结尾判断有证据 |
| G3 分镜 | `work/<slug>/03-storyboard.md` | 至少 3 张解释型视觉，横竖版独立构图 |
| G4 制作 | 静音主片 / 竖屏切片 | 先抽帧；`check_video.py` 全绿 |
| G5 配音 | PCM 母带 + 配音成片 | 唯一声线；48 kHz；ASR 回读无关键词错误 |
| G6 终审 | 标题、封面、合规与签收 | 人核对事实、版权、AI 标注与平台要求 |
| G7 数据 | 48 小时 / 7 天复盘 | 评论与数据回流到下一期 G0 |

任何一道门不通过，退回上一道门修，不在下游打补丁。

## 唯一配音

当前模板只保留一套已验收声线：

| 参数 | 固定值 |
| --- | --- |
| 引擎 | `edge-tts` |
| 音色 | `zh-CN-YunjianNeural` |
| 音高 | `-2Hz` |
| 基础语速 | `1.06`；单句最高 `1.42` |
| 房间底噪 | 用户自备静音录音，60 秒无缝循环，RMS `-54 dBFS` |
| 母带目标 | `-18 LUFS`，真峰值不高于 `-1.5 dBTP` |

```powershell
python scripts/voice/build_narration.py `
  --plan work/<slug>/vo-plan.json `
  --room-source work/<slug>/room-tone-source.wav `
  --output outputs/<slug>/<name>-narration.wav
```

参数、计划文件和合成命令见 `scripts/voice/README.md`；编辑规则见 `.agents/skills/default-values-video/references/voiceover.md`。

## 发布 MCP

复制 `mcp.example.json` 到 MCP 客户端并改成仓库绝对路径。首次先扫码登录：

```powershell
pnpm mcp:toutiao
pnpm mcp:douyin
```

默认只存草稿。真实发布需要同时满足：

1. 环境变量 `TOUTIAO_ALLOW_PUBLISH=1` 或 `DOUYIN_ALLOW_PUBLISH=1`；
2. 工具参数 `confirm="PUBLISH"`；
3. 使用 `*_publish_package` 时，发布包已通过 G6 签收且视频 sha256 与 manifest 一致。

登录态只写入被忽略的 `work/.edge-toutiao` 与 `work/.edge-douyin`。网页自动化会随平台改版失效，首次使用先 probe 并发草稿，不要直接真实发布。

- 头条工具与选择器：`docs/toutiao-mcp.md`
- 抖音工具与边界：`docs/douyin-mcp.md`
- 发布包与官方接口现状：`docs/toutiao-publish.md`

## 目录

```text
.agents/skills/        编辑流程与 Remotion 制作规范
docs/                  头条/抖音 MCP 与发布链路说明
public/fonts/          Noto Sans/Serif SC 与 OFL 许可
scripts/mcp/           发布冒烟脚本与选择器示例
scripts/toutiao/       发布包 CLI
scripts/voice/         唯一配音链
src/v03/               V03 视觉基准源码
src/mcp/               头条/抖音 MCP
work/                  研究、分镜、抽帧、缓存（不入库）
outputs/               成片、封面、母带（不入库）
```

## 明确不包含

- 旧成片、个人录音、真实账号登录态、发布回执；
- 候选声线、本地 TTS、旧 Qwen/DashScope 脚本；
- 任何具体期节目的源码、素材、封面或逐句旁白；
- API Key、Cookie、token。

## 许可

本仓库代码与文档采用 MIT 许可，版权持有人为 CommitByRyan。字体许可与第三方说明见 `LICENSE`、`THIRD_PARTY_NOTICES.md` 和 `public/fonts/*-OFL.txt`。
