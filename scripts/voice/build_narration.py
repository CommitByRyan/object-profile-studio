#!/usr/bin/env python3
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import random
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

try:
    import edge_tts
    import numpy as np
    import soundfile as sf
except ImportError as error:
    raise SystemExit(
        f"Missing Python dependency ({error}). "
        "Install scripts/voice/requirements.txt before running this script."
    ) from None


SAMPLE_RATE = 48000
VOICE = "zh-CN-YunjianNeural"
PITCH_HZ = -2.0
BASE_RATE = 1.06
MAX_RATE = 1.42
ROOM_SECONDS = 60
ROOM_RMS_DBFS = -54.0
TARGET_LUFS = -18.0
TARGET_TRUE_PEAK_DB = -1.5
SPEECH_CHAIN = (
    "highpass=f=60,volume=6dB,"
    "alimiter=limit=0.82:attack=5:release=80:level=false"
)
ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]+$")


def find_binary(explicit: str | None, env_name: str, fallback: str) -> str:
    if explicit:
        path = Path(explicit).expanduser()
        if path.exists():
            return str(path)
        raise SystemExit(f"Binary not found: {path}")
    from_env = os.environ.get(env_name)
    if from_env and Path(from_env).exists():
        return from_env
    located = shutil.which(fallback)
    if located:
        return located
    raise SystemExit(
        f"Cannot find {fallback}. Install it or set {env_name} to the executable path."
    )


def load_plan(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise SystemExit(f"Plan not found: {path}")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise SystemExit(f"Invalid plan JSON: {error}") from error

    total_seconds = float(payload.get("total_seconds", 0.0))
    if total_seconds <= 0:
        raise SystemExit("Plan total_seconds must be greater than 0.")

    raw_lines = payload.get("lines")
    if not isinstance(raw_lines, list) or not raw_lines:
        raise SystemExit("Plan must contain a non-empty lines array.")

    lines: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for position, raw in enumerate(raw_lines, start=1):
        if not isinstance(raw, dict):
            raise SystemExit(f"Line {position} must be an object.")
        line_id = str(raw.get("id", "")).strip()
        text = str(raw.get("text", "")).strip()
        tts_text = str(raw.get("tts_text", text)).strip()
        start = float(raw.get("start", -1))
        end = float(raw.get("end", -1))

        if not line_id or not ID_PATTERN.fullmatch(line_id):
            raise SystemExit(
                f"Line {position}: id must use only letters, digits, dot, dash or underscore."
            )
        if line_id in seen_ids:
            raise SystemExit(f"Duplicate line id: {line_id}")
        if not text or not tts_text:
            raise SystemExit(f"Line {line_id}: text cannot be empty.")
        if start < 0 or end <= start:
            raise SystemExit(f"Line {line_id}: invalid timing window.")
        if end > total_seconds + 1e-6:
            raise SystemExit(f"Line {line_id}: end exceeds total_seconds.")
        if end - start < 0.35:
            raise SystemExit(f"Line {line_id}: timing window is shorter than 0.35s.")

        seen_ids.add(line_id)
        lines.append(
            {
                "id": line_id,
                "text": text,
                "tts_text": tts_text,
                "start": round(start, 3),
                "end": round(end, 3),
                "window": round(end - start, 3),
            }
        )

    lines.sort(key=lambda item: (item["start"], item["id"]))
    for previous, current in zip(lines, lines[1:]):
        if previous["end"] > current["start"] + 1e-6:
            raise SystemExit(
                f"Lines {previous['id']} and {current['id']} overlap in time."
            )

    payload["total_seconds"] = round(total_seconds, 3)
    payload["lines"] = lines
    return payload


def line_cache_key(line: dict[str, Any], rate: float) -> str:
    data = {
        "engine": "edge-tts",
        "voice": VOICE,
        "pitch_hz": PITCH_HZ,
        "rate": rate,
        "tts_text": line["tts_text"],
    }
    encoded = json.dumps(data, ensure_ascii=False, sort_keys=True).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()[:14]


async def save_edge_tts(text: str, rate: float, destination: Path) -> None:
    rate_percent = round((rate - 1.0) * 100)
    communicate = edge_tts.Communicate(
        text,
        VOICE,
        rate=f"{rate_percent:+d}%",
        pitch=f"{PITCH_HZ:+.0f}Hz",
        volume="+0%",
    )
    await communicate.save(str(destination))


def decode_to_wav(ffmpeg: str, source: Path, destination: Path) -> None:
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(source),
            "-ac",
            "1",
            "-ar",
            str(SAMPLE_RATE),
            "-c:a",
            "pcm_s16le",
            str(destination),
        ],
        check=True,
    )


