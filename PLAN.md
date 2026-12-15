# Homebook Stage 0 plan

Audit only. No app code in this branch. Evidence, repro steps, and screenshots are in [AUDIT.md](AUDIT.md).

## What the app is today

Homebook is a phone-first website for one household file: notes and photos for the home, the people who work there, visits, and a calendar. A new visitor starts empty, or opens a labeled demo of Alex Chen’s apartment with a cleaner, two dog walkers, and a piano teacher. The household is cached in the browser and backed up to Supabase with a recovery link instead of an account. Providers exist only inside that demo, as a persona switch, with a day map and a mocked payment box. The stack is Vite, React 18, React Router hash routes, one CSS file, Leaflet, and a PWA manifest. It is not React Native or Capacitor.

## Broken links and dead calls to action

“Dead” here means the control does not do the thing its label tells the person it will do. Working navigation, working forms, and unknown-id pages that explain themselves are not in this table. Those are listed in the audit.

| # | Control | Where | What happens | What it should do | How to reproduce |
| --- | --- | --- | --- | --- | --- |
| 1 | Message | `src/pages/people.tsx` lines 72 and 118 | Opens a thread id that does not exist. The screen says “That person isn’t in this home.” The inbox row for the same person opens the real thread. | Open the thread `ensureThread` actually created, `thread-${providerId}`. | Start a home, add a provider, send them a message from Inbox (no phone needed). Go to People → Profile and feedback → Message. Observed href `#/messages/thread-rincleaner-…` against a real thread `#/messages/thread-sp-rincleaner-…`. Screenshot: `docs/audit/screens/mobile-broken-message.png`. |
| 2 | Save annotation | `src/components/blocks.tsx` lines 237–239 | Toasts “Annotation saved” and changes nothing. The caption is already written on each keystroke (`setCaption` on the input). The toast then sticks around on later screens. | Remove the button, or make it the only save and say so. | Demo → My home → “Spare key in the lockbox” → Save annotation. Caption is unchanged. A later screen still showed the toast text. |
| 3 | Send packet | `src/pages/house.tsx` lines 69 and 105–128 | Toasts “Packet sent to …” and lists the name under Already shared. Nothing is texted, emailed, or opened on another phone. The name field starts as Casey Nguyen. An empty home sends “0 notes” and still says sent. | Send to a real provider, or label it “Save a copy on this phone” until delivery exists. | Real home → Share with new provider → Send packet. Preview read “0 notes”. The page then said “Sent to Casey Nguyen”. |
| 4 | Export / Download JSON | `src/pages/house.tsx` lines 157–210 | A real home’s export is titled Alex Chen, 412 West 22nd Street, and the file name is `homebook-alex.json`. | Export the open household’s name, address, and notes. | Start a home named Audit House → Export / print. Screenshot: `docs/audit/screens/mobile-export-real-home.png`. |
| 5 | Request payment | `src/components/blocks.tsx` lines 292–294 | Sets a local flag and reveals a Venmo link and a Zelle line. The customer is not notified. Paid and unpaid are “tracked only in this browser” (the page says this). | Tell the customer, and record the request on the household, not only in this browser. | Demo → Switch persona → Jordan Hale → Pay → Request payment. A Venmo button for `jordanwalks` appeared. |
| 6 | Mark paid / Mark unpaid | `src/components/blocks.tsx` lines 296–301 | Flips the same local flag. No money moves. | A payment the customer can confirm, or a clearly labeled private checkbox. | Same Pay screen, next to Request payment. Not clicked separately. It calls `setPaymentStatus` only. |
| 7 | Pay with Venmo, Copy Zelle, Text, Call | `src/lib/links.ts` `venmoUrl`; `src/data/seed.json`; `src/pages/people.tsx` lines 152–169 | The URLs are real shapes (`venmo.com/…`, `sms:`, `tel:`) aimed at fictional demo handles and 555 numbers. On a computer, `sms:` leaves the page without a conversation. | Demo data stays inside the demo and is labeled sample. A real provider uses the phone and pay handle they typed in. | Jordan → Pay, or any seeded profile → Text. Handles include `maria-cleans`, `jordanwalks`, `samwalksnyc`, `lenapiano`. |
| 8 | Ask them to confirm / Add visit | `src/lib/confirmVisit.ts` `deliverYesRequest`; `src/pages/people.tsx` SlotSheet; `src/pages/visits.tsx` | The visit is stored as waiting, then the browser is sent to `sms:`. The visit is not booked until the other phone opens the link. With no phone number, the button only toasts “Add their phone number to text them.” | Confirm in the app when both people are Homebook users. Offer SMS as a fallback, and do not navigate away when this device cannot text. | Book a provider who has a phone, pick an open slot, tap Ask them to confirm. Desktop Chrome has nowhere to send that text. |
| 9 | Desktop demo, every main control | `src/components/Shell.tsx` demo banner; `src/styles.css` two-column grid | The banner occupies column 1 (248×900). The sidebar occupies column 2 (1192×900). The page starts at y = 900 and is 248px wide. Search, Switch persona, and the home are not on the first screen. | Banner spans both columns. Sidebar stays 248px. The page fills the remaining width at the top. | Desktop 1440×900 → Try the demo. Screenshot: `docs/audit/screens/desktop-demo-home.png`. Scroll: `desktop-demo-scrolled.png`. A real home, which has no banner, lays out correctly (`desktop-empty-home.png`). |
| 10 | Whole provider app on a real home | `src/pages/work.tsx` `SpGate` | `#/sp` redirects home. There is no Switch persona. The map, week, clients, and pay screens exist only in the demo. | A provider signs into their own day. A customer does not impersonate them. | Start a home (not the demo) → open `#/sp`. The URL returns to `#/` and the title is the home’s name. |

