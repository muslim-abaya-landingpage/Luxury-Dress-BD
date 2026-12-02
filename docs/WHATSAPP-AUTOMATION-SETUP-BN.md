# Muslim Abaya Messenger ও WhatsApp automation setup

এই repository-তে Messenger-এর Page-token, webhook ও auto-reply flow আগে থেকেই ছিল। এখন WhatsApp Cloud API-এর inbound webhook, signature যাচাই, text auto-reply এবং একই Admin Inbox-এ কথোপকথন দেখার flow যোগ হয়েছে। Meta-তে App/Webhook একবার সেট করা এবং account-এ অনুমোদিত permission থাকা এখনও আবশ্যক।

## WhatsApp-এর জন্য Meta প্রস্তুতি

Meta Business-এ WhatsApp Cloud API চালু করে একটি WhatsApp Business Account (WABA) ও business phone number যুক্ত করুন। Business Settings → System Users-এ এমন একটি System User token তৈরি করুন যেটিতে `whatsapp_business_messaging` এবং `whatsapp_business_management` permission আছে; WABA ও phone-number asset-টি ওই user-কে assign করতে হবে। Meta-র account configuration অনুযায়ী `business_management` permission-ও প্রয়োজন হতে পারে। Phone Number ID এবং WABA ID দুটিই Meta Developer/WhatsApp Manager-এর তথ্য থেকে নিন।

App Secret নিন Meta App Dashboard → App Settings → Basic থেকে। আলাদা একটি দীর্ঘ, অনুমান করা কঠিন Webhook Verify Token তৈরি করুন; এতে অন্তত ১৬টি অক্ষর দিন এবং ফাঁকা স্থান রাখবেন না। Verify Token হলো নিজের বানানো value, Meta থেকে পাওয়া access token নয়।

## Admin Setup-এ credentials দিন

Owner account দিয়ে `https://muslimabaya.com/admin-setup.html` খুলে **WhatsApp automation credentials** অংশে WABA ID, Phone Number ID, System User access token, App Secret ও Verify Token দিন। Save করার সময় server token দিয়ে Phone Number ID যাচাই করে এবং ওই নম্বরটি দেওয়া WABA-র অধীনে আছে কি না পরীক্ষা করে। সব secret Apps Script Script Properties-এ রাখা হয়; API response বা পেজ পুনরায় খোলার সময় token/secret ফেরত আসে না। Save করলে কোনো গ্রাহককে message পাঠানো হয় না।

Test recipient, template name ও language ঐচ্ছিক। এগুলো শুধু বিদ্যমান **WhatsApp test template** বোতাম ব্যবহার করতে লাগে। Meta-তে অনুমোদিত template দিন; ডিফল্ট নাম `order_alert` এবং ভাষা `en_US`। বাংলাদেশি test number আন্তর্জাতিক digits format-এ, যেমন `8801XXXXXXXXX`, দেওয়া উচিত। Test বোতাম চাপলে ওই নম্বরে বাস্তব template message যাবে।

Save করার সময় system Graph API দিয়ে WABA-কে app-এর সঙ্গে subscribe করার চেষ্টা করে। Admin Setup-এ “WABA subscription চালু হয়েছে” দেখালেও Meta Developer Dashboard-এর callback ও webhook field আলাদাভাবে একবার সেট করতে হবে।

## Meta webhook একবার চালু করুন

Meta App Dashboard-এর Webhooks/WhatsApp Configuration-এ নিচের Callback URL দিন:

```text
https://muslimabaya.com/api/whatsapp-webhook
```

Verify Token ঘরে Admin Setup-এ সংরক্ষণ করা একই value দিন। Verification সফল হলে Meta callback URL save করতে দেবে। এরপর `whatsapp_business_account` webhook object-এর `messages` field subscribe করুন। WABA subscription সফল না হলে token-এ `whatsapp_business_management` permission আছে কি না, এবং System User-কে সঠিক WABA দেওয়া হয়েছে কি না দেখুন।

Webhook POST-এ আসা `X-Hub-Signature-256` Apps Script-এ সংরক্ষিত App Secret দিয়ে যাচাই হয়। ভুল signature, ভুল phone-number ID বা অচেনা object-এর event message handling-এ ঢোকে না। WhatsApp message ID দিয়ে duplicate delivery বাদ দেওয়া হয়। Relay Meta-কে দ্রুত `200` দেয় এবং Apps Script delivery-তে সাময়িক সমস্যা হলে সীমিত retry করে।

