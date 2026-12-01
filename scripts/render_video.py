import json
import os
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

API = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/"
DB_KEY = os.environ["SUPABASE_SECRET_KEY"]
BUCKET = os.environ["B2_BUCKET_NAME"]
ENDPOINT = os.environ["B2_ENDPOINT"]
JOB_ID = os.environ["JOB_ID"]
VIDEO_ID = os.environ["VIDEO_ID"]
USER_ID = os.environ["USER_ID"]


def request_json(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        API + path,
        data=data,
        method=method,
        headers={
            "apikey": DB_KEY,
            "Content-Type": "application/json",
            "Prefer": "return=minimal",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as response:
        raw = response.read()
        return json.loads(raw) if raw else None


def download(key, destination):
    subprocess.run(["aws", "s3", "cp", "s3://" + BUCKET + "/" + key, str(destination),
                    "--endpoint-url", ENDPOINT], check=True)


def upload(source, key):
    subprocess.run(["aws", "s3", "cp", str(source), "s3://" + BUCKET + "/" + key,
                    "--endpoint-url", ENDPOINT, "--content-type", "video/mp4"], check=True)


def ass_time(seconds):
    value = max(0, int(round(float(seconds) * 100)))
    hours, value = divmod(value, 360000)
    minutes, value = divmod(value, 6000)
    secs, centis = divmod(value, 100)
    return f"{hours}:{minutes:02}:{secs:02}.{centis:02}"


def ass_escape(text):
    return str(text).replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}")


def make_ass(segments, destination):
    # Keep long words on their own; reveal the second short word at its
    # actual timestamp so paired captions do not appear ahead of narration.
    header = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,72,&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,1,0,1,4,2,2,70,70,480,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = [header]

    def clean_word(segment):
        return str(segment.get("text", "")).strip()

    def is_short(segment):
        token = "".join(ch for ch in clean_word(segment) if ch.isalnum())
        return 1 <= len(token) <= 4

    index = 0
    while index < len(segments):
        first = segments[index]
        group = [first]
        if index + 1 < len(segments) and is_short(first) and is_short(segments[index + 1]):
            pair_text = clean_word(first) + " " + clean_word(segments[index + 1])
            if len(pair_text) <= 10:
                group.append(segments[index + 1])

        begin = max(0.0, float(group[0]["start"]) - 0.03)
        finish = float(group[-1]["end"]) + 0.08
        if finish > begin:
            first_text = ass_escape(clean_word(group[0]))
            # Each caption begins with a capital so no complete caption is
            # rendered in all-lowercase; preserve the remaining source casing.
            if first_text:
                first_text = first_text[0].upper() + first_text[1:]

            if len(group) == 2:
                second = group[1]
                second_text = ass_escape(clean_word(second))
                reveal_ms = max(0, int(round((float(second["start"]) - begin) * 1000)))
                reveal_end = reveal_ms + 65
                second_text = (
                    r"{\alpha&HFF&\fscx82\fscy82"
                    + rf"\t({reveal_ms},{reveal_end},\alpha&H00&\fscx110\fscy110)"
                    + rf"\t({reveal_end},{reveal_end + 45},\fscx100\fscy100)}}"
                    + second_text
                )
                caption = first_text + " " + second_text
            else:
                caption = first_text

            if caption.strip():
                # Fast pop: 75% -> 112% -> 100% in 125ms.
                animated_caption = (
                    r"{\an2\fscx75\fscy75\alpha&H10&"
                    r"\t(0,65,\fscx112\fscy112\alpha&H00&)"
                    r"\t(65,125,\fscx100\fscy100)}"
                    + caption
                )
                lines.append(
                    "Dialogue: 0," + ass_time(begin) + "," + ass_time(finish)
                    + ",Default,,0,0,480,,"
                    + animated_caption + "\n"
                )

        index += len(group)

    destination.write_text("".join(lines), encoding="utf-8")

def callback(status, storage_key=None, error=None):
    payload = {"job_id": JOB_ID, "status": status}
    if storage_key:
        payload["storage_key"] = storage_key
    if error:
        payload["error"] = str(error)[:500]
    req = urllib.request.Request(
        os.environ["RENDER_CALLBACK_URL"],
        data=json.dumps(payload).encode(),
        method="POST",
        headers={"Content-Type": "application/json",
                 "X-RantLoop-Callback": os.environ["RENDER_CALLBACK_SECRET"]},
    )
    with urllib.request.urlopen(req, timeout=30) as response:
        if response.status >= 300:
            raise RuntimeError("Worker callback failed: " + str(response.status))


def main():
    video_rows = request_json("GET", "videos?select=id,user_id,voiceover_id,footage_asset_id,music_asset_id&user_id=eq."
                              + urllib.parse.quote(USER_ID) + "&id=eq." + urllib.parse.quote(VIDEO_ID))
    if not video_rows:
        raise RuntimeError("Video record was not found.")
    video = video_rows[0]
    request_json("PATCH", "render_jobs?id=eq." + urllib.parse.quote(JOB_ID), {"status": "running", "attempts": 1, "error": None})
    request_json("PATCH", "videos?id=eq." + urllib.parse.quote(VIDEO_ID), {"status": "rendering", "error": None})
    voice_rows = request_json("GET", "voiceovers?select=id,storage_key&user_id=eq."
                              + urllib.parse.quote(USER_ID) + "&id=eq." + urllib.parse.quote(video["voiceover_id"]))
    if not voice_rows or not voice_rows[0].get("storage_key"):
        raise RuntimeError("Voiceover audio is missing.")
    voice_key = voice_rows[0]["storage_key"]
    captions_key = voice_key.rsplit(".", 1)[0] + ".captions.json"

    settings_rows = request_json("GET", "automation_settings?select=voice_volume_db,music_volume_db&user_id=eq."
                                + urllib.parse.quote(USER_ID))
    settings = settings_rows[0] if settings_rows else {}
    voice_volume = float(settings.get("voice_volume_db") or 0)
    music_volume = float(settings.get("music_volume_db") if settings.get("music_volume_db") is not None else -18)

    footage_rows = request_json("GET", "footage_assets?select=id,storage_key,use_count&user_id=eq."
                                 + urllib.parse.quote(USER_ID) + "&enabled=eq.true&order=last_used_at.asc.nullsfirst&limit=1")
    if not footage_rows:
        raise RuntimeError("Upload at least one Roblox gameplay clip to your Backblaze B2 footage library before rendering.")
    footage = footage_rows[0]

    music_rows = request_json("GET", "music_assets?select=id,storage_key,use_count&user_id=eq."
                               + urllib.parse.quote(USER_ID) + "&enabled=eq.true&order=last_used_at.asc.nullsfirst&limit=1")
    music = music_rows[0] if music_rows else None

    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        voice = work / "voice.mp3"
        footage_file = work / "gameplay.mp4"
        captions_file = work / "captions.json"
        ass_file = work / "captions.ass"
        output = work / "final.mp4"
        download(voice_key, voice)
        download(captions_key, captions_file)
        download(footage["storage_key"], footage_file)
        segments = json.loads(captions_file.read_text(encoding="utf-8"))
        if not segments:
            raise RuntimeError("No word timestamps were returned for this voiceover.")
        make_ass(segments, ass_file)

        audio_probe = subprocess.check_output([
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(voice)
        ], text=True).strip()
        duration = max(1, float(audio_probe))
        command = ["ffmpeg", "-y", "-stream_loop", "-1", "-i", str(footage_file), "-i", str(voice)]
        if music:
            music_file = work / "music.mp3"
            download(music["storage_key"], music_file)
            command += ["-stream_loop", "-1", "-i", str(music_file)]
        # Fill a 9:16 frame, then crop equally from both sides (center crop).
        # Explicitly map only the gameplay video stream: its original audio is never used.
        video_filter = (
            "scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,"
            "crop=1080:1920:(in_w-1080)/2:(in_h-1920)/2,"
            "setsar=1,ass=" + str(ass_file)
        )
        command += ["-t", str(duration), "-vf", video_filter, "-map", "0:v:0"]
        if music:
            command += ["-filter_complex", f"[1:a]volume={voice_volume}dB[voice];[2:a]volume={music_volume}dB[music];[voice][music]amix=inputs=2:duration=first:dropout_transition=2[aout]",
                        "-map", "[aout]"]
        else:
            command += ["-af", f"volume={voice_volume}dB", "-map", "1:a:0"]
        command += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-r", "30",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k",
                    "-movflags", "+faststart", str(output)]
        subprocess.run(command, check=True)
        final_key = "videos/" + USER_ID + "/" + VIDEO_ID + ".mp4"
        upload(output, final_key)

    now = datetime.now(timezone.utc).isoformat()
    request_json("PATCH", "videos?id=eq." + urllib.parse.quote(VIDEO_ID),
                 {"footage_asset_id": footage["id"], "music_asset_id": music["id"] if music else None})
    request_json("PATCH", "footage_assets?id=eq." + urllib.parse.quote(footage["id"]),
                 {"use_count": int(footage.get("use_count") or 0) + 1, "last_used_at": now})
    if music:
        request_json("PATCH", "music_assets?id=eq." + urllib.parse.quote(music["id"]),
                     {"use_count": int(music.get("use_count") or 0) + 1, "last_used_at": now})

    # Persist the final state directly using the workflow's service-role DB key.
    # The callback remains a secondary notification; a misconfigured callback secret
    # must not leave a successfully uploaded render stuck in "running".
    request_json("PATCH", "render_jobs?id=eq." + urllib.parse.quote(JOB_ID),
                 {"status": "succeeded", "error": None})
    request_json("PATCH", "videos?id=eq." + urllib.parse.quote(VIDEO_ID),
                 {"status": "rendered", "storage_key": final_key, "error": None})
    try:
        callback("succeeded", final_key)
    except Exception as callback_error:
        print("Non-fatal callback error after successful DB update:", callback_error, file=sys.stderr)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        message = str(exc)[:500]
        try:
            request_json("PATCH", "render_jobs?id=eq." + urllib.parse.quote(JOB_ID),
                         {"status": "failed", "error": message})
            request_json("PATCH", "videos?id=eq." + urllib.parse.quote(VIDEO_ID),
                         {"status": "failed", "error": message})
        except Exception as db_error:
            print("Could not persist render failure:", db_error, file=sys.stderr)
        try:
            callback("failed", error=exc)
        except Exception as callback_error:
            print("Callback error:", callback_error, file=sys.stderr)
        raise