Related, not a separate dead button: a missing route on a real home still says “That page isn’t in the demo” (`src/components/ui.tsx`, `NotFound`). Repro: `#/nope`.

**Count: 10 rows.** Seven are controls whose result is fake, local-only, or the wrong record (1–8, counting the payment pair and the fictional contact links as the rows above). Two are structural: the desktop demo hides the product (9), and a real home cannot be a provider (10).

## What is wrong, grouped

**Flows.** The first job, “write down the house,” is nine taps and three copies of the same links. Booking ends in the Messages app, which a computer does not have, and the visit stays unbooked. Sharing says “sent” and stays on this phone. The interesting half of the product, a provider’s day, is a demo costume over Alex’s data. Reschedule is coded only for Alex’s client id, so a real visit cannot ask to move.

**Aesthetics.** The type (Fraunces and Outfit) and the green/cream palette are already a point of view. They are buried. The phone header is three rows of equal-weight pills before the title. Eleven category chips appear before a single note. Empty, loading, and error states are one muted sentence. Icons are emoji. The provider theme swaps green for navy and otherwise repeats the customer chrome. Motion is a 90ms press scale and a recording dot.

**Haptics and sound.** One tick and an 8ms vibration on every control, including navigation and destructive buttons. No mute. iOS cannot vibrate a website. Detail is in the audit and in the map below.

**Layout efficiency.** Six tabs, a sticky header, and a Feedback tab fight for the first screen. Empty-state buttons sit under the tab bar (`mobile-empty-home.png`). “Start my home” is clipped by Feedback (`mobile-onboarding.png`). Jordan’s title overflows (`mobile-jordan-today.png`). Desktop demo spends the whole viewport on navigation (row 9).

**CTA clarity.** The same destination is offered two or three times (“My home”, “Open My home”, the tab). “Back up” is a primary button on every screen. “See what Sam was given” is hardcoded for any past provider. “Save annotation” and “Send packet” claim a result they do not perform.

**Personas.** There are two costumes, customer and provider, plus a reviewer login at `#/review` that is a different account system. The provider costume can become Maria, Jordan, Sam, or Lena and see Alex’s door code. A real household has no provider, no staff admin, and no way back to the demo without clearing site data.