def trim_silence(audio: np.ndarray, sample_rate: int) -> np.ndarray:
    if audio.size == 0:
        return audio
    audio = audio - float(np.mean(audio))
    window = max(1, int(0.010 * sample_rate))
    hop = max(1, int(0.005 * sample_rate))
    envelope: list[float] = []
    for start in range(0, max(1, len(audio) - window + 1), hop):
        chunk = audio[start : start + window]
        envelope.append(float(np.sqrt(np.mean(chunk * chunk) + 1e-12)))
    if not envelope:
        return audio
    values = np.asarray(envelope, dtype=np.float32)
    threshold = max(10 ** (-48.0 / 20.0), float(np.max(values)) * 0.008)
    active = np.flatnonzero(values >= threshold)
    if active.size == 0:
        return audio
    first = max(0, int(active[0] * hop) - int(0.08 * sample_rate))
    last = min(
        len(audio),
        int(active[-1] * hop + window) + int(0.16 * sample_rate),
    )
    trimmed = audio[first:last].copy()
    fade_in = min(len(trimmed), int(0.015 * sample_rate))
    fade_out = min(len(trimmed), int(0.025 * sample_rate))
    if fade_in:
        trimmed[:fade_in] *= np.linspace(0.0, 1.0, fade_in, dtype=np.float32)
    if fade_out:
        trimmed[-fade_out:] *= np.linspace(1.0, 0.0, fade_out, dtype=np.float32)
    return trimmed


def synthesize_line(
    line: dict[str, Any],
    cache_dir: Path,
    ffmpeg: str,
) -> dict[str, Any]:
    window = float(line["window"])
    soft_limit = max(0.3, window - 0.04)
    rate = BASE_RATE
    duration = 0.0
    clip_path: Path | None = None
    attempts = 0

    for attempt in range(1, 7):
        attempts = attempt
        key = line_cache_key(line, rate)
        candidate = cache_dir / f"{line['id']}-{key}.wav"
        cached = False
        if candidate.exists() and candidate.stat().st_size > 1000:
            try:
                audio, sample_rate = sf.read(
                    candidate, dtype="float32", always_2d=False
                )
                if sample_rate == SAMPLE_RATE:
                    duration = len(audio) / SAMPLE_RATE
                    clip_path = candidate
                    cached = True
            except Exception:
                cached = False

        if not cached:
            mp3_path = cache_dir / f"{line['id']}-{key}.mp3"
            raw_path = cache_dir / f"{line['id']}-{key}-raw.wav"
            last_error = ""
            for network_attempt in range(1, 6):
                try:
                    asyncio.run(save_edge_tts(line["tts_text"], rate, mp3_path))
                    if not mp3_path.exists() or mp3_path.stat().st_size < 2000:
                        raise RuntimeError("empty edge-tts audio")
                    decode_to_wav(ffmpeg, mp3_path, raw_path)
                    raw_audio, raw_rate = sf.read(
                        raw_path, dtype="float32", always_2d=False
                    )
                    if raw_rate != SAMPLE_RATE:
                        raise RuntimeError(f"unexpected sample rate {raw_rate}")
                    if raw_audio.ndim == 2:
                        raw_audio = raw_audio.mean(axis=1)
                    trimmed = trim_silence(raw_audio.astype(np.float32), SAMPLE_RATE)
                    sf.write(
                        candidate,
                        trimmed,
                        SAMPLE_RATE,
                        subtype="PCM_16",
                    )
                    duration = len(trimmed) / SAMPLE_RATE
                    clip_path = candidate
                    last_error = ""
                    break
                except Exception as error:
                    last_error = f"{type(error).__name__}: {error}"
                    if network_attempt < 5:
                        time.sleep(min(20.0, 1.5 * network_attempt))
            if last_error:
                raise RuntimeError(
                    f"{line['id']}: edge-tts failed at rate {rate:.3f}: {last_error}"
                ) from None

        if duration <= soft_limit:
            break
        needed = rate * (duration / soft_limit) * 1.02
        next_rate = min(MAX_RATE, max(rate + 0.03, needed))
        if attempt >= 5 or next_rate <= rate + 0.005:
            break
        rate = round(next_rate, 3)

    if clip_path is None:
        raise RuntimeError(f"{line['id']}: no usable clip was produced.")
    if duration > window - 0.01:
        raise RuntimeError(
            f"{line['id']}: text needs {duration:.3f}s at the maximum allowed rate "
            f"{rate:.3f}, but its window is {window:.3f}s. Shorten the copy."
        )

    return {
        "id": line["id"],
        "text": line["text"],
        "start": line["start"],
        "end": line["end"],
        "window": line["window"],
        "rate": round(rate, 3),
        "duration": round(duration, 3),
        "attempts": attempts,
        "clip": str(clip_path),
    }


