# Invoice and proforma tax treatment by buyer country

Proformas, invoices, invoice emails and the dashboard's printable invoice choose their VAT wording from the
**buyer's country**. That is the ISO country from B2B checkout (`buyer_country`). For older orders without it, the
country comes from the VAT ID prefix (`EL` → GR, `XI` → GB). Code: `atina-platform/atina/src/modules/payments/lib/invoice-tax-notes.ts`.
To preview the documents with placeholder company data, run `npm run invoice:samples -- <outDir>` in `atina-platform/atina`.

**Nothing here is tax advice.** The built-in wording is a draft. The accountant must confirm every item in
[What the accountant must confirm](#what-the-accountant-must-confirm) before the first invoice of that kind is issued.

## Cases

| Buyer | Treatment (`taxTreatment` on the invoice row) | VAT amount | VAT box on the document |
| --- | --- | --- | --- |
| EU country (incl. GR/`EL…`) with a valid VAT ID | `eu_reverse_charge` | none | "Promet nije predmet oporezivanja PDV-om u Republici Srbiji – mesto prometa usluge je u inostranstvu (član 12. stav 4. ZPDV). PDV obračunava primalac usluge. / Not subject to Serbian VAT – place of supply is abroad (Art. 12(4) Serbian VAT Law). Reverse charge … (Art. 196 Council Directive 2006/112/EC)." plus "PDV broj primaoca / Customer VAT ID: DE123456789." The buyer VAT ID also appears in the buyer block. |
| EU country **without** a valid VAT ID | `foreign_b2b` | none | The non-EU text below, without the reverse charge reference, because reverse charge needs the customer's VAT number. |
| United Kingdom (GB, `XI…`) | `uk_reverse_charge` | none | "… mesto prometa usluge je u inostranstvu (član 12. stav 4. ZPDV). PDV u Ujedinjenom Kraljevstvu obračunava primalac usluge. / Outside the scope of Serbian VAT … UK reverse charge: the customer accounts for any UK VAT due (section 8 VAT Act 1994)." The customer's GB VAT number is added when it is valid. |
| Any other foreign country (US, CH, NO, JP, …) | `foreign_b2b` | none | "Promet nije predmet oporezivanja PDV-om u Republici Srbiji – mesto prometa usluge je u inostranstvu (član 12. stav 4. ZPDV). / Not subject to Serbian VAT – place of supply is abroad … Any VAT/GST due in the recipient's country is accounted for by the recipient." |
| Serbia (RS), `INVOICE_VAT_STATUS=not_in_vat_system` | `domestic` | none | "PDV nije obračunat – izdavalac računa nije obveznik PDV-a (član 33. ZPDV). / No VAT charged – the supplier is not registered for VAT in Serbia (Art. 33 Serbian VAT Law)." |
| Serbia (RS), `INVOICE_VAT_STATUS=in_vat_system` | `domestic` | `INVOICE_DOMESTIC_VAT_RATE` (20%), **included** in the amount paid | "PDV obračunat po stopi od 20% (član 23. ZPDV); iznos za uplatu sadrži PDV. / VAT charged at 20% … the amount payable includes VAT." The totals show the subtotal (osnovica), a VAT 20% row and the total. On final invoices, a SEF line is added (see below). |
| Serbia (RS), VAT status not set | `domestic` | none | No VAT box. The production boot warning `INVOICE_VAT_STATUS_NOTE is not set (nor INVOICE_VAT_STATUS)` fires. |
| No country and no VAT ID (old orders) | none | none | Same as before: no VAT box. |

`INVOICE_REVERSE_CHARGE_ENABLED=false` hides the VAT box for foreign buyers only. The Serbian treatment does not depend on it.

### Serbian buyers: amounts in RSD

Package and plan prices are in EUR. On a document for a Serbian buyer that is not in RSD:

- In production there is no live NBS exchange rate source, so the document prints this clause instead of the RSD amounts:
  "Iznos u dinarima obračunava se po srednjem kursu NBS na dan prometa. / The RSD amount is calculated at the National
  Bank of Serbia middle exchange rate on the date of supply."
- The PDF renderer also accepts an explicit rate (`rsdExchangeRate`). With a rate, the totals box adds a
  "PROTIVVREDNOST / EQUIVALENT (RSD)" section (VAT and total in RSD) and the line "Srednji kurs NBS na dan …".
  Nothing in the app supplies that rate yet. The sample `invoice-rs-buyer-in-vat-system.pdf` uses a placeholder rate.

### Serbian buyers: SEF (e-faktura)

There is **no SEF integration**. The app does not send anything to the Sistem elektronskih faktura. While
`INVOICE_VAT_STATUS=in_vat_system`, final invoices (not proformas) to Serbian buyers carry this line:
"Faktura se izdaje i u Sistemu elektronskih faktura (SEF); ovaj PDF je informativna kopija." It means the
accountant (or the owner) must **issue the same invoice in SEF by hand**, usually from the admin payment confirmation.
`INVOICE_SEF_NOTE` replaces the text. Set it to `off` to drop the line, or to any text to print it on invoices
whatever the VAT status.

### How VAT is stored

For a Serbian buyer while the seller is in the VAT system, the paid amount is treated as **VAT-inclusive**. The
invoice row stores `amount` = subtotal and `tax_amount` = VAT, so `total_amount` still equals what was paid.
`billing_details` also stores `vatRate`, `vatAmount`, `subtotal`, `taxTreatment` and `sellerVatStatus`, so the
dashboard printable invoice shows the same VAT split. Invoices issued before this change have none of these fields
and render as before.

## Environment variables

| Variable | Meaning |
| --- | --- |
| `INVOICE_VAT_STATUS` | `not_in_vat_system` or `in_vat_system`. Drives VAT on invoices to Serbian buyers and the SEF line. |
| `INVOICE_VAT_STATUS_NOTE` | Seller status line on every document. Empty → preset text for `INVOICE_VAT_STATUS`. A preset key works on its own as before. |
| `INVOICE_DOMESTIC_VAT_RATE` | VAT rate for Serbian buyers while in the VAT system (default `20`). |
| `INVOICE_DOMESTIC_NOTE` | Replaces the Serbian VAT box text. |
| `INVOICE_SEF_NOTE` | SEF line (empty = default while in the VAT system, `off` = never). |
| `INVOICE_REVERSE_CHARGE_NOTE` / `INVOICE_UK_REVERSE_CHARGE_NOTE` / `INVOICE_FOREIGN_B2B_NOTE` | Replace the EU, UK and other-foreign VAT box texts. A custom EU or UK text replaces the whole box, including the "Customer VAT ID" sentence. |

## What the accountant must confirm

1. **Seller VAT status.** Choose `INVOICE_VAT_STATUS`. If the company enters the VAT system later, change it on the
   day of registration. Documents issued before that keep their stored treatment.
2. **EU wording.** Confirm the čl. 12 st. 4 ZPDV + Art. 196 Directive 2006/112/EC text, and that showing the
   customer's VAT ID on the document is sufficient. VAT IDs are checked **for format only, not in VIES**. Say
   whether a VIES check must be done (and kept on file) before an invoice is issued.
3. **EU buyer without a valid VAT ID.** The app prints the general "place of supply abroad" text without reverse
   charge. Confirm this, or whether such buyers must be treated differently or refused.
4. **UK wording.** Confirm "outside the scope of Serbian VAT" + "UK reverse charge (section 8 VAT Act 1994)" for B2B services.
5. **Other countries.** Confirm the čl. 12 st. 4 ZPDV text. The documents deliberately do not say "izvoz" (export
   of services), because these services are outside the scope of Serbian VAT, not exempt exports. Confirm which
   phrase the accountant wants.
6. **Serbian buyer, not in the VAT system.** Confirm the "član 33. ZPDV" reference and wording.
7. **Serbian buyer, in the VAT system.**
   - Confirm the 20% rate and the "član 23. ZPDV" reference.
   - Confirm that prices are **VAT-inclusive**: the customer pays the listed price and VAT is split out of it.
     If VAT must be **added on top** of the EUR price for Serbian buyers, checkout needs a code change. This change
     does not do that.
8. **SEF.** Confirm that every invoice to a Serbian business buyer must be issued in SEF while in the VAT system, who
   issues it, and whether anything applies while outside the VAT system. Turn the line off with `INVOICE_SEF_NOTE=off`
   if it does not apply.
9. **RSD.** Confirm that EUR invoices with the NBS middle rate clause are acceptable for Serbian buyers, which date
   applies (date of supply vs. date of payment), and whether the RSD amounts must be printed. In that case, a rate
   source has to be added.
10. **Proformas.** Proformas carry the same VAT box and amounts. Confirm that this is acceptable, especially for a
    Serbian buyer while in the VAT system, where an advance payment may itself require an advance invoice.
