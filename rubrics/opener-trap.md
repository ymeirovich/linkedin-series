# Rubric R33 — the opener does not fall into its pattern's trap

Source: config/catalogues/openers.yaml (traps ported from li-post/hooks.json, MIT; see NOTICE). SER-A8 card 5.

Judge the first line of the LinkedIn post copy, and only that line. Find the post's `opener` id in `config/posts.json`
(or `private/posts.json`). If the post names no opener, there is nothing to judge: answer `PASS` — no opener named.
Otherwise answer the one question below that matches the id. Answer it yes or no, and quote the first line word for word
(under 15 words; the whole line if it is shorter).

| Opener id | Question |
|---|---|
| `number-reveal` | Does this first line fall into the trap: Burying the number. Put it in line 1 or the formula does nothing? |
| `mistake-confession` | Does this first line fall into the trap: A fake-humble mistake. 'I care too much' reads as a brag and kills the post? |
| `before-after` | Does this first line fall into the trap: Three-part transformations. Name one lever or the reader stops believing you? |
| `receipt` | Does this first line fall into the trap: A receipt with no story attached. The number opens the door, the story is the room? |
| `time-anchor` | Does this first line fall into the trap: An unbelievable ratio. 5 hours to 20 minutes lands. 5 hours to 8 seconds does not? |
| `comparison` | Does this first line fall into the trap: An unfair comparison. Concede what the expensive option genuinely does better? |
| `myth-bust` | Does this first line fall into the trap: Busting the myth and never naming the replacement. Always name it? |
| `story-cold-open` | Does this first line fall into the trap: Dialogue nobody would actually say. Use the real line, including the ugly parts? |

PASS when the answer is no. FAIL when it is yes; the note quotes the first line and says which part falls into the trap.

Answer format: `PASS` or `FAIL` — <note: the quoted first line, then the reason>