def assemble_speech(
    lines: list[dict[str, Any]],
    total_seconds: float,
    destination: Path,
) -> list[dict[str, Any]]:
    total_samples = int(round(total_seconds * SAMPLE_RATE))
    cursor = 0
    timeline: list[dict[str, Any]] = []

    with sf.SoundFile(
        destination,
        mode="w",
        samplerate=SAMPLE_RATE,
        channels=1,
        subtype="PCM_16",
        format="WAV",
    ) as output:
        for row in lines:
            clip, sample_rate = sf.read(
                row["clip"], dtype="float32", always_2d=False
            )
            if sample_rate != SAMPLE_RATE:
                raise RuntimeError(f"{row['id']}: unexpected sample rate {sample_rate}")
            if clip.ndim == 2:
                clip = clip.mean(axis=1)

            lead_in = 0.02 if row["duration"] <= row["window"] - 0.04 else 0.0
            start_seconds = row["start"] + lead_in
            start_sample = int(round(start_seconds * SAMPLE_RATE))
            if start_sample < cursor:
                raise RuntimeError(
                    f"{row['id']}: audio overlaps the previous line by "
                    f"{(cursor - start_sample) / SAMPLE_RATE:.3f}s."
                )

            silence = start_sample - cursor
            while silence > 0:
                chunk = min(silence, SAMPLE_RATE * 10)
                output.write(np.zeros(chunk, dtype=np.float32))
                silence -= chunk
            output.write(clip.astype(np.float32))
            cursor = start_sample + len(clip)
            timeline.append(
                {
                    "id": row["id"],
                    "start": row["start"],
                    "end": row["end"],
                    "audio_start": round(start_seconds, 3),
                    "audio_end": round(cursor / SAMPLE_RATE, 3),
                    "duration": round(len(clip) / SAMPLE_RATE, 3),
                    "rate": row["rate"],
                    "text": row["text"],
                }
            )

        if cursor > total_samples:
            raise RuntimeError(
                f"Speech length {cursor / SAMPLE_RATE:.3f}s exceeds total_seconds."
            )
        remaining = total_samples - cursor
        while remaining > 0:
            chunk = min(remaining, SAMPLE_RATE * 10)
            output.write(np.zeros(chunk, dtype=np.float32))
            remaining -= chunk

    return timeline


