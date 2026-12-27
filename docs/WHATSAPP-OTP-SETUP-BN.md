# WhatsApp অর্ডার OTP — ফ্রি ও পেইড উপায়

Admin → Settings → Order settings → **Paid WhatsApp OTP** টগল:

- **বন্ধ (ডিফল্ট) = ফ্রি।** ঝুঁকিপূর্ণ অর্ডার সরাসরি শিটে যায়, Telegram-এ সতর্কবার্তা ও কাস্টমারের WhatsApp লিংক আসে, আপনি নিজে কল/মেসেজ করে যাচাই করেন। কোনো কোড পাঠানো হয় না।
- **চালু = পেইড।** ঝুঁকিপূর্ণ (`review`/`high`) অর্ডারে কাস্টমারের WhatsApp-এ কোড যায়। নিচের WhatsApp API সংযোগ না থাকলে টগল চালু থাকলেও ফ্রি উপায়েই চলে।

কোনো অর্ডার হারায় না: কোড না এলে কাস্টমার কোড ছাড়াই অর্ডার পাঠাতে পারেন, আর পেজ বন্ধ করে দিলে ১৫ মিনিট পর অর্ডারটি "ফোন যাচাই হয়নি" নোটসহ শিটে যায়।
খরচের সীমা: কোড শুধু অপেক্ষমাণ অর্ডারের নিজের ফোনে যায়, পুরো দোকানে ২৪ ঘণ্টায় সর্বোচ্চ ৫০টি।

## এটা পুরোপুরি ফ্রি নয় — honest হিসাব

- WhatsApp Cloud API নিজে ফ্রি (কোনো মাসিক সাবস্ক্রিপশন ফি নেই)।
- কিন্তু প্রতিটা OTP মেসেজের একটা ছোট খরচ আছে (Authentication template); বর্তমান রেট Meta-র রেট কার্ডে দেখুন।
- যেহেতু এটা শুধু ঝুঁকিপূর্ণ অর্ডারে চলবে (বেশিরভাগ অর্ডার না), মোট খরচ খুব কম থাকবে।

## Meta-র সাইডে যা করতে হবে (আপনার নিজের কাজ, কোডের বাইরে)

1. **Meta Developer App তৈরি করুন** — developers.facebook.com-এ গিয়ে একটা App তৈরি করুন, তাতে "WhatsApp" প্রোডাক্ট অ্যাড করুন।
2. **WhatsApp Business Account (WABA) + একটা ফোন নম্বর** — Meta-র WhatsApp Manager থেকে একটা বিজনেস ফোন নম্বর যুক্ত করুন (এটা আপনার পার্সোনাল WhatsApp নম্বর থেকে আলাদা হতে হবে)।
3. **Business Verification** — Meta Business Suite-এ আপনার বিজনেস ভেরিফাই করুন (ট্রেড লাইসেন্স/ডকুমেন্ট লাগতে পারে)। এটা ছাড়া AUTHENTICATION টেমপ্লেট approve হবে না।
4. **একটা permanent Access Token বানান** — "temporary" কুইকস্টার্ট টোকেন ২৪ ঘণ্টায় মেয়াদ শেষ হয়ে যায়, তাই production-এ System User দিয়ে একটা স্থায়ী (permanent) টোকেন বানাতে হবে।
5. **AUTHENTICATION ক্যাটাগরির Message Template বানান**: নাম `order_otp`, ভাষা Bengali, Code delivery **Copy code**, মেয়াদ ৫ মিনিট। অন্য নাম দিলে সেটা `WHATSAPP_OTP_TEMPLATE`-এ বসান।
6. **তিনটা জিনিস কপি করে রাখুন**:
   - **Phone Number ID** (⚠️ এটা WABA ID নয় — ভুল করে WABA ID দিলে Meta Error 100 দেখাবে)
   - **Access Token** (স্থায়ী, System User-এর)
   - (ঐচ্ছিক) টেমপ্লেটের নাম ও ভাষা কোড

> **সতর্কতা:** Business Verification ও টেমপ্লেট approval-এ Meta-র পক্ষ থেকে কিছুদিন সময় লাগতে পারে। এটা এই সেশনের নিয়ন্ত্রণে নেই — approval হওয়া পর্যন্ত নিচের সেটিং সেট না করলে ফিচারটা নিরাপদে বন্ধ থাকবে (কোনো অর্ডার আটকাবে না)।

## Cloudflare Worker-এ সেট করুন

Cloudflare Dashboard → Workers → **white-lab-3589** → Settings → Variables and Secrets:

| নাম | ধরন | মান |
|---|---|---|
| `WHATSAPP_ACCESS_TOKEN` | Secret | Meta-র স্থায়ী Access Token |
| `WHATSAPP_PHONE_NUMBER_ID` | Text | Phone Number ID (WABA ID নয়!) |
| `OTP_TOKEN_SECRET` | Secret | ৩২+ র‍্যান্ডম অক্ষরের একটা নিজের পাসওয়ার্ড/কোড (যেকোনো র‍্যান্ডম স্ট্রিং জেনারেটর থেকে বানান) |
| `WHATSAPP_OTP_TEMPLATE` | Text (ঐচ্ছিক) | আপনার টেমপ্লেটের নাম (ডিফল্ট: `order_otp`) |
| `WHATSAPP_OTP_TEMPLATE_LANG` | Text (ঐচ্ছিক) | ভাষা কোড (ডিফল্ট: `bn`) |
| `WHATSAPP_OTP_BUTTON_SUBTYPE` | Text (ঐচ্ছিক) | Copy code বাটনের জন্য কিছু দিতে হবে না (ডিফল্ট `url`); বাটন ছাড়া টেমপ্লেট হলে `none` |

তিনটা মূল জিনিস সেট করার পর **টগলও চালু** থাকলে তবেই পেইড OTP চলবে।
