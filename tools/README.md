# tools/

## check-vocab.js — Basque spelling gate

Validates every headword and example sentence in `vocabulary.json` against
**Xuxen**, the official Basque spellchecker. Its Hunspell dictionary is built
by IXA/UZEI from **Euskaltzaindia** (the Basque language academy) normative
morphology, so a rejected word-form is an authoritative signal that a form is
not standard Basque.

```bash
npm run check-vocab
```

- **Exit 0** — every word-form is either accepted by Xuxen or listed in
  `vocab-allowlist.txt`.
- **Exit 1** — one or more word-forms are neither. Each is printed with the
  entry it came from. Fix the entry, or, if the form is legitimate (a place or
  personal name, an accepted loanword, a solid compound), add it to
  `vocab-allowlist.txt` with a short note.

Run it after any change to `vocabulary.json` and before shipping a vocab update.
It pairs with `sync-vocab.js`: edit `vocabulary.json`, `npm run check-vocab`,
then build (the prebuild hook runs `sync-vocab.js`).

### Requirements

- **hunspell** on PATH — macOS: `brew install hunspell`
- The Basque dictionary is **downloaded automatically** on first run to
  `tools/.eu-dict/` (gitignored). It is GPL-2.0 data, so it is never committed
  to this repo or shipped in the app — only fetched locally for QA.

### Notes

- The tokenizer drops digits (years, numerals) and splits hyphenated compounds,
  and it ignores Hunspell word-break fragments that don't trace to a real token,
  so the reject list contains only actionable findings.
- This is a QA gate, not a build step: it needs network + hunspell and its
  reject list can include legitimate names, so it is intentionally not wired
  into `prebuild`.

## check-notes.js — the prose that explains Basque

`check-vocab` spellchecks headwords, examples, stories, and lesson subtitles.
It does not look inside a card note or a lesson paragraph, and those are full
of Basque. `check-notes` covers them with two gates.

```bash
npm run check-notes
node tools/check-notes.js --joins    # gate 1 only, needs no dictionaries
```

1. **The pieces must add up.** When a note says "X is Y plus Z", Y and Z are
   joined and compared with X. Two things are allowed without comment: a
   doubled letter written once (muga plus aldea is mugaldea), and a verb
   joining as its root (dastatu plus -keta is dastaketa). Anything else has to
   be said in the same note (written, becomes, shortens, drops, softens), or
   listed. The "build" rows of a lesson tip get the same test.
2. **Words in prose are spellchecked.** Every word in a note or lesson
   paragraph must be accepted by the English or Spanish dictionary or by
   Xuxen, or be a form the app already uses as a headword or in an example.

Exceptions live in `notes-allowlist.txt`, grouped under a reason. Two groups
there are debt, not exceptions, and are labeled as such:

- **TO VERIFY**: Basque words in notes that Xuxen rejects and nobody has yet
  checked against the dictionaries.
- **BASELINE, 1.13**: compositions that were already in the app when the check
  was added and do not say how their pieces change. The fix for any of them is
  a few words in the note, after which its line can be deleted.

The English and Spanish dictionaries are downloaded on first run to
`tools/.eu-dict/`, next to the Basque one, and are never committed.

## check-reviewed.js — no changed text ships unread

Some mistakes no rule can catch. A lesson once said that at a cider house "you
eat standing up". Every word was spelled right. It was wrong only against the
card it was written from.

So every card and every lesson has a fingerprint of its text in
`reviewed.json`, with the date of its last review and who did it. Edit the text
and this check fails until a review of the new text is recorded. A lesson's
fingerprint covers the cards it teaches, so editing a card reopens its lessons.

```bash
npm run check-reviewed
node tools/check-reviewed.js --packet lesson:l85_seeyou   # what the reviewer reads
node tools/check-reviewed.js --record lesson:l85_seeyou card:aupa --by "second reader"
```

The review is a second reader who is given only the packet and lists every
claim the cards do not support. For a card, the packet asks for each Basque
form to be looked up, not judged by eye. Fix what the reader finds, then
record. If the fix changes the text again, it needs recording again, which is
the point.

Entries marked `baseline 1.13` are the text as it shipped in 1.13. They were
recorded when the gate was added and were not re-read for it.

## check-trip.js: Txiki's trip

The daily goal is free, so every stop it leads to must open a free (A1) card.
This fails if a stop's card is retagged or removed, if a stop lacks a language,
or if a stop falls off the map.

    node tools/check-trip.js        (or: npm run check-trip)

## check-time.js — the clock's Basque times

The clock writes every minute of the day in code (`euTime` in src/App.jsx), so
none of it passes through vocabulary.json. This checks that the readings the
Basque Academy prints as examples (Araua 35, 1995; Araua 203 section 14.3,
2025) come out exactly, that the time cards' example sentences agree with it,
that all 1,440 minutes follow the pattern and read differently, and that every
word passes Xuxen. Needs hunspell and tools/.eu-dict/, like check-vocab.

    node tools/check-time.js        (or: npm run check-time)

## preflight runs all of these

`tools/preflight.js` runs check-vocab, check-lessons, check-games, check-time,
check-notes, and check-reviewed under "the teaching text", and will not clear a build while
any of them fails.
