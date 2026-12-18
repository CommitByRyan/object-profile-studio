# 唯一批准配音链

本目录把逐句时间窗渲染为 48 kHz 立体声 PCM 母带。声线、音高、语速上限、底噪和响度均已固定，不提供候选声线。

## 固定参数

| 参数 | 值 |
| --- | --- |
| 引擎 | `edge-tts` 云端神经网络 TTS |
| 音色 | `zh-CN-YunjianNeural` |
| 音高 | `-2Hz` |
| 基础语速 | `1.06`（`+6%`） |
| 单句最高语速 | `1.42`（`+42%`） |
| 房间底噪 | 用户自备静音录音生成的 60 秒无缝循环，RMS `-54 dBFS` |
| 语音处理 | `highpass=f=60,volume=6dB,alimiter=limit=0.82:attack=5:release=80:level=false` |
| 母带目标 | `-18 LUFS`，真峰值不高于 `-1.5 dBTP` |

## 运行前检查

- 已安装 Python 3.11+、FFmpeg 和本目录依赖；脚本不会自动安装依赖。
- 已准备一段只有房间底噪、没有讲话和音乐的录音，建议 5–15 秒。
- `edge-tts` 需要联网；不可联网时脚本会报错，不会静默改用本地 TTS。

```powershell
python -c "import edge_tts, numpy, soundfile"
pip install -r scripts/voice/requirements.txt
```

## 计划文件

复制 `plan.example.json` 到 `work/<slug>/vo-plan.json`。每句必须提供唯一 `id`、互不重叠的 `start` / `end` 秒数，以及 `text`。数字、缩写或专有名词需要特殊读法时，单写 `tts_text`；`text` 保留给字幕和 ASR 回读。

```json
{
  "title": "第 01 期",
  "total_seconds": 480,
  "lines": [
    {"id": "L001", "start": 1.0, "end": 4.2, "text": "第一句旁白。"},
    {"id": "L002", "start": 4.8, "end": 8.0, "text": "第二句旁白。", "tts_text": "第二句旁白。"}
  ]
}
```

脚本只在单句超出时间窗时提高语速，最高 `1.42`；到上限仍放不下就报错，要求删文案，不做拉伸或变调补丁。

## 生成母带

```powershell
python scripts/voice/build_narration.py `
  --plan work/<slug>/vo-plan.json `
  --room-source work/<slug>/room-tone-source.wav `
  --output outputs/<slug>/<name>-narration.wav
```

可选项只有：

- `--cache-dir <dir>`：逐句缓存目录，默认放在输出旁的 `.voice-cache/`。
- `--ffmpeg <path>`：指定 FFmpeg；也可设置环境变量 `FFMPEG_BIN`。

成功后会生成母带和同名 `.wav.json`，记录逐句语速、落点、房间底噪与最终响度。

## 合成视频

画面必须与已验收静音版逐帧一致，因此只复制视频流：

```powershell
ffmpeg -i outputs/<slug>/<silent>.mp4 `
  -i outputs/<slug>/<name>-narration.wav `
  -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest `
  outputs/<slug>/<voiced>.mp4
```

## 交付前

1. 用 `ffprobe` 确认音频存在、48 kHz、立体声、总时长匹配。
2. 对成片做 ASR 回读，核对物件名、数字、单位、专有名词和结尾判断句。
3. 静音版、配音版、横版、竖版分别保存，不互相覆盖。
