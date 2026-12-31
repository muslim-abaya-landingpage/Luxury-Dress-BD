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

## Addendum: bKash Personal Send Money

- Personal account 01551642683, not a merchant account: no code can see a payment. A TrxID is a claim until the owner checks it.
- States: `DUE → CLAIMED → PAID`, or `CLAIMED → REJECTED → CLAIMED` with another TrxID. Any website order that says it paid
  something starts as `CLAIMED` with an Advance of 0, also while the automatic rule is switched off.
- `DUE`, `CLAIMED` and `REJECTED` block the courier and the statuses Confirmed, Processing, Shipped and Delivered.
- A TrxID works once: checked in D1 (`advance_claims`) and in the order sheet, under its lock.
- bKash publishes no link that fills in a Send Money. On Android the button asks for the app; the written steps always show.