def make_room_tone(
    ffmpeg: str,
    room_source: Path,
    destination: Path,
    cache_dir: Path,
) -> dict[str, Any]:
    if not room_source.exists():
        raise SystemExit(
            f"Room source not found: {room_source}. Supply a quiet room recording."
        )

    converted = cache_dir / "room-source-48k.wav"
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(room_source),
            "-ac",
            "1",
            "-ar",
            str(SAMPLE_RATE),
            "-c:a",
            "pcm_s16le",
            str(converted),
        ],
        check=True,
    )
    source, sample_rate = sf.read(converted, dtype="float32", always_2d=False)
    if sample_rate != SAMPLE_RATE:
        raise RuntimeError(f"Room source sample rate is {sample_rate}, expected {SAMPLE_RATE}.")
    if source.ndim == 2:
        source = source.mean(axis=1)

    window = int(0.02 * sample_rate)
    hop = int(0.01 * sample_rate)
    rms: list[float] = []
    for start in range(0, len(source) - window + 1, hop):
        chunk = source[start : start + window]
        rms.append(float(np.sqrt(np.mean(chunk * chunk) + 1e-12)))
    if not rms:
        raise RuntimeError("Room source is too short.")

    db = 20 * np.log10(np.asarray(rms) + 1e-12)
    quiet = db < -45.0
    runs: list[tuple[int, int]] = []
    run_start: int | None = None
    for index, value in enumerate(quiet):
        if value and run_start is None:
            run_start = index
        if run_start is not None and (not value or index == len(quiet) - 1):
            run_end = index if not value else index + 1
            start_s = run_start * hop / sample_rate
            end_s = run_end * hop / sample_rate
            if end_s - start_s >= 0.36:
                runs.append(
                    (
                        int((start_s + 0.03) * sample_rate),
                        int((end_s - 0.03) * sample_rate),
                    )
                )
            run_start = None
    if not runs:
        raise RuntimeError(
            "No quiet runs of at least 0.36s were found in the room recording. "
            "Record a silent room without speech or music."
        )

    rng = random.Random(20261218)
    chunks: list[np.ndarray] = []
    for start, end in runs:
        length = end - start
        chunk_len = min(length, int(rng.uniform(0.34, 1.05) * sample_rate))
        offset = rng.randint(0, max(0, length - chunk_len))
        chunk = source[start + offset : start + offset + chunk_len].copy()
        chunk -= float(np.mean(chunk))
        chunks.append(chunk)

    crossfade = int(0.035 * sample_rate)
    target_len = ROOM_SECONDS * sample_rate
    seam = int(0.18 * sample_rate)
    needed = target_len + seam
    pieces: list[np.ndarray] = []
    total = 0
    while total < needed:
        chunk = chunks[rng.randrange(len(chunks))]
        if not pieces:
            pieces.append(chunk)
            total += len(chunk)
            continue
        fade = min(crossfade, len(pieces[-1]), len(chunk))
        previous = pieces[-1]
        if fade > 0:
            curve = np.linspace(0.0, np.pi / 2.0, fade, dtype=np.float32)
            previous[-fade:] = previous[-fade:] * np.cos(curve) + chunk[:fade] * np.sin(curve)
            chunk = chunk[fade:]
        pieces.append(chunk)
        total += len(chunk)

    source_bed = np.concatenate(pieces)[:needed].astype(np.float32)
    bed = np.empty(target_len, dtype=np.float32)
    bed[: target_len - seam] = source_bed[seam:target_len]
    curve = np.linspace(0.0, np.pi / 2.0, seam, dtype=np.float32)
    bed[-seam:] = (
        source_bed[target_len : target_len + seam] * np.cos(curve)
        + source_bed[:seam] * np.sin(curve)
    )
    current_rms = float(np.sqrt(np.mean(bed * bed) + 1e-12))
    bed *= 10 ** (ROOM_RMS_DBFS / 20.0) / current_rms
    sf.write(destination, bed, SAMPLE_RATE, subtype="PCM_16")
    return {
        "source": str(room_source),
        "duration_seconds": ROOM_SECONDS,
        "rms_dbfs": ROOM_RMS_DBFS,
    }


