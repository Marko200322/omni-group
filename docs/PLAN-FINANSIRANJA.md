# Plan finansiranja — prvih 6 meseci (bootstrap)

Status: radni plan za lansiranje. Nema spoljnog kapitala, nema kredita. Firma je registrovana u Srbiji.
Vlasnik doplaćuje **najviše €600 mesečno**, samo dok prihod ne pokrije troškove.

## 1. Troškovi

| Stavka | €/mesec | Izvor |
| --- | ---: | --- |
| Operativni budžet (AI/API, email, alati, marketing minimum) | 550 | `deploy-secrets.local/budget-burn-ledger.template.json` (`monthlyBudgetEur: 550`, VPS i domen isključeni) |
| VPS + domen (procena) | ~50 | stvarni račun hostinga/registra |
| **Ukupno** | **~600** | |

Ako je stvarni račun za VPS/domen drugačiji, svi proračuni ispod se pomeraju za tu razliku.

## 2. Cene (iz koda)

Cene dolaze iz `atina-platform/atina/src/modules/billing/lib/package-delivery-spec.ts` (`anchorByPhase`) za
trenutnu fazu fabrike. **Produkcija radi na `FACTORY_PHASE=M6`** (docs/FACTORY-MACHINE-JA-CLOSEOUT.md). I bez te
promenljive, Docker prod primer daje M6 jer je `ENABLE_SCRAPER` podrazumevano uključen. Faze M0/M1 važe samo u
„lean" režimu i imaju niže cene (npr. setup-quick €349 u M0, €399 u M1, €690 u M6). Zato `FACTORY_PHASE` treba
eksplicitno postaviti i na API-ju i na webu (`NEXT_PUBLIC_FACTORY_PHASE`).

Intro popust (`atina-platform/atina/src/modules/payments/lib/deliverable-intro-promo.ts`): podrazumevano
uključen, **−18% za prvih 50 klijenata** (broje se različiti klijenti sa završenim plaćanjem paketa posle
`DELIVERABLE_INTRO_START_ISO`). Posle 50. klijenta svi plaćaju punu cenu. Ove cene su potvrđene i u lokalnom E2E testu
(iznos na predračunu = intro cena).

### Jednokratni paketi (M6)

| Paket | Puna cena € | Intro −18% € |
| --- | ---: | ---: |
| seo-audit | 490 | 402 |
| setup-quick | 690 | 566 |
| audit, integration, workflow-design, sales-enablement | 890 | 730 |
| setup-custom, landing | 1290 | 1058 |
| custom-software, bundle-ops-clarity | 1490 | 1222 |
| setup-full, white-label-setup, bundle-portal-presence | 1590 | 1304 |
| bundle-sales-launch | 1790 | 1468 |
| website-business | 2290 | 1878 |
| website-ecommerce | 2790 | 2288 |

### Mesečni paketi / retaineri (M6)

| Paket | Puna cena €/mes | Intro −18% €/mes |
| --- | ---: | ---: |
| reputation-management | 249 | 204 |
| support-priority | 299 | 245 |
| vertical-package, ai-support-retainer, email-marketing | 349 | 286 |
| lead-gen-retainer | 449 | 368 |
| support-dedicated | 790 | 648 |

### Pretpostavke za proračun

- **Prosečan paket: €650** (intro). Odgovara „ulaznom" miksu (setup-quick, audit, seo-audit, integration,
  workflow-design, sales-enablement), čiji je intro prosek €648. Prosek svih jednokratnih paketa je €1.125, pa je
  €650 konzervativno.
- **Prosečan retainer: €240/mesec**. To je ispod intro proseka retainera (€332), dakle konzervativno.
- **Rezerva: 25% svakog prihoda** ide na poseban račun (porez, PDV, povraćaji). Ne dira se.
- Paketi u tabeli su **nove prodaje u tom mesecu**. Retaineri su **broj aktivnih retainera u tom mesecu**.
- Napomena: sistem trenutno **ne naplaćuje retainere automatski**. Svaki mesec se šalje novi predračun i ručno
  potvrđuje uplata (IBAN), a scheduler samo osvežava isporuke. Retainer se računa samo ako je uplata stigla.

Formula: prihod = 650 × paketi + 240 × retaineri; neto = prihod × 0,75; doplata vlasnika = min(600, max(0, 600 − neto)).

## 3. Tabela — 6 meseci

### Konzervativni scenario