## Automation কী করবে

গ্রাহকের text message-এ greeting, দাম, delivery, payment, return/exchange ও size-সংক্রান্ত পরিচিত প্রশ্নের জন্য পূর্বনির্ধারিত বাংলা উত্তর পাঠানো হবে। গ্রাহক order ID দিলে মিল থাকা অর্ডারের সীমিত status তথ্য দেখানো হবে। শুধু ফোন নম্বর দিয়ে অর্ডারের তথ্য প্রকাশ করা হয় না। ছবি, audio, document বা অন্য media message Admin Inbox-এ record হবে, তবে bot নিজে media-র বিষয়বস্তু বুঝে উত্তর দেবে না।

Messenger Page এবং WhatsApp Business conversation একই `admin-inbox.html` পেজের channel selector-এ দেখা যাবে। WhatsApp-এর ক্ষেত্রে সাধারণ text reply কাজ করবে; Messenger-এর product-card control দেখানো হবে না। WhatsApp-এর `messages` webhook থেকে আসা inbound message customer-service conversation window খুলে দেয়। Window পেরিয়ে গেলে Meta সাধারণ text reply প্রত্যাখ্যান করতে পারে; তখন সংশ্লিষ্ট use-case-এর অনুমোদিত template ব্যবহার করতে হবে।

প্রথম smoke test হিসেবে business WhatsApp number-এ নিজের test phone থেকে “দাম কত?” পাঠান। Admin Inbox-এ inbound message, bot reply এবং contact name দেখা যাচ্ছে কি না দেখুন। 24-hour window-এর পরে inbox text reply test না করে approved template flow ব্যবহার করুন।

## Messenger credentials

Messenger-এর Page/System User token আগের মতোই Admin Setup → **Messenger Page Access Token** অংশে যোগ করুন। Backend নির্বাচিত Page-এর ID-এর সঙ্গে token মিলিয়ে নেয় এবং token-টি ফেরত দেখায় না। Meta-তে Messenger callback URL হলো:

```text
https://muslimabaya.com/api/messenger-webhook
```

Apps Script Script Properties-এ `MSGR_VERIFY_TOKEN` বসিয়ে Meta Webhooks-এর Verify Token-এ একই value ব্যবহার করুন। Production webhook request-এর signature check চালু রাখতে Cloudflare Pages project-এ `MSGR_APP_SECRET` নামের Secret হিসেবে Meta App Secret যোগ করুন। Repository-তে Messenger route এই Cloudflare secret থাকলে signature validate করে; secret না থাকলে legacy compatibility-র জন্য validation optional থাকে. Messenger app webhook field-এ `messages` ও প্রয়োজনীয় postback/receipt fields subscribe করুন। এই integration business/account-side callback subscription স্বয়ংক্রিয়ভাবে বদলায় না।

## WhatsApp OTP-এর আলাদা configuration

এই Admin Setup form Apps Script-এর inbound/outbound conversation integration-এর credentials রাখে। বিদ্যমান order OTP sender আলাদা Cloudflare Worker-এ চলে, তাই token rotate করলে Worker project-এও `WHATSAPP_ACCESS_TOKEN` ও `WHATSAPP_PHONE_NUMBER_ID` secret/binding আপডেট করুন। OTP flow-র `OTP_TOKEN_SECRET` আগের মতো Worker-এ থাকবে। Apps Script-এর credentials save করলে Worker binding নিজে থেকে বদলায় না।

## Deployment

Source code merge/push হওয়ার আগে tests চালান। Repository-র `main` branch-এ Apps Script source পরিবর্তন push হলে workflow live Apps Script deployment update করে; Cloudflare Pages deployment-ও repository branch-এর deployment configuration অনুযায়ী হতে পারে। তাই আগে review/test branch-এ যাচাই করে তারপর production branch-এ merge করুন। Live Meta credentials না থাকলে callback subscription, real auto-reply এবং template send production account-এ পরীক্ষা করা যাবে না।

## অফিসিয়াল Meta নির্দেশনা

- [Messenger Platform getting started](https://developers.facebook.com/documentation/business-messaging/messenger-platform/get-started)
- [Messenger Platform webhooks](https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks)
- [WhatsApp Cloud API getting started](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started)
- [WhatsApp webhooks overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview)
- [WhatsApp message templates](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview)
