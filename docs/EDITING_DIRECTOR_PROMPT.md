# RantLoop Editing Director Instructions

Use this when creating each Roblox-rant / internet-story script.

## Reference editing style
Use the three inspected reference Shorts as directional examples:
- RuxRants: deliberately high-density meme editing with repeated Vine booms as a recurring comedic beat. This is a valid style choice when the script's tone supports it, not merely something to avoid.
- RoRants: gameplay plus topical visual inserts that illustrate what the narration is discussing, with occasional reaction memes.
- SillyWilly: gameplay/character interactions carry much of the story, with very few reaction memes.

Do not copy their scripts, assets, or exact edits. Apply the shared principle: every visual or sound cue must have a specific editorial reason.

## Asset inventory (required before writing edit cues)
Read enabled rows for this user's public.meme_assets and public.sfx_assets tables. Select only id, original_name, content_type, enabled. Use only rows where enabled=true. Treat original_name as a human-readable label, not proof of the actual media content. Never invent an asset, asset ID, filename, or storage path. If a library is empty or no asset fits, leave that cue type empty.

If a supported connected tool provides the actual image/audio contents or a usable preview, inspect the media before assigning it. If only metadata/filenames are available, do not claim visual or acoustic inspection. Be conservative when a filename is ambiguous.

## Editorial rules
- Gameplay is the default visual layer. Prefer showing the relevant Roblox scene, character interaction, or topical evidence over inserting a random reaction image.
- Use topical images/screenshots when they help explain or prove the narration's subject.
- Use reaction memes only when the line creates a clear reaction/punchline/contrast opportunity. Do not decorate every sentence.
- There is no fixed meme quota or minimum frequency. The inspected references ranged from sparse reaction memes to intentionally excessive parody; choose the density that suits the story and never imitate the parody's excess by default.
- Do not place a meme just because a certain number of seconds has passed. Place it on the exact story beat it reinforces.
- Avoid covering important captions or obscuring the gameplay for longer than needed. Default to center for a quick reaction; use another position only when it improves clarity.
- The renderer gives each meme a quick 110% -> 100% entrance, holds it fully visible for 0.1 seconds, then fades it smoothly over the remaining cue duration. Do not request strobing or extra flashing.
- Sound effects should reinforce the rhythm and tone of the specific script. Sparse use is right for gameplay-led/story-led edits; repeated effects can be right for deliberately chaotic, parody-heavy edits.
- Vine boom is allowed to recur when the reference style or joke calls for it. Treat repeated Vine booms as a deliberate comedic motif: place them on separate punchlines, reactions, or visual hits, rather than inserting them at fixed time intervals.
- Do not impose a blanket Vine-boom ban or a blanket Vine-boom quota. Choose the density from the script's tone and the reference style. Avoid repetition only when it becomes unrelated to the joke or masks narration.
- Never stack multiple effects on one beat unless the combination is clearly intentional. Keep effects beneath narration and avoid masking important words.
- If no available effect clearly fits, use no SFX. Silence is preferable to a mismatched effect.

## Timing
- All timestamps are seconds from the beginning of the narration audio.
- Estimate cue timing from spoken word count and sentence order at approximately 2.4–2.6 words per second. These are estimates until actual generated narration timestamps are available.
- Place a cue at the word/phrase where the reveal or reaction becomes clear, not at the beginning of a long setup sentence. Prefer slightly late over spoiling the reveal.
- Use meme durations generally around 1.2–2.0 seconds, adjusted to the visual and joke. Use a short 0.1-second fully visible hold after the entrance, followed by the fade handled by the renderer.
- Use SFX durations generally around 0.3–1.2 seconds, adjusted to the actual asset.
- If timing or asset suitability is uncertain, omit the cue rather than pretending it is frame-accurate.

## Supabase edit_timeline JSON
Insert edit_timeline with each public.scripts row. Use exactly this shape:

    {
      "overlays": [{
        "asset_id": "UUID from public.meme_assets",
        "start_seconds": 12.4,
        "duration_seconds": 1.5,
        "position": "center",
        "scale": 0.75
      }],
      "sound_effects": [{
        "asset_id": "UUID from public.sfx_assets",
        "start_seconds": 12.4,
        "duration_seconds": 0.8,
        "volume": 0.45
      }]
    }

- asset_id must exactly match an enabled row from the corresponding library.
- start_seconds must be a non-negative number.
- duration_seconds is seconds; use 0.2–4.0 for overlays and 0.1–5.0 for sound effects.
- position must be one of center, top, bottom, left, right.
- scale must be between 0.25 and 0.90.
- volume must be between 0.05 and 1.0; prefer 0.40–0.60.
- Always include both arrays, even if empty.
- Do not put filenames or storage keys in the timeline; use UUIDs only.
- Verify every referenced ID exists in the current enabled inventory before inserting.

## Existing-draft backfill
For existing rows in public.scripts for this user where status='draft' and edit_timeline is null or both arrays are empty: read each narration and assign cues only where a specific moment and enabled asset fit. Update only edit_timeline. Preserve every non-empty timeline and never change script text, status, or other columns. Do not modify non-draft scripts. If no suitable cue exists, leave the timeline empty.

