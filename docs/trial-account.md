# Trial account for a shop client

## 1. Create the account (on the server, after deploying)

```bash
cd <PATH_TO_PROJECT>/backend
.venv/bin/python manage.py migrate
.venv/bin/python manage.py create_trial_account --username karim_essai --company "أحذية كريم"
```

It prints the username and a generated password (like `Essai-P4HE-6VRA`). Options:

| Option | Effect |
|---|---|
| `--email client@mail.com` | real email, so password reset works (default `<username>@trial.invalid`, no mail sent) |
| `--password '...'` | choose the password instead of generating one |
| `--empty` | login only, no demo data |

What the demo contains: 40 shoe products (8 models in 5 sizes, 2 of them low on stock), 5 sellers showing
every state (3 owe money, one settled, one paid ahead), 8 invoices (one cancelled, two walk-in buyers)
and 4 payments (cash, transfer, cheque). Everything is created in one transaction through the same rules
as real use, and it lives in its own organization, separate from other clients.

When the client is ready to use it for real: Settings > reset data clears the demo, or create a fresh
account with `--empty`. To stop the trial, suspend the organization from the Django admin.

## 2. Message to send (Arabic)

Replace the three lines under the link, username and password, then paste it in WhatsApp or SMS.

```
السلام عليكم،

حضّرت لك حساباً تجريبياً على CargoBridge لتجرّب بنفسك تسيير المخزون والفواتير وديون الزبائن.

🔗 الرابط
https://cargobridgedz.com

👤 اسم المستخدم
karim_essai

🔑 كلمة السر
Essai-XXXX-XXXX

في الحساب بيانات تجريبية (40 نوع حذاء و5 زبائن وبعض الفواتير) حتى ترى كيف يعمل. جرّب كل شيء بحرية، لا شيء حقيقي هنا.

خطوات التجربة 👇
1️⃣ من القائمة الجانبية (أو «المزيد» في الهاتف) ادخل إلى «المخزون والفواتير».
2️⃣ في «بيع» اكتب رمز الحذاء في خانة البحث (مثلاً AF1-42) واضغط Enter. كل ضغطة تضيف زوجاً.
3️⃣ ابدأ بكتابة اسم الزبون واختره من القائمة (مثلاً محل الأمل للأحذية)، فيظهر دينه الحالي ودينه بعد الفاتورة. أدخل المبلغ المدفوع ثم اضغط «إنشاء الفاتورة وطباعتها».
4️⃣ في تبويب «الزبائن» ترى كم يدين لك كل زبون، الأكبر ديناً في الأعلى.
5️⃣ اضغط على أي زبون لترى كشف حسابه، ومنه «تسجيل دفعة» عندما يدفع لك، و«طباعة الكشف» لتعطيه نسخة.
6️⃣ في «المنتجات» تضيف أحذيتك وتعدّل الكميات.

بعد التجربة أجهّز لك حسابك الحقيقي ببضاعتك وزبائنك. لأي سؤال أنا في الخدمة 🙏
```
