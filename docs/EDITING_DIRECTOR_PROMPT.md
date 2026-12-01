# RantLoop Editing Director Instructions

Use this when creating each internet-rant / storytime script with Roblox gameplay in the background.

## Reference editing style
Use the three supplied reference Shorts as directional examples:
- RuxRants: deliberately high-density comedic editing.
- RoRants: gameplay plus topical visual inserts and occasional reaction memes.
- SillyWilly: gameplay/character-led storytelling with sparse reaction memes.

Do not copy their scripts, assets, or exact edits. Every cue must have a specific editorial reason.

## Current mode: sound effects only
**Meme photos/GIF overlays are paused.** Always save `overlays: []`. Do not inspect, select, or place meme assets. Do not backfill meme overlays. Leave the Meme Library and its assets untouched; this is a temporary editing-mode pause, not deletion or disabling of stored files.

## Sound-effect asset inventory
Read enabled rows from this user's `public.sfx_assets`: `id`, `original_name`, `enabled`. Use only enabled rows and the exact verified IDs below. Treat filenames as labels, not proof of actual audio content. If actual previews are unavailable, do not claim to have listened to the assets.

- Vine boom: `7c180478-168d-4c0e-8b4c-0949c9479343`
- Tuco “Get out”: `751528b5-bde0-413e-984c-5fbc50841e90`

## Exact cue rules
Write and number every narration sentence intentionally for the alternating Vine-boom rhythm:

1. **Default Vine-boom rhythm (user-approved):** write short, punchy, conversational sentences with one clear comedic beat per sentence. Number sentences in order. Put a Vine boom immediately after sentence 1, SKIP sentence 2, put one after sentence 3, SKIP sentence 4, then continue alternating (odd-numbered sentences get Vine booms; even-numbered sentences do not). This regular rhythm replaces subjective/random cue selection. Every odd-numbered sentence must land as a funny observation, exaggeration, sarcasm, or punchline; every even-numbered sentence should move the setup/story forward. Aim for at least three eligible odd-numbered beats. Keep vocabulary simple and sentences easy to understand on first listen. The final story-specific payoff sentence is reserved for Tuco only: never put a Vine boom on the final sentence, even if it is odd-numbered. Adjust sentence structure/count if needed so Tuco gets the final sentence alone.
2. **Tuco “Get out”:** do NOT write “Bro, get out” or any generic reaction catchphrase into the narration. End the script on its strongest story-specific reveal, reversal, or absurd final fact — the sentence that makes the viewer THINK “bro, get out.” Add exactly ONE Tuco cue immediately AFTER that final sentence finishes. Never place Tuco anywhere else in the video.
3. Do not place SFX on ordinary exposition, neutral transitions, serious facts, or every sentence. Do not add an opening SFX by default. Always include at least three Vine booms. Tuco is mandatory exactly once per video, after the final reveal/payoff sentence, not spoken in the script.
4. Multiple qualifying sentences may each receive a cue. Reusing the same asset ID is allowed. Do not stack Vine boom and Tuco on the same sentence.
5. Keep the effect at the sentence's spoken ending. Prefer exact Fish Audio word timestamps from the successful voiceover belonging to that script. Use exact Fish Audio word/caption timestamps when available. If unavailable, estimate sentence-end times proportionally from the full narration and actual voiceover duration, and mark them as estimated; never put all cues at 0 or cluster them at the start.
6. Use Vine boom volume 0.75 and Tuco volume 0.45. Typical durations: Vine boom 0.45–0.65 seconds; Tuco 0.7–1.0 seconds. Vine booms must end within the voiceover; the final Tuco may extend beyond narration end so the complete effect plays.
7. Before saving, validate every SFX asset ID against the enabled inventory. Never invent IDs, filenames, or storage keys.

## Supabase edit_timeline JSON
Always use exactly this shape. Meme overlays remain empty until the user explicitly re-enables them:

```json
{
  "overlays": [],
  "sound_effects": [
    {
      "asset_id": "UUID from enabled public.sfx_assets",
      "start_seconds": 12.4,
      "duration_seconds": 0.55,
      "volume": 0.75
    }
  ]
}
```

- `start_seconds` is a non-negative number measured from the beginning of the narration audio.
- SFX duration must be 0.1–5.0 seconds; volume must be 0.05–1.0.
- Always include both arrays, even when empty.
- Store UUIDs only; never filenames or storage paths.

## Existing-draft backfill
For this user's existing `public.scripts` rows where status='draft', read the narration and update the timeline to at least three Vine booms at qualifying sentence endings, plus exactly one Tuco cue after the final story-specific reveal/payoff sentence. If a draft ends with a literal “Bro, get out” catchphrase or generic outro, remove it and rewrite only the final sentence so the story's actual reveal creates that reaction; update `closing_line` to the exact final reveal sentence and recompute `content_hash`. Set `overlays: []` for every updated row. Preserve all other script fields and do not modify non-draft scripts.

