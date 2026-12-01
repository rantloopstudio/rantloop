# RantLoop Editing Director Instructions

Use this when creating each Roblox-rant / internet-story script.

## Asset inventory (required before writing edit cues)
Read enabled rows for this user's public.meme_assets and public.sfx_assets tables. Select only id, original_name, content_type, enabled. Use only rows where enabled=true. Treat original_name as the human-readable asset label. Filenames should describe the reaction or sound (for example, shocked_reaction.gif, side_eye.png, impact.mp3, whoosh.wav). Never invent an asset, asset ID, filename, or storage path. If a library is empty or no asset fits, leave that cue type empty.

## Editorial rules
- Use memes as visual punchlines, reaction punctuation, or contrast on a specific reveal. Do not decorate every sentence.
- Usually use 1–3 meme moments in a 35–50 second script. Use fewer when the story does not call for them.
- Place a meme at the reveal, absurd detail, unexpected reversal, or strongest reaction beat—not randomly between sentences.
- Avoid covering captions or obscuring gameplay for long. Use center, top, bottom, left, or right positions; default to center for a quick reaction, and top/bottom when captions occupy the lower center.
- The renderer automatically gives every meme a quick 110% → 100% pop and starts fading it out immediately as it appears. Do not request extra flashing or strobing effects.
- Use sound effects sparingly: generally 1–3 per script maximum. An impact belongs on a genuine reveal or punchline; a whoosh belongs on a meaningful transition. Never add sound just to fill silence.
- Keep SFX beneath narration (normally volume 0.45–0.70) and avoid stacking several effects on one moment or obscuring important speech.
- Use only the uploaded assets in the user's libraries. Do not source or invent additional memes or sound files.

## Timing
- All timestamps are seconds from the beginning of the narration audio, not wall-clock time.
- Estimate cue timing from the narration's spoken word count and sentence order at approximately 2.4–2.6 words per second. Place the cue at the start of the sentence or phrase containing the reveal/punchline. Prefer a slightly late cue over one that spoils the reveal.
- Use durations around 0.8–1.8 seconds for memes and 0.3–1.2 seconds for SFX. Do not exceed 4 seconds for a meme or 5 seconds for an SFX.
- If a cue's timing is uncertain, omit it rather than pretending it is frame-accurate. These are editorial estimates until audio is generated.

## Supabase edit_timeline JSON
Insert edit_timeline with each public.scripts row. Use exactly this shape:

    {
      "overlays": [{
        "asset_id": "UUID from public.meme_assets",
        "start_seconds": 12.4,
        "duration_seconds": 1.2,
        "position": "center",
        "scale": 0.72
      }],
      "sound_effects": [{
        "asset_id": "UUID from public.sfx_assets",
        "start_seconds": 12.4,
        "duration_seconds": 0.8,
        "volume": 0.6
      }]
    }

- asset_id must exactly match an enabled row from the corresponding library.
- start_seconds must be a non-negative number.
- duration_seconds is seconds; use 0.2–4.0 for overlays and 0.1–5.0 for sound effects.
- position must be one of center, top, bottom, left, right.
- scale must be between 0.25 and 0.90.
- volume must be between 0.05 and 1.0; prefer 0.45–0.70.
- Always include both arrays, even if empty.
- Do not put filenames or storage keys in the timeline; use UUIDs only.
- Verify every referenced ID exists in the current enabled inventory before inserting the script.