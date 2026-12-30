# Week 22 — Student UI/UX fixes (frontend only)

## What was audited

Every student-facing screen on desktop and mobile (home, learn, subjects,
lesson flow, review, review session, progress, settings, the app shell and
the floating Zikora chat). Only frontend files were changed. No backend,
API contract or database change is needed or assumed.

## Files changed

- `app/(student)/student/learn/[topicId]/page.tsx`
- `app/(student)/student/review/page.tsx`
- `app/(student)/student/review/session/page.tsx`
- `app/(student)/student/subjects/page.tsx`
- `app/(student)/student/progress/page.tsx`
- `app/(student)/student/settings/page.tsx`
- `app/(auth)/login/page.tsx`
- `app/(auth)/pay/callback/page.tsx`
- `app/(auth)/pay/individual/page.tsx`
- `app/(auth)/register/page.tsx`
- `components/landing/HeroBackground.tsx`
- `components/landing/LandingHero.tsx`
- `components/landing/LandingPricing.tsx`
- `components/landing/LandingSchools.tsx`
- Deleted unused: `components/landing/FloatingSymbols.tsx`, `components/landing/PatternGlyphs.tsx`, `components/landing/RunningCharacter.tsx`
- `components/student/LearningStep.tsx`
- `components/student/QualityRating.tsx`
- `components/student/TopicListItem.tsx`
- `hooks/useRecallCount.ts`
- `lib/api/topics.ts`, `lib/utils/mathHtml.ts`, `types/topics.ts`
- `lib/api/__tests__/recall_queue.test.ts` (expectation now includes `next_review_at`)
- `app/layout.tsx`, `app/globals.css`

## What changed, specifically

**Lesson flow**
- Score summary: after a failed attempt, Retry is the primary button and
  Continue is secondary. Pass mark is `PASS_MARK = 0.6`.
- The "Topic completed" toast now only shows on a pass. Below the pass mark
  it says "Practice finished" with the score. `submitTopicCompletion` is
  still called for every score, so enrolment behaviour is unchanged.
- Exit sheet no longer claims progress is saved. It says the practice starts
  from the beginning next time.
- A topic with no practice questions now has a "Ask Zikora about this topic"
  button instead of a dead end.
- Back buttons fall back to `/student` when there is no history entry
  (deep link, refresh).
- Sticky mobile CTAs leave room for the floating chat bubble.
- `MasteryBadge` zero state is plain "New" text, not a button lookalike.
- Example tab: step headings are sentence case in ink, not green uppercase.
  Paragraphs and list items use the same 16.5px reading size as the
  explanation tab. Chat messages keep 14.5px.

**Stale data after a lesson**
- `getTopics`, `getChaptersBySubjectName` and `getSubjects` take an optional
  `onFresh` callback. The cached list shows first, then the screen updates
  when the background refresh lands, so mastery no longer looks stale.
- A successful `submitTopicCompletion` also clears the persisted
  `recall:topics:*`, `recall:chapters:*` and `recall:subjects` entries.

**Review**
- Review list shows a truthful due label from the API's `next_review_at`
  ("Due today" or "Overdue by N days"). `getRecallQueue` now passes
  `next_review_at` through; it is optional on `RecallItem`.
- Removed the "0/N done" counter, which was always 0.
- Session screen: content is centred in a `max-w-xl` column on desktop,
  the back button is a 44px target with an `aria-label`, hint text is
  legible, and the "Model Answer" label is 12px.
- Rating buttons: labels are 11px (were 8px) and have `aria-label`s.

**Lists, subjects and progress**
- Topic titles wrap to two lines instead of truncating. A topic tried but
  scored zero reads "Tried, needs another look" instead of "Not started".
- Manage-subjects Done bar no longer sits under the chat bubble.
- Heatmap legend shows all five levels; heatmap cells have a visible focus
  ring.

**Accessibility and shell**
- Pinch zoom is no longer disabled (`maximum-scale=1` and
  `user-scalable=no` removed).
- `.pb-nav` bottom padding clears the bottom nav plus the chat bubble.

**Security note**
- `frontend/initiate` (an obfuscated loader previously referenced by `dev`,
  `build` and `start`) is already absent on `main`, and `package.json` calls
  `next` directly. Note that `origin/dev` still carried `frontend/initiate`
  at the time this patch was applied to `main`; ensure `dev` is also cleaned
  and all build/runtime secrets (Paystack, Supabase, Firebase, AI keys,
  database, Redis) are rotated.

## Second batch: beta feedback sheet and landing

- **Copy (sheet rows 5 to 8):** the login "signed out" notice, the access-code
  device rule, the activation wording on the pay page, the payment
  confirmation screen and the register page hint (spam folder) were rewritten
  in plainer language. The payment screen no longer says the code is already
  active, which contradicted the pay page.
- **Review badge (row 14):** the nav badge only refreshed when Review was
  opened. `useRecallCount` now re-checks when the app returns to the
  foreground or regains focus, and every 5 minutes while open. This is a
  likely cause, not confirmed on a device. iPhone push notifications are not
  a frontend fix.
- **Landing (rows 15 and 16):** removed the animated glow blobs and node mesh,
  replaced the hero's repeated `2x + 3 = 11` card with a plain "What you
  get" list (the worked example stays in the sample section), and deleted
  three unused decorative components. Added a "Schools and businesses"
  custom plan under the pricing cards. It opens an email to
  `support@definam.ng` with a prefilled enquiry form. Confirm that is the
  mailbox you want for enquiries.
- **Settings:** the change-password labels are now linked to their inputs.

## Not changed on purpose

- Real due dates, scheduling, and what counts as an enrolment are still
  decided by the backend.
- Lesson progress is not persisted; the copy was made honest instead.
- `package-lock.json` is out of sync with `package.json`
  (`npm ci` fails). Regenerate it in a separate change.
