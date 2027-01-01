"""Keep each original video access unit intact, with a matching 24 kHz voice."""
import concurrent.futures
import json
from pathlib import Path
import re
import struct
import subprocess
import sys


def convert(src):
    key = src.name.removesuffix(".rgba.mp4")
    if not re.fullmatch("[a-z0-9-]{1,25}", key):
        raise ValueError(key)
    data = json.loads(subprocess.check_output([
        "ffprobe", "-loglevel", "error", "-select_streams", "v:0", "-show_streams", "-of", "json", src
    ]))["streams"][0]
    if (data["codec_name"], data["pix_fmt"], data["width"], data["height"],
            data["r_frame_rate"], data["avg_frame_rate"]) != ("h264", "yuv420p", 392, 652, "30/1", "30/1"):
        raise ValueError(f"Unexpected video format for {key}")
    voice = src.parent.parent / "voices" / f"film-{key}.pcm"
    raw = subprocess.check_output([
        "ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-threads", "1", "-i", src,
        "-map", "0:a:0", "-ac", "1", "-ar", "24000", "-f", "s16le", voice,
        "-map", "0:v:0", "-c:v", "copy", "-bsf:v", "h264_mp4toannexb,h264_metadata=aud=insert",
        "-f", "h264", "pipe:1"
    ])
    # Access unit delimiters are guaranteed by the bitstream filter above.
    offsets = [m.start() for m in re.finditer(rb"\x00\x00\x00?\x01\x09", raw)]
    count = len(offsets)
    if count != int(data["nb_frames"]) or not 1 <= count <= 300 or offsets[0] != 0:
        raise ValueError(f"Invalid frame boundaries in {key}")
    offsets.append(len(raw))
    # The laugh starts 18 pictures into the first GOP. Preserve those
    # references for the decoder but don't present them or delay speech.
    visible = round(float(data["duration"]) * 30)
    preroll = count - visible
    if not 0 <= preroll <= 30 or len(raw) > 4_000_000 or abs(voice.stat().st_size - visible * 1600) > 4800:
        raise ValueError(f"Invalid duration or size for {key}")
    with src.with_name(key + ".avc").open("wb") as stream:
        stream.write(struct.pack("<II", visible, preroll))
        for start, end in zip(offsets, offsets[1:]):
            stream.write(struct.pack("<I", end - start))
            stream.write(raw[start:end])
    src.unlink()


if __name__ == "__main__":
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        list(pool.map(convert, sorted(Path(sys.argv[1]).glob("*.rgba.mp4"))))
