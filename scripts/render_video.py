import json
import re
import os
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from io import BytesIO
from PIL import Image, ImageDraw, ImageFont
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


def emoji_asset_path(emoji):
    # Genuine Apple/iOS emoji PNGs must be supplied by the user and stored
    # locally. Never silently substitute Android, Noto, or Twemoji artwork.
    codepoints = [f"{ord(char):x}" for char in emoji if ord(char) not in (0xFE0E, 0xFE0F)]
    filename = "-".join(codepoints) + ".png"
    path = Path(__file__).resolve().parent.parent / "assets" / "ios-emojis" / filename
    if not path.is_file():
        raise RuntimeError(
            "Missing Apple/iOS emoji asset: assets/ios-emojis/" + filename
            + ". Add the transparent PNG asset before rendering caption emojis."
        )
    return path


EMOJI_STORAGE_FILES = {
    "😔": "pensive-face_1f614.png",
    "🥀": "wilted-flower_1f940.png",
    "🙏🏻": "folded-hands_light-skin-tone_1f64f-1f3fb_1f3fb.png",
    "😭": "loudly-crying-face_1f62d.png",
    "💀": "skull_1f480.png",
    "🤣": "rolling-on-the-floor-laughing_1f923.png",
    "✌🏻": "victory-hand_light-skin-tone_270c-1f3fb_1f3fb.png",
}
EMOJI_IMAGE_CACHE = {}


