# GDPR zahtevi lica na koje se podaci odnose (pristup, izvoz, ispravka, brisanje)

Za tebe (vlasnik/admin) kad klijent ili kontakt iz outreach-a traži svoje podatke ili njihovo brisanje. Pravila iz
politike privatnosti (`/legal/privacy`, odeljci 7 i 8) su obaveza: **odgovor u roku od mesec dana** od prijema (45 dana za
zahtev iz Kalifornije), uz mogućnost da prvo potvrdiš identitet. Rokovi čuvanja ispod su iz te politike; knjigovođa i
pravnik treba da ih potvrde pre lansiranja.

## 1. Prijem i evidencija

Zahtev stiže na jedan od tri načina:

| Kanal | Gde ga vidiš |
| --- | --- |
| Email na adresu iz politike privatnosti ili kontakt forma | inbox (forma šalje email, ne pravi zapis u bazi) |
| Klijent iz portala: `POST /api/v1/gdpr/request` (`export`, `delete`, `rectify`, `restrict`) | `GET /api/v1/gdpr/admin/all` |
| Outreach odgovor („ne kontaktirajte me“, „obrišite me“) | inbox / odgovori na outreach |

1. Zapiši datum prijema — od njega teče rok od mesec dana. Ako zahtev nije stigao kroz portal, otvori ga u
   `gdpr_requests` da sve bude na jednom mestu (najlakše: klijent ga pošalje iz portala, ili ga upiši ručno, §8).
2. **Identitet:** odgovaraj samo na email adresu naloga (`users.email`) ili na adresu sa koje je outreach poslat.
   Ako zahtev stiže sa druge adrese, traži potvrdu sa adrese naloga. Ne traži lične dokumente.
3. Nađi nalog:
   ```bash
   C="docker compose -f docker-compose.prod.yml --env-file .env.docker.prod"
   $C exec postgres psql -U atina_user -d atina_saas_db -c \
     "SELECT id, email, name, company, role, is_active, created_at FROM users WHERE lower(email) = lower('kupac@firma.de');"
   ```

**Admin token za API pozive ispod** (admin nalog ima 2FA; lozinka ne ide u istoriju shell-a; `jq`:
`sudo apt-get install -y jq`):

```bash
API=https://api.omnigrouptech.com/api/v1
read -r -p "Admin email: " AE; read -r -s -p "Lozinka: " AP; echo
CH=$(curl -fsS -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "$(jq -n --arg e "$AE" --arg p "$AP" '{email:$e,password:$p}')" | jq -r '.data.challengeToken')
read -r -p "2FA kod: " CODE
TOKEN=$(curl -fsS -X POST "$API/auth/login/2fa" -H 'Content-Type: application/json' \
  -d "$(jq -n --arg c "$CH" --arg k "$CODE" '{challengeToken:$c,code:$k}')" | jq -r '.data.accessToken')
unset AP
```

## 2. Pristup i izvoz (čl. 15 i 20)

```bash
USER_ID=<id iz koraka 1.3>
curl -fsS "$API/gdpr/admin/users/$USER_ID/export" -H "Authorization: Bearer $TOKEN" -o "gdpr-export-$USER_ID.json"
```

JSON sadrži nalog (`subject`) i sve redove iz svake tabele koja upućuje na tog korisnika (`records`, ključ
`tabela.kolona`): porudžbine, uplate, fakture, ugovore, isporuke, CRM kontakte, notifikacije, sesije itd.
Lozinke, tokeni, TOTP i heš ključeva su zamenjeni sa `[redacted]`. Po tabeli najviše 1000 redova (`truncated: true`
znači da ima više — onda dopuni ručno iz baze). `retainedOnErasure` navodi šta se čuva i posle brisanja.

Pošalji klijentu:
- JSON (mašinski čitljiv izvoz = prenosivost);
- PDF-ove faktura i ugovora: klijent ih već ima u portalu (Billing / Documents); ako nema pristup, fajlovi ugovora su u
  volumenu `order_documents` (`/app/data/order-documents/<USER_ID>/`), isporuke u `deliverable_data`
  (`/app/data/client-deliverables/<USER_ID>/<paymentId>/`);
- kratko objašnjenje: svrhe i pravni osnov (politika privatnosti, odeljak 3), primaoci (podobrađivači iz odeljka 5),
  rokovi čuvanja (odeljak 7).

## 3. Ispravka (čl. 16)

