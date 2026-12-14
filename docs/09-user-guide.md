# 09 – Shop Staff & Billing User Guide (Simple Hinglish)

Khusi Mobile Accessories Shop ERP use karna bahut aasaan hai. Neeche har daily kaam ke step-by-step tareeke diye gaye hain:

---

## 1. Login Kaise Karein (First Login)
1. Browser mein app URL kholein (jaise `http://localhost:3000` ya aapki shop ka domain).
2. Apna **Email** aur **Password** daalein aur **Sign In to Shop ERP** par click karein.
3. Agar aap **Staff** hain to aapko sirf billing, stock aur customer khata dikhega (purchase rate ya profit nahi dikhega).

---

## 2. 30 Second Mein Naya Bill Kaise Banayein (`/billing`)
1. Sidebar ya upar **New Bill** button par click karein.
2. **Barcode Scan ya Search**: `F2` button dabayein, barcode scan karein ya item ka naam/SKU type karein (`Enter` dabate hi item bill mein add ho jayega).
3. **Customer Select Karein**:
   - Agar walk-in cash customer hai to **Walk-in Cash Customer** chunein (Retail rate lagega).
   - Agar koi wholesale/udhaar dukandar hai to unka naam chunein — rate apne aap **Wholesale** ya **Bulk** ho jayega.
4. **Payment Mode Chunein**:
   - **Cash / UPI / Bank / Card** chunein aur **Paid Now (₹)** mein jitne paise mile wo likhein.
   - Agar udhaar (Baaki) rakhna hai to **Full Udhaar (₹0)** ya half payment daalein aur **Due Date** select karein.
   - UPI payment ke liye **Show UPI QR** click karke customer ko QR scan karwayein.
5. **Generate Bill (Bill Banao)** dabayein — turant **Invoice PDF** aur **Print Bill** mil jayega, aur sabhi devices par stock apne aap kam ho jayega!

### Agar Internet Chala Jaye (Offline Billing)
- Internet band hone par bhi aap **Generate Bill** kar sakte hain.
- Bill aapke browser ke **Offline Billing Queue** mein safe save ho jayega.
- Jaise hi internet wapas aayega, upar **Sync Offline Queue** button se bill server par sync ho jayega. Agar kisi item ka stock kam pad gaya to system aapko **Conflict** alert dikhayega, galat stock kabhi deduct nahi hoga.

---

## 3. Stock Check & Low Stock Purchase List (`/inventory`)
- **Catalog Tab**: SKU, barcode, brand, model ya stock status (**Green** = OK, **Amber** = Kam hone wala, **Red** = Turant mangwayein) se search karein.
- **Stock Movement Ledger Tab**: Har item kab aaya aur kab bika uska poora hisaab dekhein.
- **Low Stock & Purchase List Tab**: Supplier ke hisaab se **Export PDF**, **Export Excel** ya **Share on WhatsApp** karke order bhejein.

---

## 4. Customer Udhaar / Khata Aur Payment Collection (`/customers`)
1. **Customers & Khata** page par customer search karein (ya **Only Udhaar Due** tick karein).
2. **Open Khata** par click karke unka poora ledger, `0-7`, `8-30`, `30+` din ka baaki hisaab, aur **Ledger PDF** dekhein.
3. **Collect Payment (Jama)** form mein Cash/UPI entry karein ya **WhatsApp Reminder** button se seedha `wa.me` reminder bhejein.

---

## 5. Returns (Maal Wapasi) (`/returns`)
1. **Returns** page par purana **Invoice** select karein.
2. Wapas aane wala item aur quantity chunein.
3. **Stock Action**:
   - **Restock Good**: agar maal sahi hai (stock wapas badh jayega).
   - **Damaged Write-Off**: agar piece toota/kharab hai (bechne layak stock mein nahi judega).
4. **Settlement**: **Credit Note** (udhaar kam hoga) ya **Cash/UPI Refund** chunein aur **Confirm Return** karein.
