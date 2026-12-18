---
name: default-values-video
description: >
  Produce or revise ToutiaoMCP explainer videos (Remotion, 1080x1920 or
  1920x1080, Chinese) without losing the approved visual quality. Use for the
  production and QC layer: storyboard handoff, motion system, 3D slab rig,
  frame extraction, rendering, voiceover, and machine-checked gates. Content
  selection, research, and scripts are owned by the object-profile-video skill.
metadata:
  short-description: Produce and QC ToutiaoMCP explainer videos
---

# 视频制作与验收（V03 基准）

本 skill 是制作与验收层，不负责选题。新一期的选题、研究、脚本和分镜由
`object-profile-video` skill 定义，完成 G0–G3 后再进入这里做 G4–G5。

视觉基准是随仓提供的 `src/v03/` 源码（52s / 1080×1920 / 30fps）。
首次使用按第 5 节渲染到 `outputs/default-values-v03-silent.mp4`，成片不入库。
V03 是画面质量下限和竖屏切片模板，不是每期题材模板。

输出规格：

- 主片：1920×1080 / 30fps / 7:30–9:00。
- 竖屏切片：1080×1920 / 30fps / 45–60s，独立构图，不从横版裁切。

## 不变量

以下五条是成片质量的下限。任何模型、任何重写都不许降低：

1. **一条视觉母体贯穿全片。** V03 是「一张极简记账界面 + 它下面四块看不见的
   承重板」。不要每段换一个新道具。
2. **画面必须解释因果，不能只复述旁白。** 「简单」要被演出成「复杂度换人承担」，
   而不是把这句话打在屏幕上。
3. **段落内必须有次级运动。** 只靠 4 次硬切撑 20 秒的动态海报不合格。
4. **文字在手机竖屏可读。** 正文 ≥ 60px，标签 ≥ 18px，任何卡片不得被画幅裁切。
5. **结尾落在可带走的判断句上。** V03 是「先验收默认值，再验收成品。」

## 流程

### 1. 先定节拍，再写画面

在当期 `story.ts` 里用 `BEATS` 固定全片节拍，所有组件只读 `BEATS`，不写魔法帧号。
V03 的节拍在 `src/v03/story.ts`；新一期放在 `src/episodes/<slug>/story.ts`。

| 段落 | 帧 | 时长 | 任务 |
| --- | --- | --- | --- |
| request | 0 | 5.5s | 一句被省略的需求 |
| reveal | 165 | 7.0s | 拉远，露出界面下的承重位置 |
| defaults | 375 | 14.5s | 四张默认值卡逐个锁定 |
| transfer | 810 | 8.0s | 天平：界面变轻，人变重 |
| verdict | 1050 | 8.0s | 「100% 完成」盖章后翻面 |
| flip | 1290 | 4.0s | 默认值翻面成为可控项 |
| insight | 1410 | 3.0s | 切米白纸张，给出核心判断 |
| lockup | 1500 | 2.0s | 定版 |

新增或调整段落时，只改 `BEATS`，并同步检查 `DEFAULT_STRIDE` 与总时长。

### 2. 用位姿驱动，不要用关键帧补丁

`ObjectPose` 是唯一的物体状态：`x y z scale rx ry rz opacity`。所有运镜都写成
「起止位姿 + `mixPose` + `segment`」。不要散落 `interpolate` 补丁。

### 3. 3D 板体的硬性规则

`Slab3D` 的旋转容器**必须显式设置 `width`**。宽度为 0 时 `transform-origin` 会落到
卡片左边缘，翻面时整张卡被甩出画外，`backface-visibility` 同时失效——这是 V03
开发中真实踩过的坑，也是旧版「卡片飞出画面」的根因。

### 4. 渲染前必须抽帧

不要直接渲染整片。先按 `references/qc-gates.md` 的帧位抽静帧，用 `view_image`
逐张看过，再渲染。首次 `remotion` 打包可能很慢，抽帧尽量合并到一次调用里。

### 5. 渲染与验收

```powershell
pnpm exec remotion compositions src/index.tsx
pnpm exec remotion still src/index.tsx DefaultValuesV03 work/v03-review/frame-0760.png --frame=760 --overwrite
pnpm exec remotion render src/index.tsx DefaultValuesV03 outputs/default-values-v03-silent.mp4
python .agents/skills/default-values-video/scripts/check_video.py outputs/default-values-v03-silent.mp4
```

编码参数已固化在 `remotion.config.ts`（H.264 / CRF 16 / `yuv420p` / BT.709），
不要在命令行重复传参。

`check_video.py` 会核验分辨率、帧率、时长、音轨、像素格式与色彩标记，
并输出关键帧联系表。任何一项不通过都不要交付。

## 配音

- 静音版与配音版是**两个独立合成**。已验收的静音成片不许被覆盖。
- 配音版优先用 `-c:v copy` 合成，保证画面与静音版逐帧一致。
- 旁白稿必须贴合 `BEATS`，在 375 / 810 / 1050 / 1290 / 1410 附近留停顿。
- 声线与 TTS 管线见 `references/voiceover.md`。
- 配音只有 `references/voiceover.md` 中一条批准声线；不得增加候选声线，也不得静默改用本地 TTS 或其他声线。

## 参考

- `references/qc-gates.md`：抽帧帧位、验收清单、常见穿帮。
- `references/voiceover.md`：声线、时长对齐、ASR 回读。
- `references/visual-system.md`：配色、字体、字号、3D 板体与运镜约定。
- `references/new-episode.md`：换一期时改哪些字段、什么时候才需要动结构。