| Podatak | Kako |
| --- | --- |
| Ime, firma, telefon | klijent sam u portalu (profil, `PATCH /users/profile`); ti: ime kroz `PATCH /api/v1/users/<id>` (`{"name": "..."}`) |
| Email naloga | nema endpoint-a; SQL ispod (email mora ostati jedinstven) |
| Država / PIB kupca | klijent ih unese pri sledećoj porudžbini (pamte se na nalogu); ili SQL ispod |
| Podaci na **izdatoj fakturi** ili ugovoru | **ne menjaju se.** Faktura je knjigovodstvena isprava: knjigovođa izdaje knjižno odobrenje / ispravku uz novu fakturu. Ugovor je dokaz šta je prihvaćeno; ispravka ide kao novi dokument |

```bash
$C exec postgres psql -U atina_user -d atina_saas_db -c \
  "UPDATE users SET email = lower('nova@firma.de'), updated_at = NOW() WHERE id = '<USER_ID>';"
$C exec postgres psql -U atina_user -d atina_saas_db -c \
  "UPDATE users SET buyer_vat_id = 'DE123456789', buyer_country = 'DE', updated_at = NOW() WHERE id = '<USER_ID>';"
```

## 4. Brisanje (čl. 17) — anonimizacija naloga

Nalog se **ne briše iz baze**: fakture, uplate i pretplate su vezane za korisnika sa `ON DELETE CASCADE`, pa bi
`DELETE FROM users` obrisao i fakture koje zakon traži da čuvaš. Zato endpoint anonimizuje nalog i briše sve ostalo.

```bash
curl -fsS -X POST "$API/gdpr/admin/users/$USER_ID/erase" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"confirmEmail":"kupac@firma.de","reason":"Zahtev od 2027-03-01 (email)","requestId":"<gdpr_requests.id ako postoji>"}'
```

`confirmEmail` mora biti trenutni email naloga (zaštita od pogrešnog `USER_ID`). Odbija se brisanje admin naloga i
sopstvenog naloga. Prvo napravi izvoz (§2) ako ga klijent želi — posle brisanja nije moguć.

**Kad endpoint odbije sa 409 „Resolve before erasure: …“**, prvo reši navedeno:

| Blokada | Šta uraditi |
| --- | --- |
| `active subscription` | SaaS plan je aktivan: otkaži ga u `/admin` i sačekaj kraj plaćenog perioda ili dogovori prekid |
| `PayPal automatic renewal` | PayPal i dalje naplaćuje: `/admin` → „PayPal subscriptions“ → otkaži (ili klijent u portalu „Cancel automatic renewal“) |
| `payment in progress` | potvrdi ili odbij uplatu na čekanju (`/admin` → uplate; `POST /api/v1/payments/reject/<paymentId>`) |
| `published client site` | skini sajt: `POST /api/v1/public-site/admin/client-sites/<slug>/publish` sa `{"publish": false}` |
| `workspace with other members` | drugi članovi radnog prostora prvo izlaze ili se prostor prenosi; tek onda brisanje |

**Šta se dešava** (u jednoj transakciji, sve ili ništa):

- **Briše se:** sesije i API ključevi, push pretplate, notifikacije, moduli, CRM kontakti i lead-ovi tog klijenta, hot
  clients, problem hunter podaci, zadaci, workflow-i, avatar/live call/video sesije, integracije, klijentski sajtovi i
  porudžbine iz njihove prodavnice, product factory projekti, analitika, članstva.
- **Odvezuje se** (zapis ostaje, bez veze sa osobom): logovi, audit događaji, outbound poruke, compliance zapisi.
- **Nalog:** email `erased+<id>@erased.invalid`, ime „Erased user“, telefon/firma/PIB/adresa/IP prazni, nasumična
  lozinka, `is_active = false`. Radni prostor: „Erased workspace“, status `closed`.
- **Čuva se nepromenjeno:** `invoices`, `payments`, `subscriptions`, `recurring_subscriptions`, `revenue_allocations`
  (računovodstvo, do 10 godina
  posle kraja poslovne godine), `order_documents` i `order_document_events` (ugovori i dnevnik prihvatanja — dokaz u
  slučaju spora), `b2b_terms_acceptances`, `deliverable_fulfillment_jobs` (dokaz isporuke), `gdpr_requests` (dokaz da
  je zahtev obrađen). Fakture i ugovori imaju sopstveni snimak podataka kupca (`billing_details`, `render_input`), pa
  ostaju tačni i posle anonimizacije.
- Upisuje se audit događaj `gdpr_erasure`; ako je poslat `requestId`, taj zahtev prelazi u `completed`.

**Fajlovi na disku** (endpoint ih ne dira):
- isporuke (`deliverable_data:/app/data/client-deliverables/<USER_ID>/`) — obriši ih ako nema otvorenog spora ili
  reklamacije:
  ```bash
  $C exec atina-api sh -c 'rm -rf /app/data/client-deliverables/<USER_ID>'
  ```