| | M1 | M2 | M3 | M4 | M5 | M6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Novi paketi | 0 | 1 | 1 | 2 | 2 | 3 |
| Aktivni retaineri | 0 | 0 | 1 | 2 | 3 | 4 |
| Prihod € | 0 | 650 | 890 | 1.780 | 2.020 | 2.910 |
| Rezerva 25% € | 0 | 162,5 | 222,5 | 445 | 505 | 727,5 |
| Neto posle rezerve € | 0 | 487,5 | 667,5 | 1.335 | 1.515 | 2.182,5 |
| Troškovi € | 600 | 600 | 600 | 600 | 600 | 600 |
| Neto − troškovi € | −600 | −112,5 | +67,5 | +735 | +915 | +1.582,5 |
| **Doplata vlasnika €** | **600** | **112,5** | 0 | 0 | 0 | 0 |

- Ukupna doplata vlasnika: **€712,50** (od maksimalnih €3.600).
- Rezerva akumulirana za 6 meseci: **€2.062,50**.
- Zarađeni višak (M3–M6): **€3.300**.
- M3 i M4 su dva uzastopna meseca pokrivenih troškova, pa doplata prestaje trajno od M5.
- Do kraja M3: 2 paketa + 1 retainer = 3 prodaje, što je tik iznad praga od 2.

### Ciljni scenario

| | M1 | M2 | M3 | M4 | M5 | M6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Novi paketi | 1 | 2 | 3 | 3 | 4 | 4 |
| Aktivni retaineri | 0 | 1 | 3 | 5 | 6 | 8 |
| Prihod € | 650 | 1.540 | 2.670 | 3.150 | 4.040 | 4.520 |
| Rezerva 25% € | 162,5 | 385 | 667,5 | 787,5 | 1.010 | 1.130 |
| Neto posle rezerve € | 487,5 | 1.155 | 2.002,5 | 2.362,5 | 3.030 | 3.390 |
| Troškovi € | 600 | 600 | 600 | 600 | 600 | 600 |
| Neto − troškovi € | −112,5 | +555 | +1.402,5 | +1.762,5 | +2.430 | +2.790 |
| **Doplata vlasnika €** | **112,5** | 0 | 0 | 0 | 0 | 0 |

- Ukupna doplata vlasnika: **€112,50**.
- Rezerva akumulirana za 6 meseci: **€4.142,50**.
- Zarađeni višak (M2–M6): **€8.940**.
- M2 i M3 pokrivaju troškove, pa doplata prestaje trajno od M4.
- Intro kapacitet: 17 paketa + retaineri ostaje ispod 50 klijenata, pa ceo period ide po intro ceni. Posle 50.
  klijenta prosečna cena raste za oko 22% (puna cena / intro = 1 / 0,82).

## 4. Pravila

1. **Kraj doplate:** vlasnik prestaje da doplaćuje posle **2 uzastopna meseca** u kojima neto prihod posle
   rezerve pokriva troškove (≥ €600).
2. **Rezerva se ne dira.** 25% svake uplate ide odmah na poseban račun i koristi se samo za porez/PDV i
   eventualne povraćaje.
3. **Kontrolna tačka M3:** ako je do kraja M3 manje od **2 prodaje**, menja se **kanal ili ponuda** (npr. drugi
   ulazni paket, druga niša, direktna prodaja umesto oglasa), **ne budžet**.
4. **Budžet raste samo iz zarađenog novca.** Povećanje troškova iznad €600 je dozvoljeno samo iz viška
   „neto − troškovi" prethodnih meseci, nikad iz doplate vlasnika ili iz rezerve.
5. Doplata vlasnika nikad ne prelazi €600 u mesecu. Ako bi trebalo više, smanjuju se troškovi.

## 5. Napomene i provere pre lansiranja

- **Stripe:** proveriti da li Stripe podržava firmu registrovanu u Srbiji (stripe.com/global). Po pravilu
  **ne podržava**, pa su za start realni putevi **ručna uplata na IBAN** (`PAYMENTS_MODE=manual`,
  `MANUAL_PAYMENT_*`), zatim **PayPal** i **Wise** za strane klijente. Kartice preko Stripe-a ne treba
  računati u plan dok se ne potvrdi.
- **PDV i porez:** konsultovati knjigovođu o PDV obavezi (prag za ulazak u sistem PDV-a, izvoz usluga stranim
  klijentima, mesto prometa usluga) i o načinu oporezivanja. Katalog ne prikazuje PDV posebno; ako se
  PDV obračunava domaćim klijentima na ove iznose (umesto preko njih), neto prihod je manji od tabele.
- **Ponovni proračun:** ako se stvarne cene razlikuju (druga faza, `DELIVERABLE_INTRO_*`, `ANCHOR_MULTIPLIER`) ili
  se prodaje drugačiji miks paketa, preračunati tabele istom formulom sa stvarnim prosekom.
- Troškovi provizija (PayPal/Wise/banka) nisu uključeni. Za PayPal računati okvirno 3–4% po uplati.
- Pratiti stvarnu potrošnju u `budget-burn-ledger.json` (`scripts/m4-budget-burn-tracker.ps1`).
