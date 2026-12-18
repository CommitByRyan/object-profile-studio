"""Machine-check a rendered Default Values video and emit a contact sheet."""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path


def find_binary(name: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    local = Path.home() / "AppData" / "Local" / "ffmpeg" / "bin" / f"{name}.exe"
    if local.exists():
        return str(local)
    raise SystemExit(f"required binary not found: {name}")


def probe(ffprobe: str, video: Path) -> dict:
    result = subprocess.run(
        [
            ffprobe,
            "-v",
            "error",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
            str(video),
        ],
        capture_output=True,
        text=True,
        check=True,
        encoding="utf-8",
    )
    return json.loads(result.stdout)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("video", type=Path)
    parser.add_argument("--expect-audio", choices=["yes", "no"], default="no")
    parser.add_argument("--width", type=int, default=1080)
    parser.add_argument("--height", type=int, default=1920)
    parser.add_argument("--fps", type=float, default=30.0)
    parser.add_argument("--duration", type=float, default=52.0)
    parser.add_argument(
        "--frames",
        default="2,7,11,14,17,21,23,25,27,30,35,37,38,41,43,47,49,51.5",
    )
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    ffprobe = find_binary("ffprobe")
    ffmpeg = find_binary("ffmpeg")
    data = probe(ffprobe, args.video)
    streams = data.get("streams", [])
    video_streams = [s for s in streams if s.get("codec_type") == "video"]
    audio_streams = [s for s in streams if s.get("codec_type") == "audio"]
    fmt = data.get("format", {})

    failures: list[str] = []
    checks: list[tuple[str, str, bool]] = []

    def check(label: str, actual, expected, ok: bool) -> None:
        checks.append((label, str(actual), ok))
        if not ok:
            failures.append(f"{label}: expected {expected}, got {actual}")

    if not video_streams:
        print("FAIL: no video stream")
        return 1

    vs = video_streams[0]
    check("width", vs.get("width"), args.width, vs.get("width") == args.width)
    check("height", vs.get("height"), args.height, vs.get("height") == args.height)
    num, _, den = (vs.get("r_frame_rate") or "0/1").partition("/")
    try:
        actual_fps = float(num) / float(den or 1)
    except ValueError:
        actual_fps = 0.0
    check("fps", f"{actual_fps:.3f}", args.fps, abs(actual_fps - args.fps) < 0.01)
    duration = float(fmt.get("duration") or 0)
    check("duration", f"{duration:.3f}", args.duration, abs(duration - args.duration) <= 0.05)
    check(
        "pix_fmt",
        vs.get("pix_fmt"),
        "yuv420p",
        vs.get("pix_fmt") == "yuv420p",
    )
    check(
        "color_space",
        vs.get("color_space"),
        "bt709",
        vs.get("color_space") == "bt709",
    )
    check(
        "audio",
        "present" if audio_streams else "absent",
        "present" if args.expect_audio == "yes" else "absent",
        bool(audio_streams) == (args.expect_audio == "yes"),
    )
    if audio_streams:
        check(
            "audio_rate",
            audio_streams[0].get("sample_rate"),
            "48000",
            audio_streams[0].get("sample_rate") == "48000",
        )

    out_dir = args.out or (args.video.parent / "review" / args.video.stem)
    out_dir.mkdir(parents=True, exist_ok=True)

    frames: list[Path] = []
    for raw in [f.strip() for f in args.frames.split(",") if f.strip()]:
        if float(raw) >= duration:
            continue
        stamp = raw.replace(".", "_")
        target = out_dir / f"frame-{stamp}s.png"
        result = subprocess.run(
            [
                ffmpeg,
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-ss",
                raw,
                "-i",
                str(args.video),
                "-frames:v",
                "1",
                str(target),
            ],
            capture_output=True,
            text=True,
        )
        if result.returncode == 0 and target.exists():
            frames.append(target)

    sheet = out_dir / "contact-sheet.png"
    try:
        from PIL import Image, ImageDraw

        landscape = int(args.width) >= int(args.height)
        thumb_w, thumb_h = (384, 216) if landscape else (216, 384)
        label_h = 20
        thumbs = []
        for frame in frames:
            with Image.open(frame) as img:
                thumbs.append(img.convert("RGB").resize((thumb_w, thumb_h)))
        cols = 4 if landscape else 6
        rows = (len(thumbs) + cols - 1) // cols
        canvas = Image.new(
            "RGB",
            (cols * thumb_w, rows * (thumb_h + label_h)),
            (12, 13, 12),
        )
        draw = ImageDraw.Draw(canvas)
        for index, thumb in enumerate(thumbs):
            x = (index % cols) * thumb_w
            y = (index // cols) * (thumb_h + label_h)
            canvas.paste(thumb, (x, y))
            draw.text(
                (x + 6, y + thumb_h + 3),
                frames[index].stem,
                fill=(230, 226, 214),
            )
        canvas.save(sheet)
    except ImportError:
        sheet = None  # type: ignore[assignment]

    print(f"video: {args.video}")
    for label, actual, ok in checks:
        print(f"{'PASS' if ok else 'FAIL'}  {label:<12} {actual}")
    if sheet:
        print(f"frames: {out_dir}")
        print(f"sheet:  {sheet}")
    else:
        print(f"frames: {out_dir} (contact sheet skipped: Pillow not installed)")
    if failures:
        print("\n".join(failures))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