- ugovori (`order_documents:/app/data/order-documents/<USER_ID>/`) — **čuvaju se** (isto kao `order_documents` u bazi).
- dnevni backup-i sadrže stare podatke do 14 dana (§11 u DEPLOY-NEW-SERVER.md) i ne menjaju se; nestaju sami. Ako se
  baza ikad vraća iz backup-a starijeg od brisanja, ponovi brisanje posle restore-a (`gdpr_requests` i audit
  `gdpr_erasure` u preimenovanoj staroj bazi pokazuju koga).

U odgovoru klijentu navedi šta je obrisano i šta se čuva i do kada (fakture i uplate: zakonski rok; ugovori: dok traje
rok za potraživanja).

## 5. Outreach kontakti (osobe koje nisu klijenti)

Kontakt iz B2B outreach-a nema nalog. Na prigovor („ne pišite mi više“) ili brisanje:

```bash
EMAIL='osoba@firma.de'
$C exec -T postgres psql -U atina_user -d atina_saas_db -v ON_ERROR_STOP=1 -v email="$EMAIL" <<'SQL'
BEGIN;
-- Minimalni zapis da se kontakt nikad više ne kontaktira (politika privatnosti, odeljak 7)
INSERT INTO outreach_suppressions (email, reason, source, note)
VALUES (lower(:'email'), 'objection', 'gdpr_request', 'Data subject request')
ON CONFLICT DO NOTHING;
-- Brisanje: kontakt podaci u outreach-u i CRM-u
UPDATE outbound_messages SET lead_email = NULL, lead_name = NULL, body_html = '', body_text = NULL
 WHERE lower(lead_email) = lower(:'email');
DELETE FROM crm_contacts WHERE lower(email) = lower(:'email');
DELETE FROM leads WHERE lower(email) = lower(:'email');
COMMIT;
SQL
```

Samo prigovor (bez brisanja) = samo `INSERT INTO outreach_suppressions`. Za ceo domen firme upiši red sa `domain`
umesto `email`. Zapis u `outreach_suppressions` se čuva i posle brisanja — bez njega bi osoba opet dobila poruku.

## 6. Ograničenje obrade i prigovor (čl. 18 i 21)

- **Ograničenje** (npr. dok traje spor oko tačnosti): `PATCH /api/v1/users/<id>` sa `{"isActive": false}` — nalog ne
  može da se prijavi, podaci ostaju. Upiši razlog u odgovor zahteva (§8). Vrati sa `{"isActive": true}`.
- **Prigovor na outreach:** §5. **Povlačenje pristanka za kolačiće:** klijent sam u cookie podešavanjima na sajtu.

## 7. Rokovi čuvanja (iz politike privatnosti)

| Podaci | Rok |
| --- | --- |
| Fakture, uplate i podaci porudžbine u njima | do 10 godina posle kraja poslovne godine (srpski računovodstveni i poreski propisi) |
| Ugovori, prihvatanje uslova, zapisi isporuke | dok traje rok za potraživanja iz ugovora (pravnik da potvrdi) |
| Nalog i radni prostor | dok je nalog aktivan; posle zatvaranja brisanje/anonimizacija (§4) |
| Upiti koji nisu doveli do ugovora | do 24 meseca od poslednje prepiske |
| Outreach zapisi | do prigovora; posle toga samo zapis u `outreach_suppressions` |
| Tehnički logovi | koliko je potrebno za bezbednost; backup-i 14 dana |

## 8. Zatvaranje zahteva

```bash
# Lista otvorenih zahteva
curl -fsS "$API/gdpr/admin/all" -H "Authorization: Bearer $TOKEN" | jq '.data'
# Zatvaranje (status: approved | rejected | completed); response = šta je urađeno, ostaje kao dokaz
curl -fsS -X POST "$API/gdpr/admin/<request id>/process" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"status":"completed","response":{"action":"export sent","sentAt":"2027-03-02","channel":"email"}}'
```

Zahtev koji je stigao emailom upiši ručno da i on ima trag:

```bash
$C exec postgres psql -U atina_user -d atina_saas_db -c \
  "INSERT INTO gdpr_requests (user_id, request_type, status, request_payload) VALUES ('<USER_ID>', 'export', 'pending', '{\"channel\":\"email\"}') RETURNING id;"
```

Odbijanje (npr. identitet nije potvrđen ili je zahtev očigledno neosnovan) obrazloži klijentu i navedi da može da se
žali Povereniku (poverenik.rs) ili nadležnom organu u EU/UK (politika privatnosti, odeljak 9).
