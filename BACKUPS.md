# Restore points

Named versions to go back to. Each one is a commit on this branch, so it stays
available even though it is not the latest version.

| Name | Commit | What it is |
| --- | --- | --- |
| before-skip-bo-redesign | 7075054 | Skip-Bo, Phase Ten and Game Room before the Skip-Bo redesign and God mode rework (8 Dec 2026). |

To restore a game, check its folder out from that commit, e.g.
`git checkout 7075054 -- skip-bo`, then commit and redeploy.