**Architecture.** One `Shell` serves both viewports and both roles. Banners are grid children, so a single extra node breaks desktop. Thread ids, `providerById`, and `clientId === ALEX_ID` leak the demo into real homes. Business rules and layout live in the same components.

**Accessibility.** Faint text is 3.26:1 on the page background. Many chips and the star control are under 44px. The Feedback tab covers the control a person is trying to press. Category chips are not a grouped radiogroup. The nav glyphs are decorative, which is fine, but they are not a consistent icon set.

**Performance.** Photo data URLs in `localStorage` will hit the quota. Notes over 48KB silently stay on the phone. The feedback queue polls every 20 seconds. Whisper Tiny is an optional 40MB download, which is the right shape, and it should stay off the first screen.

**Code.** Lib tests are real. The iPhone end-to-end test still looks for a label “Trade” while the form says “Service”. `.env` is committed, and `src/lib/supabaseClient.ts` repeats the publishable key as a fallback. Do not put a service-role key in either place.

## Proposed changes

Each row is one change. “Flows / taps” is the path after the change. Haptics say what that change should sound and feel like, from the map in the next section. Empty cells would hide a gap, so every column is filled.

| Change | Flows / taps | Aesthetics and design | Haptics | CTA clarity | Layout |
| --- | --- | --- | --- | --- | --- |
| Fix the grid so the banner spans both columns and the page is column 2 | Desktop demo: home is the first screen. Jordan’s day is 1 tap from the sidebar. | The page can use the width it already has on a real home. | Normal selection tick on the sidebar, not a success tone. | Switch persona and search are visible, so they stop feeling missing. | Kills the 900px dead viewport and the 248px column. |
| Message links use the stored thread id | Inbox and Profile open the same thread. 1 tap from the person. | No change. | Light tick. | “Message” always opens a thread. | No change. |
| Export the open household; drop the extra Save annotation button | Export is 1 tap and the file is this home. Captions keep saving as you type, without a second button. | One less button on every photo. | No sound on a button that no longer exists. | The file name matches the home. Captions do not claim a second save. | Photo cards get shorter. |
| Share only when a real person is chosen, and say “saved on this phone” until delivery exists | 3 taps: person, preview, send. Empty packets cannot be sent. | The preview is the page, not a list under a fictional name. | Success tone only after a real send. A local save gets the quiet tick. | “Send” is no longer a lie. | One column, one primary button. |
| Payments are a request the customer can see, or a private note that says “only on this phone” | Provider: Request. Customer: one Pay row on the visit. | The pay box is a status, not three equal buttons. | Success when the request is recorded. Warning tone if it only saved locally. | Venmo and Zelle show the handle the person typed, never a 555 number. | Pay is one row on the visit, not a separate religion. |
| In-app confirm for visits. SMS is optional and does not navigate away when it cannot send | Book is 2 taps: time, confirm. The other person confirms in Homebook. | The slot sheet is the confirmation, not a handoff. | Medium impact on confirm. Error tone if the time was taken. | “Ask them to confirm” finishes on this device. | The slot list stays on screen. |
| Phone shell and desktop shell, shared tokens and core | Phone: 4 tabs. Desktop: the sidebar is the only nav, with no second copy in a header. | One type scale, one spacing scale, icons instead of emoji. | Shell switches are silent. | One label per destination. “My home” is not offered three times. | Header is one row. Notes start above the fold. Feedback does not cover the submit button. |
| Empty, loading, and error states per screen | A new home’s first screen is the first note, not three cards of links. | A real empty state: one sentence, one action, no competing pills. Errors name this home, not “the demo”. | Error tone once, not on every retry. | The single action is the next step. | The action sits above the tab bar, with padding that clears Feedback. |
| Persona apps: customer, provider, admin | A provider opens Today, not Alex’s home. An admin opens the queue, not the door code. Switching roles is explicit. | Provider keeps the navy accent but gets its own nav, not a recolored customer shell. | Role switch gets a medium impact so it is obvious the world changed. | No “become Jordan” in a customer’s header. | Customer and provider do not share a six-item tab bar. |
| Sound and haptic map, with a mute that follows reduced motion | No extra taps. Mistakes are audible without reading the toast. | The tick is quiet enough to forget. Success is a different pitch, not a louder copy. | See the map. iOS gets sound only, unless the app is wrapped. | Toasts match the sound: success, warning, or error. | No change. |

