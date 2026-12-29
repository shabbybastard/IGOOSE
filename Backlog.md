# Open outcomes

Outcomes that are not done and must outlive a session. Finished work is in
the Git history; plans and session notes do not belong here.

- Replace the simulator's invented frames (the write acknowledgement, the
  life-data frame and every identifier) with captures.
- Confirm the mixed holder-and-case capability split on physical kits (an
  ILUMA i holder in an original case and an original holder in an ILUMA i
  case), especially FlexPuff, FlexBattery and Auto start. Read-only DUSN
  detection has been observed on an ILUMA i case with an original ILUMA
  holder; the settings split still needs a write check.
- Confirm on physical devices the command bytes where the `iqos` crate and
  the official app's captures disagree (FlexPuff, Smart Gesture, lock
  confirmation, firmware) and the diagnosis timestamp layout. The original
  ILUMA holder reads charge-start vibration on sub-id 2 (used for reads); its
  write sequence still uses the captured ILUMA i frames and needs a write
  check.
- Decide whether a timed-out SCP session should be invalidated: frames carry
  no sequence number, so a late reply can match the next identical command,
  including state-changing lock and Find My IQOS.
- No translation has been read by a native speaker: German, Serbian, Japanese,
  Chinese (simplified and traditional), Korean, Russian, Italian. Have each
  read, and check the feature names against IQOS's own wording in that market.
- Link previews and search results are English for every language, because
  the page has one address. Decide whether each language should get an
  address of its own (`/ja/`, with its own title, description and preview).