def make_emoji_overlay(emoji, destination):
    filename = EMOJI_STORAGE_FILES.get(emoji)
    if not filename:
        raise RuntimeError(f"Emoji {emoji!r} is not in the approved RantLoop asset set.")

    if emoji not in EMOJI_IMAGE_CACHE:
        storage_url = (
            os.environ["SUPABASE_URL"].rstrip("/")
            + "/storage/v1/object/authenticated/rantloop-assets/"
            + urllib.parse.quote(filename, safe="")
        )
        request = urllib.request.Request(
            storage_url,
            headers={
                "apikey": DB_KEY,
                "Authorization": "Bearer " + DB_KEY,
            },
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            EMOJI_IMAGE_CACHE[emoji] = response.read()

    emoji_image = Image.open(BytesIO(EMOJI_IMAGE_CACHE[emoji])).convert("RGBA")
    emoji_image = emoji_image.resize((96, 96), Image.Resampling.LANCZOS)
    emoji_image.save(destination, format="PNG")


def make_ass(segments, destination, emoji_cues=None):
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
Style: Default,DejaVu Sans,80,&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,1,0,1,4,2,2,70,70,576,1
Style: CTA,DejaVu Sans,94,&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,1,0,1,5,2,5,70,70,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = [header]
    emoji_by_word = {}
    for cue in (emoji_cues or []):
        if isinstance(cue, dict):
            word = normalize_anchor_word(cue.get("word", ""))
            emoji = str(cue.get("emoji", "")).strip()
            if word and emoji:
                emoji_by_word[word] = emoji

    # Match the bold DejaVu Sans face used by the ASS style for word placement.
    font_path = subprocess.check_output(
        ["fc-match", "-f", "%{file}", "DejaVu Sans:style=Bold"], text=True
    ).strip()
    caption_font = ImageFont.truetype(font_path, 80)
    emoji_overlays = []

    # Find the fixed CTA in Fish Audio's word timestamps. CTA captions use
    # their own larger style, centred on both axes.
    cta_tokens = ["want", "to", "make", "such", "roblox", "rant", "videos",
                  "on", "autopilot", "comment", "roblox"]
    flattened = []
    for segment_index, segment in enumerate(segments):
        for token in str(segment.get("text", "")).split():
            normalized = normalize_anchor_word(token)
            if normalized:
                flattened.append((normalized, segment_index))
    cta_segment_start = cta_segment_end = None
    for token_start in range(len(flattened) - len(cta_tokens) + 1):
        window = flattened[token_start:token_start + len(cta_tokens)]
        if [token for token, _ in window] == cta_tokens:
            cta_segment_start = window[0][1]
            cta_segment_end = window[-1][1]
            break

    def caption_word(segment):
        return normalize_anchor_word(segment.get("text", ""))

    def clean_word(segment):
        return str(segment.get("text", "")).strip()

    def is_short(segment):
        token = "".join(ch for ch in clean_word(segment) if ch.isalnum())
        return 1 <= len(token) <= 4

    index = 0
    while index < len(segments):
        first = segments[index]
        group = [first]
        is_cta = cta_segment_start is not None and cta_segment_start <= index <= cta_segment_end
        if index + 1 < len(segments) and is_short(first) and is_short(segments[index + 1]):
            next_is_cta = cta_segment_start is not None and cta_segment_start <= index + 1 <= cta_segment_end
            pair_text = clean_word(first) + " " + clean_word(segments[index + 1])
            if next_is_cta == is_cta and len(pair_text) <= 10:
                group.append(segments[index + 1])

        begin = max(0.0, float(group[0]["start"]) - 0.02)
        finish = float(group[-1]["end"])
        next_index = index + len(group)
        if next_index < len(segments):
            next_begin = max(0.0, float(segments[next_index]["start"]) - 0.02)
            finish = min(finish, next_begin)
        if finish > begin:
            display_words = [clean_word(segment) for segment in group]
            if is_cta:
                display_words = ["ROBLOX" if normalize_anchor_word(word) == "roblox" else word
                                 for word in display_words]
            if display_words and display_words[0]:
                display_words[0] = display_words[0][0].upper() + display_words[0][1:]
            caption = " ".join(ass_escape(word) for word in display_words)
            style_name = "CTA" if is_cta else "Default"

            if caption.strip():
                alignment_override = r"\an5" if is_cta else r"\an2"
                animated_caption = (
                    "{" + alignment_override + r"\fscx75\fscy75\alpha&H10&"
                    r"\t(0,65,\fscx112\fscy112\alpha&H00&)"
                    r"\t(65,125,\fscx100\fscy100)}"
                    + caption
                )
                lines.append(
                    "Dialogue: 0," + ass_time(begin) + "," + ass_time(finish)
                    + "," + style_name + ",,0,0,0,,"
                    + animated_caption + "\n"
                )

                # Build a separate colour image for each emoji cue. Calculate
                # its x-position from the actual rendered caption word widths.
                total_width = caption_font.getlength(" ".join(display_words))
                left = (1080 - total_width) / 2
                for word_index, segment in enumerate(group):
                    emoji = emoji_by_word.get(caption_word(segment))
                    if not emoji:
                        continue
                    prefix = " ".join(display_words[:word_index])
                    prefix_width = caption_font.getlength(prefix + (" " if prefix else ""))
                    word_width = caption_font.getlength(display_words[word_index])
                    # Put the emoji after the WHOLE caption phrase, never
                    # between words. All words in this caption group appear together.
                    emoji_size = 112
                    emoji_gap = 14
                    combined_width = total_width + emoji_gap + emoji_size
                    emoji_x = int(round((1080 - combined_width) / 2 + total_width + emoji_gap))
                    emoji_overlays.append({
                        "emoji": emoji,
                        "x": emoji_x,
                        "start": begin,
                        "end": finish,
                    })

        index += len(group)

    destination.write_text("".join(lines), encoding="utf-8")
    return emoji_overlays

def normalize_anchor_word(value):
    return "".join(character.lower() for character in str(value) if character.isalnum())


def resolve_caption_anchor_end(segments, anchor):
    # Treat punctuation as separators in both the timeline anchor and Fish
    # Audio's word captions. This makes "thumbs-up" match "thumbs up",
    # and handles commas, apostrophes, quotes, and caption punctuation.
    wanted = re.findall(r"[a-z0-9]+", str(anchor).lower())
    if not wanted:
        raise RuntimeError("An SFX after_text anchor is empty.")

    caption_words = []
    for segment in segments:
        end = float(segment["end"])
        for word in str(segment.get("text", "")).lower().split():
            normalized = re.findall(r"[a-z0-9]+", word)
            for token in normalized:
                caption_words.append((token, end))

    match_end = None
    width = len(wanted)
    for start in range(len(caption_words) - width + 1):
        if [word for word, _ in caption_words[start:start + width]] == wanted:
            match_end = caption_words[start + width - 1][1]

    if match_end is None:
        raise RuntimeError("Could not match SFX anchor in Fish Audio captions: " + str(anchor))
    return match_end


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
    video_rows = request_json("GET", "videos?select=id,user_id,script_id,voiceover_id,footage_asset_id,music_asset_id&user_id=eq."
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

    settings_rows = request_json("GET", "automation_settings?select=voice_volume_db,music_volume_db,master_volume_percent&user_id=eq."
                                + urllib.parse.quote(USER_ID))
    settings = settings_rows[0] if settings_rows else {}
    voice_volume = float(settings.get("voice_volume_db") if settings.get("voice_volume_db") is not None else 0)
    music_volume = float(settings.get("music_volume_db") if settings.get("music_volume_db") is not None else -18)
    master_percent = min(200.0, max(50.0, float(
        settings.get("master_volume_percent") if settings.get("master_volume_percent") is not None else 150
    )))
    master_gain = master_percent / 100.0
    print(
        f"Audio mix settings: voice={voice_volume:.1f} dB, "
        f"music={music_volume:.1f} dB, master={master_percent:.0f}%",
        file=sys.stderr
    )

    footage_rows = request_json("GET", "footage_assets?select=id,storage_key,use_count&user_id=eq."
                                 + urllib.parse.quote(USER_ID) + "&enabled=eq.true&order=last_used_at.asc.nullsfirst&limit=1")
    if not footage_rows:
        raise RuntimeError("Upload at least one Roblox gameplay clip to your Backblaze B2 footage library before rendering.")
    footage = footage_rows[0]

    music_rows = request_json("GET", "music_assets?select=id,storage_key,use_count&user_id=eq."
                               + urllib.parse.quote(USER_ID) + "&enabled=eq.true&order=last_used_at.asc.nullsfirst&limit=1")
    music = music_rows[0] if music_rows else None

    script_rows = request_json("GET", "scripts?select=edit_timeline&id=eq."
                                + urllib.parse.quote(video["script_id"]) + "&user_id=eq." + urllib.parse.quote(USER_ID))
    timeline = (script_rows[0].get("edit_timeline") or {}) if script_rows else {}
    # Meme-image overlays are intentionally paused while SFX timing is being tuned.
    # Ignore legacy overlay cues even if an older script still contains them.
    overlay_cues = []
    sfx_cues = timeline.get("sound_effects", []) if isinstance(timeline, dict) else []
    meme_rows = request_json("GET", "meme_assets?select=id,storage_key,original_name,content_type,use_count&user_id=eq."
                             + urllib.parse.quote(USER_ID) + "&enabled=eq.true&limit=200")
    sfx_rows = request_json("GET", "sfx_assets?select=id,storage_key,original_name,content_type,use_count&user_id=eq."
                            + urllib.parse.quote(USER_ID) + "&enabled=eq.true&limit=200")
    meme_by_id = {asset["id"]: asset for asset in meme_rows}
    sfx_by_id = {asset["id"]: asset for asset in sfx_rows}
    selected_overlays = []
    selected_sfx = []
    for cue in overlay_cues:
        if not isinstance(cue, dict) or cue.get("asset_id") not in meme_by_id:
            continue
        try:
            start = max(0.0, float(cue.get("start_seconds", 0)))
            length = min(4.0, max(0.2, float(cue.get("duration_seconds", 1.4))))
            scale = min(0.9, max(0.25, float(cue.get("scale", 0.72))))
        except (TypeError, ValueError):
            continue
        selected_overlays.append({"asset": meme_by_id[cue["asset_id"]], "start": start,
                                  "duration": length, "scale": scale,
                                  "position": cue.get("position", "center")})
    if not isinstance(sfx_cues, list):
        raise RuntimeError("The script sound_effects timeline must be an array.")
    for cue in sfx_cues:
        if not isinstance(cue, dict):
            raise RuntimeError("A sound-effect cue is malformed.")
        asset_id = cue.get("asset_id")
        if asset_id not in sfx_by_id:
            raise RuntimeError("Sound-effect cue references a missing or disabled asset ID: " + str(asset_id))
        after_text = str(cue.get("after_text") or "").strip()
        try:
            if after_text:
                start = None
                offset = max(0.0, float(cue.get("offset_seconds", 0.10)))
            else:
                start = max(0.0, float(cue["start_seconds"]))
                offset = 0.0
            volume = min(1.0, max(0.05, float(cue.get("volume", 0.65))))
        except (KeyError, TypeError, ValueError):
            raise RuntimeError("A sound-effect cue needs a valid after_text anchor or start_seconds value.")
        selected_sfx.append({"asset": sfx_by_id[asset_id], "start": start,
                             "after_text": after_text or None, "offset": offset,
                             "volume": volume})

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
        emoji_overlays = make_ass(segments, ass_file, [])
        for cue in selected_sfx:
            if cue["after_text"]:
                cue["start"] = resolve_caption_anchor_end(segments, cue["after_text"]) + cue["offset"]
        selected_sfx.sort(key=lambda cue: cue["start"])

        audio_probe = subprocess.check_output([
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(voice)
        ], text=True).strip()
        duration = max(1, float(audio_probe))
        command = ["ffmpeg", "-y", "-stream_loop", "-1", "-i", str(footage_file), "-i", str(voice)]
        next_input = 2
        if music:
            music_file = work / "music.mp3"
            download(music["storage_key"], music_file)
            command += ["-stream_loop", "-1", "-i", str(music_file)]
            music_input = next_input
            next_input += 1
        else:
            music_input = None

        overlay_inputs = []
        for number, cue in enumerate(selected_overlays):
            asset = cue["asset"]
            extension = Path(asset.get("original_name") or "").suffix.lower()
            media_file = work / ("meme_" + str(number) + (extension or (".gif" if asset.get("content_type") == "image/gif" else ".png")))
            download(asset["storage_key"], media_file)
            if asset.get("content_type") == "image/gif":
                command += ["-ignore_loop", "0", "-i", str(media_file)]
            else:
                command += ["-loop", "1", "-framerate", "30", "-i", str(media_file)]
            overlay_inputs.append(next_input)
            next_input += 1

        sfx_inputs = []
        for number, cue in enumerate(selected_sfx):
            asset = cue["asset"]
            extension = Path(asset.get("original_name") or "").suffix.lower() or ".mp3"
            sfx_file = work / ("sfx_" + str(number) + extension)
            download(asset["storage_key"], sfx_file)
            sfx_duration_probe = subprocess.check_output([
                "ffprobe", "-v", "error", "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1", str(sfx_file)
            ], text=True).strip()
            cue["duration"] = max(0.01, float(sfx_duration_probe))
            command += ["-i", str(sfx_file)]
            sfx_inputs.append(next_input)
            next_input += 1

        emoji_inputs = []
        for number, cue in enumerate(emoji_overlays):
            emoji_file = work / ("caption_emoji_" + str(number) + ".png")
            make_emoji_overlay(cue["emoji"], emoji_file)
            command += ["-loop", "1", "-framerate", "30", "-i", str(emoji_file)]
            emoji_inputs.append(next_input)
            next_input += 1

        # Play each SFX asset to its real end. duration_seconds in the timeline
        # is a legacy hint and must never truncate a spoken reaction such as Tuco.
        output_duration = max(
            duration,
            max((cue["start"] + cue["duration"] for cue in selected_sfx), default=duration)
        )
        print("Resolved SFX cues:", [
            {"asset": cue["asset"].get("original_name"), "start": round(cue["start"], 3),
             "file_duration": round(cue["duration"], 3)}
            for cue in selected_sfx
        ], file=sys.stderr)

        # The footage audio is intentionally excluded. Captions and all visual
        # overlays are composed into a single mapped video stream.
        filters = [
            "[0:v]scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,"
            "crop=1080:1920:(in_w-1080)/2:(in_h-1920)/2,setsar=1,ass=" + str(ass_file) + "[base]"
        ]
        current_video = "base"
        position_exprs = {
            "center": ("(W-w)/2", "(H-h)/2"),
            "top": ("(W-w)/2", "H*0.12"),
            "bottom": ("(W-w)/2", "H-h-220"),
            "left": ("40", "(H-h)/2"),
            "right": ("W-w-40", "(H-h)/2"),
        }
        for number, (cue, input_index) in enumerate(zip(selected_overlays, overlay_inputs)):
            start = cue["start"]
            length = cue["duration"]
            end = start + length
            target_width = 810
            pos_x, pos_y = position_exprs["center"]
            label = "meme" + str(number)
            out_label = "v" + str(number)
            # Fast 110% -> 100% entrance, then hold fully visible for 0.1s.
            # Fade smoothly over the remainder of the cue; no strobing.
            fade_duration = max(0.1, length - 0.1)
            filters.append(
                f"[{input_index}:v]setpts=PTS-STARTPTS,"
                f"scale=w='{target_width}*(1.10-0.10*min(t/0.12,1))':h=-1:eval=frame,"
                f"format=rgba,fade=t=out:st=0.1:d={fade_duration}:alpha=1,"
                f"setpts=PTS+{start}/TB[{label}]"
            )
            filters.append(
                f"[{current_video}][{label}]overlay=x='{pos_x}':y='{pos_y}':"
                f"enable='between(t,{start},{end})':eof_action=pass[{out_label}]"
            )
            current_video = out_label
        for number, (cue, input_index) in enumerate(zip(emoji_overlays, emoji_inputs)):
            start = cue["start"]
            end = cue["end"]
            label = "emoji" + str(number)
            out_label = "ve" + str(number)
            x = int(round(cue["x"]))
            filters.append(
                f"[{input_index}:v]format=rgba,"
                f"scale=w='112*(0.68+0.32*min(max((t-{start})/0.10,0),1))':"
                f"h='112*(0.68+0.32*min(max((t-{start})/0.10,0),1))':eval=frame,"
                f"setpts=PTS-STARTPTS+{start}/TB[{label}]"
            )
            filters.append(
                f"[{current_video}][{label}]overlay=x={x}:y=1255:"
                f"enable='between(t,{start},{end})':eof_action=pass[{out_label}]"
            )
            current_video = out_label
        filters.append(f"[{current_video}]null[vout]")

        audio_labels = []
        filters.append(f"[1:a]volume={voice_volume}dB[voice]")
        audio_labels.append("[voice]")
        if music_input is not None:
            filters.append(f"[{music_input}:a]volume={music_volume}dB[music]")
            audio_labels.append("[music]")
        for number, (cue, input_index) in enumerate(zip(selected_sfx, sfx_inputs)):
            label = "sfx" + str(number)
            # Use an actual silent lead-in rather than offsetting audio PTS.
            # This makes the effect's position unambiguous when amix combines
            # it with narration/music, including on different audio timebases.
            delay_ms = max(0, int(round(cue["start"] * 1000)))
            # Delay each effect on its own audio timeline, then pad/trim it
            # to the narration duration. This keeps late cues from collapsing
            # to t=0 when FFmpeg mixes streams with different input durations.
            filters.append(
                f"[{input_index}:a]asetpts=PTS-STARTPTS,adelay=delays={delay_ms}:all=1,"
                f"apad=whole_dur={output_duration},atrim=duration={output_duration},"
                f"asetpts=PTS-STARTPTS,volume={cue['volume']}[{label}]"
            )
            audio_labels.append("[" + label + "]")
        # Respect the user-selected dB levels without FFmpeg's default
        # amix normalization (which divides the combined signal by input count).
        # Apply the master gain once, then use a true-peak ceiling to avoid clipping.
        filters.append(
            "".join(audio_labels)
            + f"amix=inputs={len(audio_labels)}:duration=longest:dropout_transition=0:normalize=0,"
            + f"volume={master_gain:.3f},alimiter=limit=0.95:level=disabled[aout]"
        )
        command += ["-filter_complex", ";".join(filters), "-t", str(output_duration),
                    "-map", "[vout]", "-map", "[aout]",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-r", "30",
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
    for cue in selected_overlays:
        asset = cue["asset"]
        request_json("PATCH", "meme_assets?id=eq." + urllib.parse.quote(asset["id"]),
                     {"use_count": int(asset.get("use_count") or 0) + 1, "last_used_at": now})
    for cue in selected_sfx:
        asset = cue["asset"]
        request_json("PATCH", "sfx_assets?id=eq." + urllib.parse.quote(asset["id"]),
                     {"use_count": int(asset.get("use_count") or 0) + 1, "last_used_at": now})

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