### Haptic and sound map

Today every control is the same blip plus `navigator.vibrate(8)` (`src/lib/tap.ts`). Proposed patterns, still one module so phone and desktop stay in sync:

| Interaction | Sound | Android vibration | iOS website | iOS if wrapped with Capacitor |
| --- | --- | --- | --- | --- |
| Nav, chip, calendar day | Short soft tick | 15ms | Sound only | Selection |
| Primary save, confirm, send | Rising two-note, quiet | 20ms | Sound only | Light impact |
| Message sent, payment recorded | Slightly lower success tone | 30ms | Sound only | Medium impact |
| Destructive confirm | Low tone | none until the confirm, then 40ms | Sound only | Warning notification |
| Validation error | Two very short low ticks | 15ms, 40ms gap, 15ms | Sound only | Error notification |
| Pull to refresh, sync finished | Almost nothing | 10ms | Silent if muted | Soft |
| Record start / stop | A click, then silence while listening | 25ms at each edge | Sound only | Heavy at start, light at stop |

Mute lives with the recovery and backup settings. `prefers-reduced-motion: reduce` turns sound and vibration off. Do not fire on pointerdown for controls that can be cancelled. Fire on the completed activation.

iOS Safari and a home-screen web app do not implement the Vibration API. The hardware mute switch also silences Web Audio. Wrapping with Capacitor is the only way to get `UIImpactFeedbackGenerator`. That wrap is a later decision, not Stage 1. Android Chrome can keep using the Vibration API with patterns long enough for the device to play.

### Phone and desktop, in parallel

Keep one core: types, store, household sync, classify, schedule, payments, and the design tokens that already live as CSS variables in `src/styles.css`.

Two shells choose layout and navigation and nothing else:

- Phone shell: four tabs (Home, House, Schedule, People). Inbox and backup live inside Home and People. Header is the home name plus one icon for notifications.
- Desktop shell: the sidebar is those same destinations, written out. No bottom bar, no duplicated header buttons. Content width stays about 720px for reading and uses the rest for a calendar or a map.

Pick the shell from the viewport. Do not fork pages. A page receives a width and renders its own content. The banner, the preview strip, and Feedback are not grid cells of `.app`. They sit in a row above the grid.

Sync is “the core has one contract.” Tests for that contract are the unit tests that already exist. Each shell gets a Playwright project at 390×844 and 1440×900, customer and provider. A screenshot test fails if the hero is below y = 900 or if a primary button intersects the tab bar.

### Personas

**Customer (the household).** Jobs: remember the house, hand the right notes to the next person, book, reschedule, pay, and rate. Nav: Home, House, Schedule, People. They can edit notes, choose who sees each one, and approve a provider’s suggestion. They cannot see another home or the app’s review queue.

**Service provider.** Jobs: see today’s stops in order, read only the packet for that home, confirm or propose a time, mark the work done, request payment, suggest a note. Nav: Today, Week, Inbox, Households, Pay. They see a household only after that household invites them. They cannot publish a note or read notes that were not shared.

**App manager (admin).** Jobs: read feedback, approve a preview, ship, and help a household that is locked out without reading door codes by default. Nav: Queue, Homes (name and recovery status only), flags. This is today’s `#/review` login, pulled out of the customer sidebar. Shipping stays the explicit second step it already is.

Role switching is an account that has more than one role, with a switch that reloads the shell. It is not a list of other people. The demo switcher stays inside the labeled demo and is the only place seed data appears.

