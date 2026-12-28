# Should Nearby's last viewed album follow your account?

Status: **proposed** for #270 (spike, 2026-12-28). Nothing is built. The owner decides.

**Recommendation: keep it on the device.** The wishlist already carries a record from a laptop to a
phone, on purpose and with nothing new stored. Ask real users after v1.2 is live, and build the small
"Send to my phone" option only if they say they miss it.

## How it works now (#258)

Opening an album remembers its id, title and artist in that browser. The Nearby tab opens nearby
stock for it. It works signed out, is never sent to Binhopper, and is forgotten on sign-out.

**The gap:** you find a record on your laptop, leave with your phone, and Nearby on the phone
doesn't know about it.

**What already covers it:** tap the heart on the laptop. On the phone, Wishlist shows the record,
the shops that have it and "Find it". The crate-digging route (#56) then plans the trip. The gap is
left only for records you looked at but didn't save.

## The options

| | A. Keep it on the device | B. "Send to my phone" | C. Recently viewed, on your account |
| --- | --- | --- | --- |
| What follows you | Nothing new | One album you chose to send | The last 10 albums you opened |
| What it's like | The heart and the wishlist do the job | A button on the album page; the phone's Nearby shows "From your laptop: Blue" until it's opened or dismissed | Nearby shows a short list on every device |
| What Binhopper would store | Nothing | One album and when it was sent, deleted once opened or after 7 days | What you looked at, and when |
| Privacy cost | None | Low: you asked for it each time | High: a browsing history. Off by default, with a clear button and an expiry |
| Works signed out | Yes | No | No; stays on the device |
| Size | None | Small, about one PR | Medium, about two PRs |

Copying only the *last* album to the account automatically was considered and dropped. It has
option C's privacy cost (Binhopper would record what you look at) and the most confusing result:
opening any album on one device would silently change Nearby on the other.

## Answers to the spike's questions

1. **Do people miss it?** Not known yet. #258 ships with v1.2, so nobody outside development has used
   it. This is the reason to wait.
2. **What should follow the account?** If anything, something the person chose to send (B), not
   something recorded for them (C).
3. **Which device wins?** Neither silently. Each device keeps its own last album. A sent album
   appears above it as an offer, and tapping it makes it that device's last album. The newest sent
   album replaces an older one.
4. **Privacy.** For B: nothing is stored until you press the button; it's deleted when opened,
   dismissed, after 7 days, or with the account; it's in "Download my data"; and the Privacy Policy
   gets one line under "Your records". For C: off by default, a switch in You › Privacy, "Clear
   recently viewed", 30 days at most, the same export and deletion rules, and a new Privacy Policy
   section on viewing history. Today's policy doesn't cover that.
5. **Signed out.** Everything stays on the device, as now. Signing in uploads nothing: the album you
   looked at while signed out isn't added to your account.

## Why A

- **It costs nothing and promises the most.** "What you look at stays on your device" is a simple
  promise. C breaks it, for a convenience the wishlist mostly gives already.
- **We'd be guessing.** The mockup feedback and #258's own use can answer question 1 cheaply.
- **Waiting loses nothing.** B and C can be added later without undoing anything.

## How we'll know

Decide after v1.2 has been live for about a month, or after five feedback sessions, whichever is
first. Binhopper has no analytics, so ask. Add one task to the feedback script
(`docs/research/collector-feedback.md`):

> "You found this record on your computer last night. You're now at the shops with your phone.
> Show me how you'd find who has it."

- **They use the wishlist, or search again without complaint:** close #270 as not needed.
- **Two or more of five expect Nearby to know:** build B.
- **People ask to see what they looked at before:** look at C again, starting with a list kept only on
  the device.

## If B is built later

Not filed as issues; the owner decides first.

1. **Send to my phone** (small): one table (user, album, sent at), three endpoints (send, read,
   dismiss), the album page button, the offer on Nearby, expiry, data export, account deletion, the
   Privacy Policy line, and tests at 390 and 1440 px.
2. **A nudge instead of a feature** (very small, and could come first): on Nearby, one line saying
   "Looking on another device? Save it to your wishlist and it's there too."
