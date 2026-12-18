# 换一期怎么改

> 这是 V03 /「默认值」竖屏切片的改法，不是万物剖面主片流程。
> 万物剖面新一期从 `object-profile-video` 的 G0 开始；只有做竖屏切片、
> 且决定复用 V03 结构时，才按本文改数据。

V03 的画面逻辑与文案是耦合的。新一期**不要**从零重写组件，按下面的顺序改，
既能保住已验收的动效质量，又能换掉内容。

## 第一步：只改数据

编辑 `src/v03/story.ts`：

- `DEFAULTS`：四个默认值的 `value` / `consequence` / `burden` / `burdenDetail` /
  `control` / `controlDetail`。这是每期的核心内容。
- `DEFAULT_STRIDE`：每张卡的停留帧数。四张卡共用，改它会连带影响总时长，
  需要同步调整 `BEATS.defaults` 之后的全部节拍。
- `BEATS`：全片节拍。除非要改叙事结构，否则不要动。

改完先确认四张卡的 `consequence` 字数相近（建议 8–14 字），
否则卡片会出现一行半的尴尬换行。

## 第二步：改散落的文案

以下文案写在 `src/v03/DefaultValuesV03.tsx` 里，按段落搜索替换：

| 内容 | 搜索关键词 |
| --- | --- |
| 开场需求 | `给爸妈做一个` |
| 拉远后的判断 | `界面越轻` |
| 四张卡上方的标题 | `拆开默认值` |
| 天平段标题 | `所谓简单` |
| 天平两侧标签 | `界面：更轻` / `人：更重` |
| 印章后的判断 | `完整，只说明它能交卷` |
| 翻面后的标题 | `把这些默认值，翻出来` |
| 米白页的核心判断 | `真正的简单` |
| 定版句 | `先验收默认值` |
| 页脚版本号 | `视觉样片 0.3` |

## 第三步：换主题时才动结构

如果新一期不是「四个默认值」这个母题（例如改成「三个隐藏成本」），
需要同步调整：

1. `DEFAULTS` 的条目数，以及 `activeChapter` 的上限（当前写死为 3）。
2. `focusPose` 里相邻卡片的横向偏移（当前 430px），条目变多时要压缩。
3. `gridPose` 的四宫格布局，条目不是 4 个时要重排。
4. `DeviceBack` 的验收单行数。

这种情况建议先只做**一张关键帧**验证布局，再写动画。

## 第四步：验收

```powershell
pnpm exec remotion compositions src/index.tsx
pnpm exec remotion still src/index.tsx DefaultValuesV03 work/review/still.png --frame=420 --overwrite
pnpm exec remotion render src/index.tsx DefaultValuesV03 outputs/<new-name>.mp4
python .agents/skills/default-values-video/scripts/check_video.py outputs/<new-name>.mp4
```

抽帧帧位见 `qc-gates.md`。

## 命名

- 成片：`outputs/default-values-v0<N>-<slug>.mp4`
- 配音版：`outputs/default-values-v0<N>-<slug>-voiced.mp4`
- 抽帧：`work/review-v0<N>/`
- 验收页：`outputs/review/v0<N>.html`

不要覆盖任何已验收成片。
