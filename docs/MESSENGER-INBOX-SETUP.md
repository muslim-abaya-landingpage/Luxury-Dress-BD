# Messenger ইনবক্স — সেটআপ গাইড (বিনামূল্যে)

চারটি Facebook Page-এর সব মেসেজ এক জায়গায় দেখা, উত্তর দেওয়া, টিমের কাউকে দায়িত্ব দেওয়া
আর কোন কথোপকথন থেকে অর্ডার হলো তা ট্র্যাক করা — Admin Panel → **Messenger ইনবক্স**
(`admin-inbox.html`)।

খরচ: শূন্য। ব্যবহার হয় Google Apps Script + Google Sheet + Meta-র Messenger API (সবই বিনামূল্যে,
তবে Google-এর দৈনিক ব্যবহারের সীমা আছে)।

| Page | Page ID |
|---|---|
| Luxury Dress BD (facebook.com/luxurdressbd) | 964928770039259 |
| Muslim Abaya (facebook.com/muslimabayaofficial) | 381729145014885 |
| Luluatun Noor | 1373328422533938 |
| Muslimabaya.com | 1343804848819482 |

> Page ID-গুলো Meta Ads থেকে নাম দেখে মেলানো হয়েছে। নিশ্চিত হতে: Page → About → Page transparency → Page ID।

## ১. Messenger token Admin Setup-এ দিন

1. Meta Business Settings → **System Users**-এ token বানিয়ে চারটি Page-কে ওই System User-এর asset হিসেবে assign করুন। Token তৈরি করার সময় expiry **Never** রাখুন এবং Messenger app/Page-এ messaging permission চালু আছে নিশ্চিত করুন।
2. `https://muslimabaya.com/admin-setup.html` খুলে **Messenger Page Access Token** অংশে “সব Page একসাথে — System User Token” বেছে token paste করে **Token যাচাই করে Save করুন** চাপুন। Backend token দিয়ে assigned Page-গুলোর আলাদা Page Access Token বের করে Script Properties-এ রাখে।
3. System User পদ্ধতি না ব্যবহার করলে একই form-এ নির্দিষ্ট Page বেছে তার Page Access Token জমা দিতে পারেন। Page ID token-এর সঙ্গে মিলছে কি না সার্ভার যাচাই করে। Token চ্যাটে, GitHub-এ বা কোনো source file-এ লিখবেন না।

## ২. Callback ও webhook subscription দিন

Meta Developer Dashboard → Messenger → Webhooks-এ callback URL দিন:

```text
https://muslimabaya.com/api/messenger-webhook
```

Apps Script Script Properties-এ `MSGR_VERIFY_TOKEN` রাখুন এবং Meta-র Verify Token field-এ একই মান দিন। চারটি Page-এর প্রতিটিতে **Add subscriptions** করে `messages`, `messaging_postbacks`, `messaging_referrals`, `message_reads` এবং `message_deliveries` নির্বাচন করুন। `message_echoes` এই integration-এ store করা হয় না; Business Suite/ফোন থেকে পাঠানো Page-side replies তাই ইনবক্সের message log-এ আসবে না।

Production signature validation চালু রাখতে Cloudflare Pages project-এ `MSGR_APP_SECRET` নামে Meta App Secret-টি Secret হিসেবে দিন।

## ৩. সব Apps Script source deploy করুন

নতুন Admin Setup ও WhatsApp integration একাধিক `.gs` file-এ থাকে। শুধু `Code.gs` replace করলে সেটআপ সম্পূর্ণ হবে না। Repository-র `apps-script-copy.html`-এ থাকা প্রতিটি canonical `.gs` ও `.html` file একই নাম রেখে Apps Script project-এ তৈরি/update করুন; অথবা project-এর নির্ধারিত `clasp push` workflow ব্যবহার করুন। Source-এর আসল অবস্থান `apps-script/`; root-এর পুরোনো `Code.gs` ব্যবহার করবেন না।

তারপর **Deploy → Manage deployments → Edit → Version: New version → Deploy** করে একই Web App URL রাখুন। Deploy করার আগে repository tests চালান।

## ৪. টিম যোগ করা

টিমের প্রত্যেকের জন্য আলাদা লগইন বানান: Google Sheet → Muslim Abaya মেনু → **টিম সদস্য যোগ করুন**।
`Admins` শিটের **Name** কলামের নামগুলোই ইনবক্সে "দায়িত্বে" তালিকায় আসবে, আর
"শুধু আমার" ফিল্টার লগইন করা ব্যক্তির নাম দিয়ে কাজ করে।

## কীভাবে ব্যবহার করবেন

- **সব Page এক জায়গায়:** উপরে "সব Page" রাখলে চার Page-এর মেসেজ একসাথে, নতুনটা উপরে।
- **দ্রুত উত্তর:** নিচের তৈরি-উত্তর বাটনে চাপ দিন → Enter। (Meta-র নিয়মে গ্রাহকের শেষ মেসেজের
  ২৪ ঘণ্টার মধ্যে উত্তর দিতে হয়; পরে দিলে ইনবক্স সেটা জানিয়ে দেবে।)
- **দায়িত্ব:** "দায়িত্বে" থেকে নাম বেছে **সেভ করুন**।
- **অর্ডার ট্র্যাক:** স্ট্যাটাস "অর্ডার কনফার্ম" + অর্ডার মূল্য দিয়ে সেভ করলে Meta-তে একবার
  Purchase ইভেন্ট যায় (কোন বিজ্ঞাপন থেকে অর্ডার এলো Meta বুঝতে পারে)। উপরে কনভার্শন রেট দেখায়।

ডেটা থাকে Google Sheet-এ: `MessengerContacts` (প্রতিটি কথোপকথন) আর `MessengerMessages` (প্রতিটি মেসেজ)।

## সীমাবদ্ধতা

- এই সিস্টেম চালুর **পরের** মেসেজই সেভ হয়; পুরোনো কথোপকথন আসবে না।
- নতুন ছবি/ভিডিও/অডিওর HTTPS লিংক সেভ হয় এবং ইনবক্সে দেখা যায়। পুরোনো `[image]` এন্ট্রিতে লিংক না থাকলে Business Suite-এ দেখতে হবে। Meta-এর মিডিয়া লিংকের মেয়াদ শেষ হতে পারে।
- প্রোফাইলের নাম/ছবি Meta অনুমতি দিলে আসে; অনুমতি না থাকলে বিকল্প আইকন দেখা যায়। পুরোনো কথোপকথন খুললে প্রোফাইল আপডেট হয়।
- Purchase ইভেন্ট dataset `1141629002088045`-এ যায়। অন্য Page-এর জন্য আলাদা dataset থাকলে
  Script property `MSGR_DATASET_ID_<PageID>` দিয়ে সেট করুন।
