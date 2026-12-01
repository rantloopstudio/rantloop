# RantLoop Editing Director Instructions

Use this when creating each Roblox-rant / internet-story script.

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
Read every narration sentence and classify its ending. Add a cue only when the sentence itself qualifies:

1. **Vine boom:** use at least THREE per video. Place each at the END of a sentence that lands as a joke, sarcasm, funny observation, exaggerated/lmao/lol reaction, or comedic punchline. Spread them across the video; never cluster them at the beginning. If the narration has fewer than three obvious punchlines, choose the three closest humorous/ironic sentence endings rather than inventing new narration or putting cues on serious facts.
2. **Tuco “Get out”:** place at the END of a sentence expressing strong disbelief or calling out something absurd — the meaning of “bro, what are you even on, bro, get out.” Use only when that reaction is genuinely present in the narration. Do not use it merely because a sentence describes a bad consequence, scam, shocking fact, or serious event.
3. Do not place SFX on ordinary exposition, neutral transitions, serious facts, or every sentence. Do not add an opening SFX by default. Always include at least three Vine booms. Tuco remains optional and only belongs at a qualifying disbelief/dismissal sentence ending.
4. Multiple qualifying sentences may each receive a cue. Reusing the same asset ID is allowed. Do not stack Vine boom and Tuco on the same sentence.
5. Keep the effect at the sentence's spoken ending. Prefer exact Fish Audio word timestamps from the successful voiceover belonging to that script. Use exact Fish Audio word/caption timestamps when available. If unavailable, estimate sentence-end times proportionally from the full narration and actual voiceover duration, and mark them as estimated; never put all cues at 0 or cluster them at the start.
6. Use Vine boom volume 0.75 and Tuco volume 0.45. Typical durations: Vine boom 0.45–0.65 seconds; Tuco 0.7–1.0 seconds. Never allow a cue to extend beyond the voiceover duration.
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
For this user's existing `public.scripts` rows where status='draft', read the narration and update the timeline to at least three Vine booms at qualifying sentence endings, plus Tuco only where clearly warranted. Set `overlays: []` for every updated row. Do not preserve a prior single-cue timeline if it fails the three-boom minimum. Preserve every other script field and do not modify non-draft scripts. If no sentence qualifies, leave `sound_effects: []`.

