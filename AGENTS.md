# object-profile-studio — 万物剖面模板

## 项目是什么

「万物剖面」是一档用画面解释因果的物件解释型视频栏目。每期拆开一件普通物件，让观众看见它背后的系统、成本和代价。

固定判断：**普通不是默认，普通是被计算过的结果。**

## 内容母题

每期只拆一个物件，必须回答四个问题：

1. 这个物件为什么长这样？
2. 常识答案为什么不够？
3. 背后是谁在承担系统成本？
4. 观众能带走哪一句判断？

做不出「系统 + 代价」的选题，不做。

## 输出规格

| 轨道 | 规格 | 用途 |
| --- | --- | --- |
| 主片 | 1920×1080 / 30fps / 7:30–9:00 / H.264 / CRF 16–18 / `yuv420p` / BT.709 | 横版主片 |
| 竖屏切片 | 1080×1920 / 30fps / 45–60s | 单点引流与选题测试 |
| 视觉基准 | V03 / 52s / 1080×1920 / 30fps | 画面质量下限 |

主片和竖屏切片是两个独立 composition，不允许从横版硬裁竖版。静音版与配音版也分开保存，不许互相覆盖。

## 视觉基准

模板随仓提供 `src/v03/` 的 V03 源码与字体。首次使用先抽帧、再渲染到 `outputs/`；`outputs/` 不入库。

任何重写、换模型或重构，都不许低于 `src/v03/` 的构图、层级、运动质量与可读性。

做新片或改片前，先读 `.agents/skills/object-profile-video/SKILL.md`；进入 Remotion 制作与验收时，再读 `.agents/skills/default-values-video/SKILL.md`。

## 工作流

内容层与制作层分开，按 G0–G7 推进：

| Gate | 产物 | 通过条件 |
| --- | --- | --- |
| G0 选题 | 选题卡 | 一个物件 + 一个怪问题 + 可指认的系统/代价 |
| G1 研究 | 来源表 | 3 个一手来源 + 1 次真实采访；每个数字有出处 |
| G2 脚本 | 五段式脚本 | 15 秒钩子；8 分钟主叙事；结尾有判断 |
| G3 分镜 | 分镜表 + 3 张原创造型图 | 每张图回答一个问题，不做装饰性粒子 |
| G4 制作 | 横版主片 / 竖屏切片 | 先抽帧；`check_video.py` 全绿；不覆盖旧版 |
| G5 配音 | 独立音轨 + ASR 回读 | 48 kHz；关键词无错；静音/配音分开 |
| G6 终审 | 标题、封面、合规、版权 | 人工签字；按平台要求标注；默认不发布 |
| G7 数据 | 复盘表 | 48 小时/7 天数据与评论回流到 G0 |

G0–G3、G6–G7 的规则在 `object-profile-video` skill；G4–G5 的工艺在 `default-values-video` skill。

## 目录

- `src/v03/`：视觉基准与竖屏切片模板，不作为主片。
- `src/episodes/<slug>/`：新一期主片与竖屏切片，每期独立。
- `scripts/voice/`：唯一批准配音链与计划文件示例。
- `src/mcp/`：头条/抖音草稿优先发布 MCP。
- `scripts/toutiao/`：发布包 CLI 与内容源适配器。
- `.agents/skills/object-profile-video/`：选题、研究、脚本、分镜、发布、复盘。
- `.agents/skills/default-values-video/`：Remotion 制作、抽帧、渲染、配音、技术验收。
- `work/<slug>/`：研究包、脚本、分镜、抽帧与中间产物。
- `outputs/<slug>/`：该期成片与封面。

## 命令

```powershell
pnpm install
pnpm studio --no-open --port 3000
pnpm exec remotion compositions src/index.tsx
pnpm exec remotion still src/index.tsx DefaultValuesV03 work/v03-review/frame.png --frame=760 --overwrite
pnpm exec remotion render src/index.tsx DefaultValuesV03 outputs/default-values-v03-silent.mp4
python .agents/skills/default-values-video/scripts/check_video.py outputs/default-values-v03-silent.mp4
```

编码参数固化在 `remotion.config.ts`（H.264 / CRF 16 / `yuv420p` / BT.709），命令行不重复传参。

## 硬性约束

1. 没有「系统 + 代价」的选题不立项。
2. 没有来源的数字不进脚本；没有 3 个一手来源 + 1 次采访，不进入 G3。
3. 每期至少 3 张原创造型图；素材拼贴、装饰性粒子、无意义运镜不算解释。
4. 渲染前必须抽帧看画面；抽帧尽量合并成一次调用。
5. 交付前跑 `check_video.py`，全绿才能交付。
6. 横版、竖屏、静音、配音分开存放，不许互相覆盖。
7. 人保留角度、事实、语气和终审；AI 默认只做草稿，不得绕过发布双门禁。
8. 不使用未授权字体、音乐、影像；AI 生成内容按平台要求标注。
9. 账本、金额、实验数据必须有真实来源或明确标注为示意，不得伪装成实测。
10. 配音只使用 `scripts/voice/build_narration.py` 的唯一声线，不新增候选音色，不静默改用本地 TTS。
11. 不在文件、日志或报告中输出 API Key、Cookie、token 或密码。

## 边界

- 不追求「全自动生成视频」。自动化只负责重复劳动，判断必须留给人。
- 不为追热点牺牲事实核验；不把「工具很酷」当内容。
- 发布默认存草稿；真实发布需要环境开关、确认参数、人工复核与平台合规检查同时满足。
