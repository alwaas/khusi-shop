# 10 – Owner & Admin Guide (Simple Hinglish)

Ye guide shop **Owner** aur **Accountant** ke liye hai — stock import, UPI verification, late-fee policy, reports, aur backup manage karne ke liye.

---

## 1. Naya Item Add Karna & Barcode Labels Print Karna (`/inventory`)
1. **Add Product / Variant** button dabakar Product Name, SKU, Barcode, Brand, Model, Purchase Cost, Retail/Wholesale/Bulk rates aur Opening Stock bharein.
2. Jin items ke sticker chahiye unhe checkbox se select karein aur **Barcode Labels PDF** par click karke print nikal lein.
3. Agar physical count mein stock kam-zyada mile to **Adjust** button se reason likhkar `Manual Adjustment` ya `Damage Write-Off` karein (direct quantity edit kabhi nahi hoti, har change audit hota hai).

---

## 2. Excel / CSV se Bulk Stock Import (`/purchases`)
1. **Purchases & Import** -> **Excel / CSV Bulk Import** tab kholein.
2. **Excel Template** ya **CSV Template** download karein aur usmein apna stock bhar dein.
3. File upload karein — system **Preview** dikhayega (kitne naye SKU hain, kitne restock honge, aur kin rows mein galti/duplicate hai).
4. **Confirm & Import** dabayein. Jo rows galat hongi unka error report **Import History** tab mein mil jayega, sahi rows bina ruke import ho jayengi.

---

## 3. Customer UPI Payment Verification (`/payments`)
- Jab customer apne Portal se UPI **UTR Number** submit karta hai to payment **Pending Verification** mein rehta hai (tab tak Khata kam nahi hota).
- Apne PhonePe/GPay/Bank app mein paisa check karne ke baad **Payments & UPI** page par **Verify** click karein — tabhi customer ka balance kam hoga. Galat UTR hone par **Reject** dabayein.

---

## 4. Late-Fee Engine Settings (`/admin` -> Late-Fee Engine)
- Default policy conservative rakhi gayi hai: **0.05% per day (Simple Interest)**, **7 din ka Grace Period**, aur **maximum 10% cap**.
- Aap rate, grace period, ya flat fee yahan se badal sakte hain aur **Run Idempotent Job Now** se test kar sakte hain. Ek din ka late fee ek bill par kabhi do baar nahi lagta.

---

## 5. Reports & Profit Dekhna (`/reports`)
- Yahan Daily/Weekly/Monthly/Yearly Sales, GST HSN Summary, Fast/Slow/Dead Stock, aur Udhaar Ageing dikhta hai.
- **Gross Profit & Margin** sirf **Owner** aur authorized **Accountant** ko hi dikhta hai (`Staff` login par hidden rehta hai).
- **Export Excel (.xlsx)** button se CA/GST filing ke liye poori sheet download karein.

---

## 6. Shop Settings, Staff Accounts & Audit Logs (`/admin`)
- **Shop & UPI Settings**: Apni shop ka naam, GSTIN, address, aur UPI VPA (`khusimobile@upi`) update karein.
- **Users & Roles**: Naye Counter Staff ya Accountant banayein.
- **Audit Logs**: Har login, bill, payment verification, return aur stock adjustment ka pakka record dekhein.

---

## 7. Backup & Restore Kaise Karein
- **Quick JSON Snapshot**: `/admin` -> **Backup & Export** -> **Download Full Shop Snapshot (.json)** roz week mein ek baar download karke pen-drive/Google Drive mein rakh lein.
- **Database Backup & Restore**: Docker mein roz automatic `pg_dump` backup `./backups/` folder mein banta hai. Windows par `.\scripts\backup.ps1` chalayein aur restore test karne ke liye `.\scripts\restore.ps1` use karein.
- **Troubleshooting**: Agar koi screen atak jaye to page refresh karein ya `/api/health` par check karein ki PostgreSQL `connected` dikha raha hai ya nahi.