Auth, when Alex picks it: a person signs in, and the household is shared with them. The recovery link can remain a break-glass backup, not the only key. Until that choice, Stage 1 and Stage 2 do not invent an account system.

## Roadmap

Effort is how much of the app moves, not a calendar.

**Stage 1. Tell the truth.** Size: localized. Files: `Shell.tsx`, `styles.css`, `people.tsx`, `house.tsx`, `blocks.tsx`, `ui.tsx`, `visits.tsx`.

Scope: grid fix, message links, export this household, remove Save annotation, empty-packet send cannot claim it sent, NotFound copy, Feedback and tab bar no longer cover a primary button, phone title does not clip. Payments and SMS may stay local, but their labels say what they actually do.

Done when: the ten rows above are gone or relabeled, desktop demo at 1440×900 shows the hero in the content column without scrolling, and a new Playwright check covers the message link and the grid.

**Stage 2. Two shells.** Size: the frame of every page, not each form.

Scope: phone shell and desktop shell, four-item phone nav, shared tokens, screenshot tests at both viewports. Pages keep their behavior.

Done when: a primary action is fully visible above the tab bar on an empty home and on onboarding, the desktop header does not repeat the sidebar, and both shells pass the same core unit tests.

**Stage 3. Visual pass.** Size: CSS and empty states across pages.

Scope: type scale, spacing, a small icon set, one empty state per list, focus and error styles, contrast of faint text to at least 4.5:1, 44px targets.

Done when: the first phone screen of a new home shows one next action, knowledge shows a note without scrolling past a wall of chips, and reduced motion still disables the press scale.

**Stage 4. Sound and haptics.** Size: `tap.ts` plus a setting.

Scope: the map above, mute, reduced-motion, no tick on pointerdown.

Done when: confirm, error, and navigation are distinguishable with eyes closed on Android, iOS plays only sound, and mute survives a reload.

**Stage 5. Real roles.** Size: the largest product change. Depends on the auth question.

Scope: customer, provider, and admin as accounts. Provider day reads households that invited them. Admin does not sit in the customer sidebar. Seed data remains the demo only. `ALEX_ID` stops gating real features.

Done when: a second browser can sign in as the invited provider and see the packet, and a customer build has no Switch persona.

**Stage 6. Delivery.** Size: integrations. Depends on payments, SMS, and maps questions.

Scope: real share, in-app confirm, payment request the other person sees, optional live travel. No fictional handles in the non-demo path.

Done when: a packet send can be opened by the invited provider, and a visit can be confirmed without an `sms:` navigation.

## Open questions

Only Alex can answer these. Stages 1–4 can start without them. Stages 5 and 6 should not.

1. Accounts: stay with the recovery link, or sign-in for customers and providers? The three personas need an answer before Stage 5.
2. Is the app manager only Alex, reviewing feedback, or also a household manager who can be invited to a home?
3. Payments: keep “open Venmo / copy Zelle”, or take payment inside Homebook? Who holds the money?
4. Messaging: in-app only, or a real SMS sender? The current `sms:` links fail on a computer and on any phone that is not the one doing the tapping.
5. Brand: keep Fraunces, Outfit, and the green/cream palette, or is Stage 3 allowed to change them?
6. Should the Alex apartment stay as a labeled demo forever, or go away once real homes work?
7. One home per person, or several homes (a second apartment, a house upstate)?
8. iOS haptics: stay a website, knowing iPhones will not vibrate, or wrap with Capacitor later?
9. Travel time: keep the straight-line estimate, or pay for a routing API?
10. Piano teacher and the other trades missing from the add-provider list: which trades are in the product?
11. May door codes and Wi-Fi stay plaintext in Supabase under the recovery key, or do those fields need to stay on the device the way photos do?
12. The publishable Supabase key is in tracked `.env` and again as a fallback in `src/lib/supabaseClient.ts`. Should that fallback be removed so a missing env var fails closed?