def measure_loudness(ffmpeg: str, path: Path) -> dict[str, float]:
    completed = subprocess.run(
        [
            ffmpeg,
            "-hide_banner",
            "-nostats",
            "-i",
            str(path),
            "-af",
            "loudnorm=I=-18:TP=-1.5:LRA=11:print_format=json",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    matches = re.findall(r"\{[\s\S]*?\}", completed.stderr)
    if not matches:
        raise RuntimeError("ffmpeg loudnorm did not emit measurements.")
    payload = json.loads(matches[-1])
    return {
        "input_i": float(payload["input_i"]),
        "input_tp": float(payload["input_tp"]),
        "input_lra": float(payload["input_lra"]),
    }


def render_master(
    ffmpeg: str,
    speech_path: Path,
    room_tone_path: Path,
    total_seconds: float,
    destination: Path,
    cache_dir: Path,
) -> dict[str, Any]:
    speech_mastered = cache_dir / "speech-mastered.wav"
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(speech_path),
            "-af",
            SPEECH_CHAIN,
            "-ar",
            str(SAMPLE_RATE),
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            str(speech_mastered),
        ],
        check=True,
    )
    speech_measurements = measure_loudness(ffmpeg, speech_mastered)
    gain_db = min(
        TARGET_LUFS - speech_measurements["input_i"],
        TARGET_TRUE_PEAK_DB - speech_measurements["input_tp"],
    )
    filter_complex = (
        f"[0:a]volume={gain_db:.3f}dB[speech];"
        f"[1:a]atrim=0:{total_seconds:.3f},asetpts=PTS-STARTPTS[room];"
        "[speech][room]amix=inputs=2:normalize=0:duration=first,"
        "aresample=48000,aformat=channel_layouts=stereo[out]"
    )
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(speech_mastered),
            "-stream_loop",
            "-1",
            "-i",
            str(room_tone_path),
            "-filter_complex",
            filter_complex,
            "-map",
            "[out]",
            "-t",
            f"{total_seconds:.3f}",
            "-c:a",
            "pcm_s16le",
            str(destination),
        ],
        check=True,
    )
    master_measurements = measure_loudness(ffmpeg, destination)
    if master_measurements["input_tp"] > TARGET_TRUE_PEAK_DB + 0.05:
        raise RuntimeError(
            f"Master true peak {master_measurements['input_tp']:.2f} dBTP exceeds "
            f"{TARGET_TRUE_PEAK_DB:.2f} dBTP."
        )
    if not (-18.7 <= master_measurements["input_i"] <= -17.3):
        raise RuntimeError(
            f"Master loudness {master_measurements['input_i']:.2f} LUFS is outside "
            "the accepted -18 LUFS window."
        )
    return {
        "speech_pre_gain": speech_measurements,
        "gain_db": round(gain_db, 3),
        "speech_chain": SPEECH_CHAIN,
        "master": master_measurements,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description=(
            "Build the single approved narration master from a timed JSON plan. "
            "Voice, pitch, speed ceiling, room level and loudness are fixed."
        )
    )
    parser.add_argument("--plan", required=True, help="Timed narration plan JSON.")
    parser.add_argument("--room-source", required=True, help="Quiet room recording WAV.")
    parser.add_argument("--output", required=True, help="48 kHz stereo master WAV.")
    parser.add_argument("--cache-dir", help="Cache directory; defaults next to output.")
    parser.add_argument("--ffmpeg", help="Path to ffmpeg.")
    args = parser.parse_args()

    plan_path = Path(args.plan).resolve()
    output_path = Path(args.output).resolve()
    room_source = Path(args.room_source).resolve()
    cache_dir = (
        Path(args.cache_dir).resolve()
        if args.cache_dir
        else output_path.parent / ".voice-cache"
    )
    cache_dir.mkdir(parents=True, exist_ok=True)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg = find_binary(args.ffmpeg, "FFMPEG_BIN", "ffmpeg")

    plan = load_plan(plan_path)
    total_seconds = plan["total_seconds"]

    rows = [synthesize_line(line, cache_dir, ffmpeg) for line in plan["lines"]]
    speech_path = cache_dir / "speech-raw.wav"
    timeline = assemble_speech(rows, total_seconds, speech_path)

    room_tone_path = cache_dir / "room-tone-60s.wav"
    room = make_room_tone(ffmpeg, room_source, room_tone_path, cache_dir)
    master_info = render_master(
        ffmpeg,
        speech_path,
        room_tone_path,
        total_seconds,
        output_path,
        cache_dir,
    )

    metadata = {
        "engine": "edge-tts",
        "voice": VOICE,
        "pitch_hz": PITCH_HZ,
        "base_rate": BASE_RATE,
        "max_rate": MAX_RATE,
        "room": room,
        "target_lufs": TARGET_LUFS,
        "target_true_peak_db": TARGET_TRUE_PEAK_DB,
        "total_seconds": total_seconds,
        "title": plan.get("title", ""),
        "output": str(output_path),
        "audio": master_info,
        "lines": timeline,
    }
    metadata_path = output_path.with_suffix(output_path.suffix + ".json")
    metadata_path.write_text(
        json.dumps(metadata, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    summary = {
        "output": str(output_path),
        "metadata": str(metadata_path),
        "seconds": total_seconds,
        "lines": len(timeline),
        "voice": VOICE,
        "lufs": master_info["master"]["input_i"],
        "true_peak_db": master_info["master"]["input_tp"],
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as error:
        print(f"error: {error}", file=sys.stderr)
        raise SystemExit(1) from error
