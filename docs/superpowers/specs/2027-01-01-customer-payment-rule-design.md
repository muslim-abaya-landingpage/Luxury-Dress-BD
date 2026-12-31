# Customer payment rule (approved by the owner, 1 Jan 2027)

**Why:** most website customers order once and pay on delivery; refused parcels cost the shop. New customers pay the
delivery charge in advance, known good customers keep full cash on delivery, without anyone choosing by hand.

**Rule** (by the phone number in one form, 01XXXXXXXXX; +880, 0088, 880, 1XXXXXXXXX and Bangla digits are the same number)
- no delivered order yet: delivery charge in advance (the normal Dhaka / outside fee, also when delivery is free)
- at least one delivered order: full cash on delivery
- 2 or more refused/returned/fake orders and under half delivered: the order is accepted and waits for the owner
- the owner can set "always COD" or "always advance" for a number, and switch the whole rule on or off (starts off)

**Approaches:** (A, chosen) save the order first, then ask for the money, hold the parcel until the owner confirms it.
(B) refuse the order without a TrxID: stricter, but the owner never sees the customers who leave.

**Where it is decided:** Apps Script, when the order is written, from the whole order sheet (website, inbox and manual
orders). So a request that skips the page or the Worker gets the same rule. State is kept in the column "Advance Rule":
`DUE:80` → `CLAIMED:80` (customer sent a TrxID) → `PAID:80` or `WAIVED`; `REVIEW`; `CHECK` (history could not be read).
Every courier route checks it. The Worker keeps a copy of the counts in D1 (signed request, about every 5 minutes) only
to tell the customer at once. If the copy is missing or old, the customer is told nothing and the sheet still decides.

**Not covered:** bKash/Nagad payments are checked by the owner. A phone number is not proven to be the customer's own
unless the paid WhatsApp OTP is on. Orders staff type in by hand are not held.

## Addendum: record at the couriers (other shops)

- Only for a number that has no delivered, refused or fake order here and no choice by the owner: Pathao, then Steadfast if
  Pathao does not settle it, through the shop's own free accounts. SmartPOS is not used by the rule.
- 3 or more parcels with 80% delivered, or Pathao's good/excellent rating, and no report: full cash on delivery.
  Anything else, also no answer: the delivery charge in advance.
- Asked once, after the order is saved, never while a number is typed: few free lookups a day, and nobody can use the
  checkout to look up other people. During the question the order is `CHECK`, so a cut-off run never sends it.
- After a failure the courier is not asked again for a while (refused key 6 hours, limit 1 hour, other 10 minutes).
- The browser asks the Worker, which asks the sheet for the decision of that one order.

## Addendum: bKash Personal Send Money

- Personal account 01551642683, not a merchant account: no code can see a payment. A TrxID is a claim until the owner checks it.
- States: `DUE → CLAIMED → PAID`, or `CLAIMED → REJECTED → CLAIMED` with another TrxID. Any website order that says it paid
  something starts as `CLAIMED` with an Advance of 0, also while the automatic rule is switched off.
- `DUE`, `CLAIMED` and `REJECTED` block the courier and the statuses Confirmed, Processing, Shipped and Delivered.
- A TrxID works once: checked in D1 (`advance_claims`) and in the order sheet, under its lock.
- bKash publishes no link that fills in a Send Money. On Android the button asks for the app; the written steps always show.
