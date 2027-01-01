# Deploy na novi server (od nule)

Runbook za podizanje produkcije Omni Group na **novom** serveru, korak po korak. Stari `164.68.127.15` je ugašen;
ovaj dokument ne pretpostavlja ništa sa njega.

- Grana koja se deployuje: **`main`** (PR #119 je merge-ovao launch kod u `main`; F-18 zatvoren).
- Sve komande su za Ubuntu 24.04 LTS i pokreću se **na serveru** (bash). Windows skripte su opisane u §15.
- Spisak env promenljivih: [`LAUNCH-ENV-CHECKLIST.md`](./LAUNCH-ENV-CHECKLIST.md). Status: [`OMNI-FACTORY.md`](./OMNI-FACTORY.md) §B1 (F-01…F-05).
- Stack iz `docker-compose.prod.yml`: `postgres`, `redis`, `atina-api`, `web`, `caddy` (profil `tls`) + jednokratni
  `migrate` i `seed` (profil `setup`).

---

## 0. Šta ti treba pre početka

- [ ] Zakupljen server (§1), IP adresa i root pristup.
- [ ] Pristup DNS panelu za `omnigrouptech.com` (Spaceship).
- [ ] Tvoj SSH javni ključ (`~/.ssh/id_ed25519.pub`; ako ga nemaš: `ssh-keygen -t ed25519`).
- [ ] Podaci za env: IBAN, SWIFT, naziv računa i banke, podaci firme (naziv, PIB/MB, adresa), Resend API ključ i
      verifikovan domen pošiljaoca, Telegram bot token + chat id, AI ključ (OpenRouter).
- [ ] Odluka o datumu lansiranja (za `DELIVERABLE_INTRO_START_ISO`).

---

## 1. Provajder i veličina servera

**Preporuka: Contabo, 8 vCPU / 24 GB RAM** (u OMNI-FACTORY §E: „VPS 8 · 24 GB“). Contabo povremeno menja imena
planova („Cloud VPS 10/20/30“…) — biraj po specifikaciji, ne po imenu. Lokacija: EU (Nemačka), zbog DSGVO i latencije.
Proveri aktuelnu cenu na contabo.com; budžet za VPS + domen u [`PLAN-FINANSIRANJA.md`](./PLAN-FINANSIRANJA.md) je ~€50/mes.

### Zašto toliko RAM-a (izmereno 2026-12-10 na lokalnom stack-u, isti kod)

| Proces | Izmereno | Napomena |
| --- | ---: | --- |
| Postgres | ~160 MB | prazna/test baza; raste sa podacima (shared_buffers + cache) |
| Redis | ~8 MB | u compose-u ograničen na `REDIS_MAXMEMORY=512mb` |
| Atina API | ~300 MB | izmereno u dev modu (ts-node-dev) — gornja granica; autonomy scheduler (glavni potrošač RAM-a) je OFF na lansiranju |
| Web (Next.js standalone) | ~155 MB | posle 15 renderovanja stranica; heap ograničen na 512 MB, `mem_limit: 1536m` |
| Caddy | ~30–50 MB | procena |
| **Ukupno u radu** | **~0,7–1 GB** | |
| `next build` (web image) | **2,3 GB vrh** | izmereno (`npm run build`, 4 jezgra) |
| `tsc` build (atina image) | **0,9 GB vrh** | izmereno |
| **Vrh tokom deploy-a** | **~5 GB** | oba build-a paralelno + stack koji radi + Docker/BuildKit + OS |

Zaključak:
- **8 GB** radi, ali je tesno tokom build-a (bez swap-a rizik od OOM-a).
- **12 GB** je razuman minimum.
- **24 GB** (preporuka) daje prostor za rast baze, rebuild bez gašenja servisa i kasnije paljenje autonomy/scraper
  modula, a razlika u ceni je mala. Disk: najmanje 100 GB (Docker image-i + backup-i 14 dana).

---

## 2. Prvo logovanje i osnovno podešavanje

```bash
ssh root@NOVI_IP

apt-get update && apt-get -y upgrade
apt-get install -y ca-certificates curl git ufw fail2ban unattended-upgrades rsync dnsutils
timedatectl set-timezone Europe/Belgrade
hostnamectl set-hostname omni-prod

# Swap 4 GB — osiguranje za build vrhove (i na 24 GB ne smeta)
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

# Redis (u Docker-u) traži overcommit, inače loguje upozorenje i snimanje na disk može da padne
echo 'vm.overcommit_memory = 1' > /etc/sysctl.d/99-redis.conf && sysctl --system >/dev/null

# Automatske bezbednosne zakrpe
dpkg-reconfigure -plow unattended-upgrades
```

---

## 3. SSH hardening i firewall

Napravi korisnika `omni` sa sudo pravom i tvojim ključem, pa tek onda isključi root i lozinke.

```bash
adduser --disabled-password --gecos "" omni
usermod -aG sudo omni
mkdir -p /home/omni/.ssh
cp /root/.ssh/authorized_keys /home/omni/.ssh/authorized_keys   # ili nalepi svoj .pub ključ
chown -R omni:omni /home/omni/.ssh && chmod 700 /home/omni/.ssh && chmod 600 /home/omni/.ssh/authorized_keys
echo 'omni ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/omni && chmod 440 /etc/sudoers.d/omni
```

**U drugom terminalu proveri** da `ssh omni@NOVI_IP` radi. Tek onda:

```bash
cat > /etc/ssh/sshd_config.d/99-hardening.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
EOF
sshd -t && systemctl restart ssh

ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status verbose

systemctl enable --now fail2ban
```

> **Važno — Docker zaobilazi ufw.** Port koji Docker objavi (`ports:` u compose-u) je dostupan sa interneta čak i
> kad ga ufw ne dozvoljava. Zato u §6 `ATINA_PORT` i `WEB_PORT` vezujemo na `127.0.0.1`, pa su spolja otvoreni samo
> 80/443 (Caddy). Ovo je bitno i za tačan IP posetioca u rate limit-u (`TRUST_PROXY` / `BFF_FORWARD_CLIENT_IP`).

---

## 4. Instalacija Docker-a

```bash
curl -fsSL https://get.docker.com | sh
usermod -aG docker omni
systemctl enable --now docker
docker --version && docker compose version
```

**Ograničenje Docker logova (preporučeno na hostu):** `docker-compose.prod.yml` već ograničava logove po
kontejneru (`json-file`, 10 MB × 5 fajlova). Za sve kontejnere na mašini (uključujući jednokratne build/run):

```bash
sudo tee /etc/docker/daemon.json <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "5"
  }
}
EOF
sudo systemctl restart docker
```

Posle restarta Docker-a ponovo `docker compose ... up -d` da podignete stack.

Odjavi se i prijavi kao `omni` (da grupa `docker` važi). Sve dalje radi kao `omni`.

---

## 5. Kloniranje repozitorijuma

Folder **mora** biti `/opt/omni-group`: imena kontejnera (`omni-group-postgres-1`, …) dolaze iz imena foldera, a
backup skripte (`scripts/vps-atina-pg-backup.sh`, `scripts/vps-atina-restore-drill.sh`) računaju na njih.

```bash
sudo mkdir -p /opt/omni-group && sudo chown omni:omni /opt/omni-group
git clone --branch main https://github.com/Marko200322/omni-group.git /opt/omni-group
cd /opt/omni-group
git log --oneline -1     # zapiši SHA — treba za rollback (§13)
chmod +x scripts/*.sh
```

---

## 6. Env fajlovi (tri fajla, nikad u git)

| Fajl | Za šta | Polazni primer |
| --- | --- | --- |
| `/opt/omni-group/.env.docker.prod` | compose promenljive: baza, domeni, portovi, **build argumenti weba** (`NEXT_PUBLIC_*`) | `.env.docker.prod.example` |
| `/opt/omni-group/atina-platform/atina/.env.docker.prod` | Atina API (tajne, plaćanje, email, Telegram, firma, AI) | `atina-platform/atina/.env.docker.prod.example` |
| `/opt/omni-group/apps/omnigroup-web/.env.production` | Web (sesija, BFF, kontakt, firma za footer/impressum) | `apps/omnigroup-web/.env.production.example` |

Značenje svake promenljive i šta je obavezno: [`LAUNCH-ENV-CHECKLIST.md`](./LAUNCH-ENV-CHECKLIST.md).

```bash
cd /opt/omni-group
cp .env.docker.prod.example .env.docker.prod
cp atina-platform/atina/.env.docker.prod.example atina-platform/atina/.env.docker.prod
cp apps/omnigroup-web/.env.production.example apps/omnigroup-web/.env.production
chmod 600 .env.docker.prod atina-platform/atina/.env.docker.prod apps/omnigroup-web/.env.production

# Jake tajne (pokreni više puta, za svaku tajnu posebno)
openssl rand -base64 48 | tr -d '\n=/+' ; echo
```

### 6.1 Root `.env.docker.prod` (minimum)

```dotenv
DB_NAME=atina_saas_db
DB_USER=atina_user
DB_PASSWORD=<jaka-lozinka — ISTA kao u atina .env.docker.prod>
REDIS_PASSWORD=<jaka-lozinka — ISTA u root .env.docker.prod i atina .env.docker.prod>
SITE_DOMAIN=omnigrouptech.com
API_DOMAIN=api.omnigrouptech.com
ATINA_PORT=127.0.0.1:3000
WEB_PORT=127.0.0.1:3010
AUTONOMY_ENABLED=false
AUTONOMY_AUTO_START_SCHEDULER=false

# Build argumenti weba. Compose ih prosleđuje kao ARG i oni POBEĐUJU vrednosti iz .env.production
# (podrazumevano je M6 i registracija zatvorena!). Moraju biti ovde.
NEXT_PUBLIC_FACTORY_PHASE=M6
NEXT_PUBLIC_REGISTRATION_ENABLED=true
NEXT_PUBLIC_SITE_URL=https://omnigrouptech.com
NEXT_PUBLIC_ATINA_API_BASE=https://api.omnigrouptech.com
NEXT_PUBLIC_MONTHLY_BUDGET_EUR=550
NEXT_PUBLIC_PROD_MODE=full
```

### 6.2 Atina `atina-platform/atina/.env.docker.prod` (ključne stavke)

```dotenv
NODE_ENV=production
APP_URL=https://api.omnigrouptech.com
WEB_APP_URL=https://omnigrouptech.com
DB_HOST=postgres
DB_PASSWORD=<isto kao root DB_PASSWORD>
REDIS_HOST=redis
JWT_SECRET=<≥32 znaka>
JWT_REFRESH_SECRET=<≥32 znaka, različit>
ADMIN_EMAIL=<tvoj admin email>
ADMIN_PASSWORD=<jaka lozinka>

PAYMENTS_MODE=manual
ALLOW_MANUAL_PAYMENTS_IN_PRODUCTION=true
MANUAL_PAYMENT_ACCOUNT_NAME=<naziv računa>
MANUAL_PAYMENT_IBAN=<IBAN>
MANUAL_PAYMENT_BANK=<banka>
MANUAL_PAYMENT_SWIFT=<SWIFT/BIC>
COMPANY_LEGAL_NAME=<pun naziv firme>
COMPANY_TAX_ID=<PIB>
COMPANY_REGISTRATION_NUMBER=<MB>
COMPANY_ADDRESS=<registrovana adresa>
# Štampa se u zaglavlju i podnožju SVAKE fakture i predračuna i prima mejlove „payment pending“.
# Prazno = ADMIN_EMAIL (tvoj admin login bi bio na fakturama) — stavi javnu adresu, npr. billing@omnigrouptech.com.
PAYMENT_NOTIFY_EMAIL=<javna billing adresa>
# INVOICE_REVERSE_CHARGE_NOTE / INVOICE_UK_REVERSE_CHARGE_NOTE / INVOICE_FOREIGN_B2B_NOTE: prazno = ugrađeni EN+SR tekst; knjigovođa mora da potvrdi
INVOICE_VAT_STATUS=<not_in_vat_system ili in_vat_system — odluka knjigovođe; vidi docs/INVOICE-TAX-TREATMENT.md>
# INVOICE_VAT_STATUS_NOTE: prazno = tekst za INVOICE_VAT_STATUS; INVOICE_DOMESTIC_VAT_RATE (20) / INVOICE_SEF_NOTE važe samo za kupce iz Srbije
# INVOICE_PLACE_OF_ISSUE: prazno = grad iz COMPANY_ADDRESS

REGISTRATION_ENABLED=true
FACTORY_PHASE=M6
DELIVERABLE_INTRO_START_ISO=<datum lansiranja: 2027-02-05T00:00:00Z>
DELIVERABLE_FULFILLMENT_REQUIRE_QA=true

RESEND_API_KEY=<ključ>
CONTACT_EMAIL_FROM=<noreply@verifikovan-domen>
TELEGRAM_BOT_TOKEN=<token>
TELEGRAM_CHAT_ID=<chat id>
ADMIN_TELEGRAM_NOTIFY=true
AI_URL=https://openrouter.ai/api/v1
AI_KEY=<ključ>

# PayPal Business (opciono, vidi §6.4). Bilo koji od prva tri prazan = dugme „Pay with PayPal“ se ne prikazuje, IBAN radi normalno.
PAYPAL_CLIENT_ID=<Live Client ID>
PAYPAL_CLIENT_SECRET=<Live Secret>
PAYPAL_WEBHOOK_ID=<Webhook ID iz PayPal aplikacije>
PAYPAL_MODE=live
# PAYPAL_API_BASE_URL ne postavljati (samo lokalni mock; u produkciji se ignoriše)
# Automatska mesečna naplata (PayPal Subscriptions, §6.6). Podrazumevano uključeno kad je PayPal uključen.
PAYPAL_SUBSCRIPTIONS_ENABLED=true
# Dani posle plaćenog perioda pre „lapse“ (npr. gašenje sajta) kad je pretplata otkazana ili suspendovana.
PAYPAL_SUBSCRIPTION_GRACE_DAYS=7

# Website subscription — klijentski domeni (vidi §7.1). Bez ovoga se koristi host iz WEB_APP_URL i njegova A adresa
# iz DNS-a; IP upiši eksplicitno da DNS provera i uputstva klijentu ne zavise od DNS-a unutar kontejnera.
CUSTOM_DOMAIN_DNS_IPV4=<NOVI_IP>
# CUSTOM_DOMAIN_DNS_TARGET=omnigrouptech.com   # CNAME cilj za www/poddomene klijenta (podrazumevano host iz WEB_APP_URL)

# Ostaje ISKLJUČENO na lansiranju (vidi §14)
OUTREACH_SEND_ENABLED=false
LEAD_LIVE_HARVEST_ON_KICKOFF=false
AUTONOMY_ENABLED=false
```

`TRUST_PROXY` ne treba postavljati — podrazumevana vrednost (`loopback, linklocal, uniquelocal`) je tačna za ovaj compose.

### 6.2.1 Zaštita pri pokretanju — API odbija podrazumevane tajne

Sa `NODE_ENV=production` Atina API (i `migrate` / `seed`, jer čitaju isti config) **neće da se pokrene** i u logu
ispisuje koji ključ ne valja — vrednost se nikad ne štampa:

```
Refusing to start with NODE_ENV=production: insecure secrets.
  - ADMIN_PASSWORD: uses a default/example value committed in the repository
```

Odbija se ako je bilo koja od ovih pet promenljivih prazna ili ima vrednost koja postoji u repozitorijumu:
`JWT_SECRET`, `JWT_REFRESH_SECRET`, `DB_PASSWORD`, `ADMIN_PASSWORD`, `REDIS_PASSWORD`.

- „Vrednost iz repozitorijuma“ = podrazumevana vrednost u kodu, `config/env-aggregator.json`, svi `*.env*.example`
  fajlovi, compose fajlovi, CI (`.github/workflows`) i verify skripte — npr. `Admin@123456`, `atina_password`,
  `atina`, `ci-compose-placeholder`, `ci-jwt-secret-at-least-32-characters-long`, sve `change-me-…` / `change-this-…`
  vrednosti. Spisak je u `atina-platform/atina/src/config/production-secrets.ts`; test pada ako neko doda novu
  podrazumevanu tajnu u repo, a ne doda je na spisak.
- Ista provera važi za sve ključeve: lozinka baze ne sme da bude ni podrazumevana admin lozinka, i obrnuto.
- `JWT_SECRET` i `JWT_REFRESH_SECRET` moraju imati najmanje 32 znaka.
- Posle konekcije na bazu API proverava i **admin naloge u bazi**: ako neki admin još ima lozinku `Admin@123456` ili
  `change-me-strong-admin-password` (npr. seed je pušten pre nego što je `ADMIN_PASSWORD` promenjen), API odbija start i
  ispisuje email tog naloga. Rešenje: jaka `ADMIN_PASSWORD` u `atina-platform/atina/.env.docker.prod`, pa
  `$C --profile setup run --rm seed` (vraća admin lozinku na vrednost iz env-a, §9), pa ponovo `up`.

Svaku tajnu generiši posebno (`openssl rand -base64 48 | tr -d '\n=/+'`, gore). Ako `atina-api` posle deploy-a stalno
pada i restartuje se, prvo pogledaj `$C logs --tail=30 atina-api`.

### 6.3 Web `apps/omnigroup-web/.env.production` (ključne stavke)

```dotenv
NODE_ENV=production
NEXT_PUBLIC_SITE_URL=https://omnigrouptech.com
NEXT_PUBLIC_ATINA_API_BASE=https://api.omnigrouptech.com
ATINA_API_BASE=http://atina-api:3000
BFF_FORWARD_CLIENT_IP=true
SESSION_SECRET=<≥32 znaka>
COOKIE_SECURE=true
REGISTRATION_ENABLED=true
NEXT_PUBLIC_REGISTRATION_ENABLED=true
NEXT_PUBLIC_FACTORY_PHASE=M6
NEXT_PUBLIC_COMPANY_LEGAL_NAME=<isto kao COMPANY_LEGAL_NAME>
NEXT_PUBLIC_COMPANY_TAX_ID=<isto kao COMPANY_TAX_ID>
NEXT_PUBLIC_COMPANY_ADDRESS=<isto kao COMPANY_ADDRESS>
NEXT_PUBLIC_COMPANY_REGISTRATION_NUMBER=<MB, isto kao COMPANY_REGISTRATION_NUMBER>
NEXT_PUBLIC_COMPANY_REPRESENTATIVE=<ime i prezime direktora>
NEXT_PUBLIC_HOSTING_PROVIDER=<naziv i adresa hosting provajdera, za Datenschutz>
NEXT_PUBLIC_DE_MARKET_ENABLED=false
NEXT_PUBLIC_SUPPORT_EMAIL=<support adresa>
RESEND_API_KEY=<ključ>
CONTACT_EMAIL_FROM=<noreply@verifikovan-domen>
CONTACT_EMAIL_TO=<tvoj inbox>
TELEGRAM_BOT_TOKEN=<token>
TELEGRAM_CHAT_ID=<chat id>
```

`NEXT_PUBLIC_*` vrednosti se „peku“ u web image pri build-u — posle izmene uradi rebuild weba (§8).
`ALLOW_DEMO_AUTH` mora ostati prazno.

### 6.4 PayPal Business (opciono)

PayPal je drugi način plaćanja pored IBAN-a: paketi (uključujući bundle, custom kombinaciju i SEO audit) i SaaS
planovi. Cena, OMNI- referenca, B2B podaci kupca (firma, država, PIB/VAT, verzija uslova, sankcije), predračun,
ugovor, faktura i QA gate su isti kao za IBAN; faktura dodatno prikazuje „Način plaćanja: PayPal“, datum plaćanja i
PayPal capture ID. Kupci iz Srbije ne vide PayPal (devizni propisi NBS) i plaćaju preko IBAN-a.

1. **Nalog:** PayPal **Business** nalog na firmu (DOO), verifikovan, sa povezanim bankovnim računom za povlačenje.
2. **Aplikacija:** [developer.paypal.com](https://developer.paypal.com) → Apps & Credentials → **Live** → Create App
   (tip „Merchant“). Client ID → `PAYPAL_CLIENT_ID`, Secret → `PAYPAL_CLIENT_SECRET`.
3. **Webhook** u istoj aplikaciji (Live → Webhooks → Add Webhook):
   - URL: `https://api.omnigrouptech.com/api/v1/payments/paypal/webhook`
   - Događaji (svih 15; prvih 7 su jednokratne porudžbine, ostalih 8 automatska naplata iz §6.6):
     `CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.PENDING`,
     `PAYMENT.CAPTURE.DENIED`, `PAYMENT.CAPTURE.DECLINED`, `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED`,
     `BILLING.SUBSCRIPTION.ACTIVATED`, `BILLING.SUBSCRIPTION.CANCELLED`, `BILLING.SUBSCRIPTION.SUSPENDED`,
     `BILLING.SUBSCRIPTION.EXPIRED`, `BILLING.SUBSCRIPTION.PAYMENT.FAILED`, `PAYMENT.SALE.COMPLETED`,
     `PAYMENT.SALE.REFUNDED`, `PAYMENT.SALE.REVERSED`
   - Webhook ID → `PAYPAL_WEBHOOK_ID`. PayPal se nudi tek kad su postavljena **sva tri** (`PAYPAL_CLIENT_ID`,
     `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`): webhook potvrđuje uplatu i kad kupac zatvori tab posle plaćanja.
4. `PAYPAL_MODE=live`. Za probu prvo isto u **Sandbox** sekciji (sandbox ključevi, `PAYPAL_MODE=sandbox`, sandbox
   webhook) — na sajtu tada piše „PayPal SANDBOX — test accounts only“.
5. Restartuj `atina-api` (§12) i proveri `curl -fsS https://api.omnigrouptech.com/api/v1/payments/methods` —
   `paypal` mora imati `"available": true` i `"mode": "live"`.

Direktni `PAYPAL_*` ključevi imaju prednost nad FINANCE agregatorom. Valuta: EUR za pakete i EUR planove, USD samo za
planove u USD. Founding promo kupon važi samo za Stripe, pa PayPal naplaćuje listnu cenu plana. Povraćaj novca radiš
u PayPal-u; webhook `PAYMENT.CAPTURE.REFUNDED` označi uplatu kao vraćenu, a isporuku ostavi tebi da odlučiš.

### 6.5 Google Places API (Local Growth paketi)

`local-growth` i `local-growth-plus` svaki plaćeni mesec mere Google profil klijenta i pozicije na Google Maps
preko **Places API (New)**. Bez ključa paket se ne isporučuje: merenje je „not measured“ i QA checklist zadrži paket.

1. Google Cloud Console → APIs & Services → Library → **Places API (New)** → Enable (na projektu sa billing nalogom).
2. Credentials → Create credentials → API key. Ograniči ključ na **Places API (New)** i na javnu IP adresu servera.
3. U `atina-platform/atina/.env.docker.prod`: `GOOGLE_PLACES_API_KEY=<ključ>`, pa restartuj `atina-api` (§12).

Trošak po isporučenom mesecu (Text Search Enterprise + jedan Place Details Enterprise + Atmosphere, cenovnik
2026-12): Local Growth ~4 + 1 poziv ≈ 0,17 USD, Local Growth Plus ~6 + 1 ≈ 0,24 USD. Google daje mesečni besplatni
limit po SKU, pa su prvi stotine paketa praktično besplatni. Rezultat se kešira po uplati: ponovni pokušaj isporuke
ne troši nove pozive.

### 6.6 Automatska mesečna naplata (PayPal Subscriptions)

Care plan (Care Basic / Plus / Pro), SaaS planovi (Launch / Growth / Scale, mesečno ili godišnje, EUR ili USD) i
mesečni paketi Monthly content pack, Website subscription, Local Growth i Local Growth Plus mogu da se obnavljaju
automatski: kupac jednom odobri pretplatu u PayPal-u, a PayPal naplaćuje svaki period dok kupac ne otkaže u portalu
(Billing → „Automatic renewals“) ili ti u `/admin` („PayPal subscriptions“). Svaka naplata je obična uplata: faktura
sa „Način plaćanja: PayPal“, email, raspodela prihoda i isporuka tog perioda, isto kao jednokratna PayPal porudžbina
ili IBAN. Jednokratna PayPal porudžbina po periodu i IBAN ostaju kao rezervni način. Posebno:

- **Website subscription:** sajt se pravi samo uz prvi plaćeni mesec; sledeći meseci se samo fakturišu i drže sajt
  online. Lapse (vidi 4.) gasi sajt i domen klijenta, nova uplata ih vraća bez ponovne izrade.
- **Local Growth / Plus:** naziv firme, grad, sajt i fraze se unose jednom pri pretplati (ili se preuzimaju iz
  prethodne Local Growth porudžbine) i svaki plaćeni mesec meri isti profil.
- **Care uz jednokratni paket:** Care nivo izabran uz paket se ne naplaćuje uz porudžbinu. Posle plaćanja klijent
  dobija obaveštenje, a u Billing-u dugme „Start monthly payment with PayPal“ za taj paket (jedna pretplata po
  porudžbini); svaki plaćeni mesec pokreće Care isporuku. Ako je paket plaćen Stripe-om, Stripe već naplaćuje Care.
- **Care isporuka po nivou:** Care isporuka (i ponovno pokretanje iz `/admin`) čita plaćeni nivo iz uplate — Basic,
  Plus ili Pro određuje vreme odgovora support reda, SLA paket i opseg u QA proveri; uplata bez nivoa dobija Plus.
- SaaS obnova produžava isti red u `subscriptions` i ne ponavlja jednokratni setup paket plana.

1. **Isti nalog, aplikacija i webhook** kao §6.4 — samo dodaj 8 događaja iz liste iznad (postojeći webhook,
   „Edit“). Novi ključevi ne trebaju.
2. **PayPal nalog:** Business, verifikovan. U *Account Settings → Payments → Payment preferences* (ili „Block
   payments“) dozvoli prijem uplata u **EUR i USD** bez ručnog prihvatanja — inače PayPal svaku obnovu u drugoj
   valuti drži kao „pending“ i pretplata ne prelazi u aktivno stanje. U aplikaciji (developer.paypal.com → app →
   Features) mora biti uključeno **Subscriptions** (podrazumevano jeste za Live aplikacije; ako nije, uključi ga).
3. **Proizvodi i planovi u PayPal-u** se prave sami pri prvoj kupovini (po jedan PayPal plan za svaku cenu).
   Pre lansiranja ih možeš napraviti odjednom: `/admin` → „PayPal subscriptions“ → **Sync PayPal plans**. Cene se
   čitaju iz kataloga (`CARE_PLAN_TIERS`, `SAAS_PRICE_BOOK`); kad se cena promeni, nova cena dobija novi PayPal plan
   za nove kupce, postojeći pretplatnici ostaju na staroj dok ne otkažu i ponovo se ne pretplate.
4. **Neuspela naplata:** PayPal sam pokušava ponovo; posle 3 neuspeha suspenduje pretplatu. Klijent dobija obaveštenje
   u portalu, ti Telegram („PayPal pretplata“). Kad prođe plaćeni period + `PAYPAL_SUBSCRIPTION_GRACE_DAYS` (7) za
   otkazanu ili suspendovanu pretplatu, Atina jednom pokrene „lapse“ za taj proizvod (SaaS plan prelazi u `canceled`;
   proizvodi kao Website subscription tu gase sajt). Plaćanje posle toga ga vraća („reactivated“).
5. Isključivanje bez deploy-a koda: `PAYPAL_SUBSCRIPTIONS_ENABLED=false` + restart `atina-api` — dugmad za
   automatsku obnovu nestaju, postojeće pretplate se i dalje naplaćuju i obrađuju (webhook radi), a otkazivanje radi.
6. Provera: `curl -fsS https://api.omnigrouptech.com/api/v1/payments/methods` — `paypal` ima `"subscriptions": true`
   i listu `recurringPlans` (`care-plan`, `saas-plan`, `content-pack`, `website-subscription`, `local-growth`,
   `local-growth-plus`).

Ako se jednom uključi Stripe: Stripe kartica pravi Stripe pretplatu za mesečne pakete, a njene obnove se beleže kao
SaaS uplate bez nove isporuke. To nije ovaj mehanizam i Stripe je na lansiranju isključen; pre uključivanja Stripe-a
to mora da se reši.

---

## 7. DNS (Spaceship)

| Tip | Host | Vrednost | TTL |
| --- | --- | --- | --- |
| A | `@` | NOVI_IP | 300 |
| A | `www` | NOVI_IP | 300 |
| A | `api` | NOVI_IP | 300 |

> **Obriši sve stare AAAA zapise** (`@`, `www`, `api`). Stari setup je imao AAAA za apex koji je pokazivao na
> mrtvu IPv6 adresu: Let's Encrypt tada pokušava IPv6, ne uspe i Caddy ne dobije sertifikat, a posetioci sa IPv6
> dobijaju „cold start“/timeout (to je bio uzrok iz komentara u `docker-compose.prod.yml`). AAAA dodaj samo ako
> server ima IPv6 i Caddy na njemu stvarno odgovara.

Ne diraj MX, SPF/DKIM (`send.`, Resend) i `_dmarc` zapise — oni služe za email.

Provera (sa svog računara ili sa servera), pre §8:

```bash
for h in omnigrouptech.com www.omnigrouptech.com api.omnigrouptech.com; do
  echo "== $h"; dig +short A $h @1.1.1.1; dig +short AAAA $h @1.1.1.1
done
# Očekivano: A = NOVI_IP za sva tri, AAAA prazno
```

### 7.1 Klijentski domeni (paket Website subscription)

Za domene klijenata **ne menjaš ništa u svom DNS-u**. Klijent u portalu (Deliveries → Your live sites) upiše domen i
kod svog registrara doda `A @ → NOVI_IP` i `CNAME www → omnigrouptech.com`; dugme „Check DNS“ proverava zapise i tek
tada domen postaje aktivan. Caddy (`on_demand_tls` u `infra/caddy/Caddyfile`) izdaje Let's Encrypt sertifikat pri prvoj
poseti, i to samo za domene koje API potvrdi (`/api/v1/public-site/custom-domains/allowed`). Portovi 80 i 443 moraju
biti otvoreni (već jesu, §3).

- **Promena IP adrese servera** znači da svaki klijent mora da promeni svoj A zapis — pre selidbe ih obavesti.
- **Registracija domena „na zahtev“** (klijent nema domen): registruješ ga ručno kod svog registrara (npr. Spaceship) na
  ime klijentove firme, ~€10–20 godišnje po domenu (.com/.net/.eu/nacionalni); trošak je uračunat u mesečnu cenu dok
  plan traje. Premium imena nisu uključena.
- **Mesečne izmene** (do 1 h): radiš ih preko admin API-ja, jedna strana po pozivu:
  `curl -X PATCH https://api.omnigrouptech.com/api/v1/public-site/admin/client-sites/<slug>/pages/<page-slug> -H "Authorization: Bearer <admin token>" -H "Content-Type: application/json" -d '{"body":"..."}'`
- **Plan istekao / otkazan**: sajt skini sa mreže (i domen prestaje da radi):
  `PATCH /api/v1/public-site/admin/client-sites/<slug>/publish` sa `{"publish":false}`. Naplata je i dalje jedna
  porudžbina po periodu (kartica = Stripe pretplata; PayPal/IBAN = nova uplata svakog meseca, bez automatskog podsetnika).
- **Sledeći meseci**: nova mesečna uplata istog kupca produžava **postojeći** sajt (isti slug, domen i strane; skinut
  sajt se vraća na mrežu). Plaćeni period i 1 h izmena se upisuju u `product_factory_projects.metadata.subscription`,
  klijent dobija tiket „Monthly edits — month N“ i PDF sa periodom. Novi sajt se pravi samo ako kupac još nema sajt
  na ovom planu.

---

## 8. Build i pokretanje

```bash
cd /opt/omni-group
C="docker compose -f docker-compose.prod.yml --env-file .env.docker.prod"

$C config --quiet && echo "compose OK"
$C build atina-api web
$C up -d postgres redis
$C run --rm --user root --no-deps atina-api sh -c "mkdir -p /var/omni/forge && chown -R atina:atina /var/omni/forge"
```

Zatim §9 (migracije + seed), pa:

```bash
$C --profile tls up -d
$C ps
$C logs --tail=50 caddy      # traži "certificate obtained successfully" za sva 3 hosta
$C logs atina-api | grep "trust proxy"
```

`--profile tls` je obavezan: bez njega Caddy (jedini HTTPS ulaz) ne startuje.

---

## 9. Migracije (kroz `064`) i admin nalog

`migrate` pušta sve `atina-platform/atina/src/database/migrations/*.sql` po redu i preskače već primenjene
(tabela `schema_migrations`). Na novoj bazi to je `001` … **`064_ecosystem_estimated_revenue`**, ukupno 66 fajlova
(neki brojevi imaju po dve migracije). Poslednje:

- `059_order_documents`: proforme i ugovori uz porudžbine (order form, ugovor o uslugama, partnerski ugovor) i
  njihov dnevnik prihvatanja / e-potpisa (vreme, IP, user agent, verzija šablona, SHA-256 PDF-a);
- `060_paypal_webhook_events`: dnevnik primljenih PayPal webhook-ova (svaki događaj se obradi tačno jednom);
- `061_saas_launch_growth_reprice`: nove cene planova Launch (€39 / $45 mesečno) i Growth (€149 / $169) u `plan_prices`;
- `062_client_site_custom_domains`: `client_public_sites.custom_domain_verified_at` i jedinstven indeks na domen
  (klijentski domeni za paket Website subscription, §7.1);
- `063_paypal_subscriptions`: PayPal planovi po ceni (`paypal_billing_plans`) i pretplate sa automatskom naplatom
  (`recurring_subscriptions`: stanje, plaćeno do, broj plaćenih perioda, neuspele naplate, otkaz, lapse);
- `064_ecosystem_estimated_revenue`: `ecosystem_systems.estimated_revenue` — procene modula više ne idu u
  `revenue_generated` (prava naplata ostaje u uplatama / fakturama).

```bash
$C --profile setup run --rm migrate
$C exec postgres psql -U atina_user -d atina_saas_db -c "select max(version), count(*) from schema_migrations;"
# Očekivano: max = 064_ecosystem_estimated_revenue, count = 66
# Broj uvek = broj .sql fajlova: ls atina-platform/atina/src/database/migrations/*.sql | wc -l

$C --profile setup run --rm seed
```

`seed` upisuje planove, module i **admin nalog** iz `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Pokreni ga **samo prvi put**:
ponovni seed vraća admin lozinku na vrednost iz env-a. Sa podrazumevanom `ADMIN_PASSWORD` seed (kao i API) odbija da
se pokrene — vidi §6.2.1.

**Admin email mora biti validan** (npr. `admin@atina.io`) — `admin@localhost` pada na API validaciji. U produkciji admin
mora da prođe **2FA enrollment** (`/two-factor-setup`) pre punog pristupa.

**Jezici weba (lansiranje):** podrazumevani marketing jezik je **engleski** (`html lang="en"`, rute bez prefiksa).
**Srpski** nije posebna `/sr` ruta — koristi se u kopiju portalu i formatima (npr. `sr-RS` datumi). **Nemački** DE
market je ispod `/de/*` samo kad je `NEXT_PUBLIC_DE_MARKET_ENABLED=true` (inače `/de` vraća 404).

---

## 10. Verifikacija (checklist)

Zapiši rezultat u `docs/evidence/` (to zatvara OMNI-FACTORY F-03/F-04).

```bash
curl -fsS https://api.omnigrouptech.com/health
curl -fsS https://omnigrouptech.com/health
curl -fsS https://omnigrouptech.com/api/health
curl -sSI https://www.omnigrouptech.com | head -3          # 301 → https://omnigrouptech.com
curl -fsS https://api.omnigrouptech.com/api/v1/payments/methods   # "manual" mora biti dostupan
curl -sSI http://NOVI_IP:3000/health --max-time 5           # mora PASTI (port nije javan)
```

- [ ] `/health` 200 na API-ju i na sajtu; `/api/health` 200 (web).
- [ ] HTTPS bez upozorenja na `omnigrouptech.com`, `www.omnigrouptech.com` (redirect), `api.omnigrouptech.com`.
- [ ] Portovi 3000/3010 nisu dostupni spolja.
- [ ] Registracija novog klijenta radi (`/register`), login radi.
- [ ] Zaboravljena lozinka: stiže email, a HTTP odgovor **ne sadrži** token.
- [ ] Test kupovina preko IBAN-a: klijent izabere paket (npr. `setup-quick`) → predračun sa IBAN/SWIFT i firmom →
      klijent klikne da je uplatio (mark-sent) → **Telegram poruka „payment pending“** → admin u `/admin` potvrdi
      uplatu → isporuka se generiše (sa `DELIVERABLE_FULFILLMENT_REQUIRE_QA=true` čeka tvoje odobrenje) → klijent
      preuzme fajlove u portalu → stigne email isporuke.
- [ ] Cene na sajtu = iznos na predračunu (`FACTORY_PHASE=M6` na oba mesta, intro −18%).
- [ ] Faktura prikazuje podatke firme (a za stranog B2B kupca i reverse-charge napomenu).
- [ ] Ako je PayPal uključen (§6.4): probna kupovina iz stranog test naloga → „Pay with PayPal“ → plaćanje →
      povratak na `/dashboard/billing/paypal/success` („Payment received“) → faktura „Način plaćanja: PayPal“ i datum
      plaćanja; u PayPal-u (Webhooks → Event history) događaji imaju status 200. Vrati novac kroz PayPal posle probe.
- [ ] Ako je automatska naplata uključena (§6.6): Billing → „Automatic renewals“ → Care plan → „Subscribe with
      PayPal“ → odobri → `/dashboard/billing/paypal/subscription` („Automatic renewal is on“) → faktura za prvi mesec;
      u `/admin` → „PayPal subscriptions“ stanje „Active“, „Paid through“ za mesec dana; u PayPal Event history
      `BILLING.SUBSCRIPTION.ACTIVATED` i `PAYMENT.SALE.COMPLETED` sa 200. Zatim „Cancel automatic renewal“ u portalu
      (stanje „Cancelled — active until …“) i vrati novac u PayPal-u.
- [ ] Posle toga: Ultimatrix (`node scripts/test-ultimatrix.mjs`) i mystery shopper (OMNI-FACTORY F-04/F-05).

Test kupovina pravi pravi zapis u bazi — označi je u adminu kao test ili koristi sopstveni nalog.

---

## 11. Backup (svaki dan + van servera)

Skripte iz repoa prave dump Postgres-a, Forge vault-a, Redis-a, upload-a i isporuka klijentima (`deliverable_data`,
`/app/data/client-deliverables` — PDF-ovi i paketi koje je klijent platio) i ugovora (`order_documents`,
`/app/data/order-documents` — izdati, prihvaćeni i potpisani ugovori sa audit trail-om), sa sha256 i čuvanjem 14 dana.
Nedeljni restore drill proverava da se dump može vratiti.

```bash
cd /opt/omni-group
sed -i 's/\r$//' scripts/vps-atina-pg-backup.sh scripts/vps-atina-restore-drill.sh scripts/keep-warm-prod.sh
mkdir -p backups/postgres
sudo touch /var/log/omni-backup.log /var/log/omni-restore-drill.log /var/log/keep-warm-prod.log
sudo chown omni:omni /var/log/omni-*.log /var/log/keep-warm-prod.log

# Probni backup odmah
ROOT=/opt/omni-group bash scripts/vps-atina-pg-backup.sh     # mora da ispiše BACKUP_OK

( crontab -l 2>/dev/null | grep -v -E 'vps-atina-pg-backup|vps-atina-restore-drill|keep-warm-prod'
  echo '15 3 * * * ROOT=/opt/omni-group bash /opt/omni-group/scripts/vps-atina-pg-backup.sh >> /var/log/omni-backup.log 2>&1'
  echo '15 4 * * 0 ROOT=/opt/omni-group bash /opt/omni-group/scripts/vps-atina-restore-drill.sh >> /var/log/omni-restore-drill.log 2>&1'
  echo '*/5 * * * * KEEP_WARM_SITE_URL=https://omnigrouptech.com KEEP_WARM_API_URL=https://api.omnigrouptech.com bash /opt/omni-group/scripts/keep-warm-prod.sh >> /var/log/keep-warm-prod.log 2>&1'
) | crontab -
crontab -l
```

**Offsite (obavezno — backup na istom serveru ne pomaže ako server nestane).** Primer sa `rclone` na Backblaze B2
ili Contabo Object Storage (S3):

```bash
sudo apt-get install -y rclone
rclone config            # napravi remote "offsite" (B2 ili S3) — ključeve unosiš ovde, ne u git
rclone mkdir offsite:omni-backups
( crontab -l; echo '45 3 * * * rclone copy /opt/omni-group/backups/postgres offsite:omni-backups --max-age 48h >> /var/log/omni-backup.log 2>&1' ) | crontab -
```

Jednom mesečno preuzmi jedan dump na svoj računar i proveri da se otvara (`pg_restore -l fajl.dump`).

---

## 12. Kasniji deploy (ažuriranje koda)

```bash
cd /opt/omni-group
C="docker compose -f docker-compose.prod.yml --env-file .env.docker.prod"
ROOT=/opt/omni-group bash scripts/vps-atina-pg-backup.sh        # backup PRE svake promene
git rev-parse HEAD > /opt/omni-group/backups/last-good-sha       # za rollback
git fetch origin main
git checkout main && git pull --ff-only
$C build atina-api web
$C --profile setup run --rm --build migrate                      # bezbedno: preskače primenjene
$C up -d --no-deps --force-recreate atina-api web
$C ps && curl -fsS https://api.omnigrouptech.com/health
```

`--build` kod `migrate` je obavezan: `migrate` ima sopstvenu sliku (`target: builder`) koju `$C build atina-api web` ne
osvežava, pa bi bez njega stara slika preskočila nove migracije. Zapiši koje su migracije nove u ovom deploy-u
(`git diff --name-only "$(cat backups/last-good-sha)" HEAD -- atina-platform/atina/src/database/migrations/`) — to je
spisak za rollback u §13.

Ako `migrate` ili `atina-api` (ne dostiže `healthy`) ispiše „Refusing to start with NODE_ENV=production“, neka tajna
ili admin lozinka je još podrazumevana — popravi po §6.2.1 i ponovi korak koji je pao.

---

## 13. Rollback

Kod (najčešći slučaj, deploy nije doneo nove migracije):

```bash
cd /opt/omni-group
C="docker compose -f docker-compose.prod.yml --env-file .env.docker.prod"
git checkout "$(cat backups/last-good-sha)"
$C build atina-api web
$C up -d --no-deps --force-recreate atina-api web
```

### 13.1 Rollback migracija (`060` i novije)

Svaka migracija od `060` naviše ima down skriptu u `atina-platform/atina/src/database/migrations/down/`
(`<verzija>.down.sql`, opis u `MIGRATION_NOTES.md` → „Rollback“). `migrate` ih ne čita (samo fajlove direktno u
`migrations/`). Pokreće ih `scripts/vps-atina-migration-rollback.sh`, i to **dok je još checkout-ovan novi kod**
(down skripte za nove migracije postoje samo u njemu):

```bash
cd /opt/omni-group
sed -i 's/\r$//' scripts/vps-atina-migration-rollback.sh

# 1. Šta bi se vratilo (ništa ne menja). Argument = poslednja migracija koja OSTAJE (iz last-good koda).
ROOT=/opt/omni-group bash scripts/vps-atina-migration-rollback.sh plan 062_client_site_custom_domains

# 2. Vraćanje: svež backup → stop atina-api i web → down skripte od najnovije ka starijoj, svaka u svojoj transakciji
#    (pa red iz schema_migrations). Traži da otkucaš YES. Ispis: MIGRATION_ROLLBACK_OK mode=down ...
ROOT=/opt/omni-group bash scripts/vps-atina-migration-rollback.sh down 062_client_site_custom_domains

# 3. Tek sad stari kod (servisi su ostali zaustavljeni)
git checkout "$(cat backups/last-good-sha)"
$C build atina-api web
$C up -d --no-deps --force-recreate atina-api web
curl -fsS https://api.omnigrouptech.com/health
```

- Ako neka down skripta padne, njena transakcija se poništi, baza ostaje na toj verziji i skripta ispiše
  `MIGRATION_ROLLBACK_FAIL` — tada idi na 13.2.
- Down skripte brišu samo ono što je migracija dodala. Gde bi to obrisalo poslovne podatke, skripta odbija:
  `063` neće da obriše `recurring_subscriptions` dok u njoj ima pretplata (prvo ih otkaži u PayPal-u ili idi na 13.2).
  `064` vraća `estimated_revenue` u `revenue_generated` i skida kolonu. `061` vraća stare cene planova; postojeće pretplate i fakture se ne menjaju.
- Za migracije pre `060` nema down skripti (`plan`/`down` to odbijaju i upućuju na restore).
- Lokalno isto: `npm run migrate:down -- --to <verzija> [--dry-run]` u `atina-platform/atina`.

### 13.2 Restore iz backup-a

Kad down ne postoji ili ne uspe, ili su podaci pokvareni, vrati ceo backup set:

```bash
# Najnoviji atina-*.dump (ili navedi putanju do starijeg dump-a kao argument)
ROOT=/opt/omni-group bash scripts/vps-atina-migration-rollback.sh restore
ROOT=/opt/omni-group bash scripts/vps-atina-migration-rollback.sh restore backups/postgres/atina-atina_saas_db-20270205-031500.dump
```

Skripta: proveri sha256 dump-a → svež backup trenutnog stanja → stop atina-api i web → vrati dump u novu bazu
`atina_saas_db_restore_<vreme>` (ako restore padne, produkciona baza je netaknuta) → proveri `schema_migrations` →
preimenuje trenutnu bazu u `atina_saas_db_pre_restore_<vreme>` i vraćenu u `atina_saas_db` → iz istog seta (isti `TS`
u imenu) vrati isporuke klijentima, ugovore (`order_documents`) i Forge vault (`SKIP_FILES=1` = samo baza). Ispis:
`MIGRATION_ROLLBACK_OK mode=restore ... previous_db=...`. Zatim checkout koda koji odgovara dump-u (obično
`last-good-sha`), build i `up` kao u koraku 3 iznad.

Sve uplate, porudžbine i fakture posle tog dump-a nisu u vraćenoj bazi — zato backup pre svakog deploy-a (§12). Stara
baza `atina_saas_db_pre_restore_<vreme>` ostaje radi provere: odatle prepiši uplate/fakture nastale posle dump-a, pa je
obriši kad sve proveriš (`$C exec postgres psql -U atina_user -d postgres -c 'DROP DATABASE "<ime>"'`).

Skripte su probane na kopiji baze: `migration-rollback.integration.test.ts` primeni sve migracije, vrati ih na `059`
i proveri da je šema ista kao pre `060`; restore je proban protiv probne baze. Pre lansiranja probaj `plan` na serveru.

---

## 14. Šta NE uključivati na lansiranju

| Promenljiva / funkcija | Vrednost | Zašto |
| --- | --- | --- |
| `OUTREACH_SEND_ENABLED` | `false` | cold email: nema unsubscribe/suppression liste; za DE važi UWG §7 (i B2B) — prvo pravnik |
| `LEAD_LIVE_HARVEST_ON_KICKOFF`, `LEAD_DATABASE_ENABLED` | `false` | harvester ne vadi prave firme (beleži job board); košta po upitu |
| `AUTONOMY_ENABLED`, `AUTONOMY_AUTO_START_SCHEDULER` | `false` | najveći potrošač RAM-a; nije deo lansiranja |
| `MARKETING_ADS_LIVE_SYNC`, ads ključevi | prazno | nema budžeta za oglase pre prve uplate |
| Stripe ključevi, `STRIPE_ENABLED` | prazno, `false` | Stripe ne onboarduje RS firme |
| `WISE_ENABLED`, `KRIPTOMAN_ENABLED` | `false` | na lansiranju samo PayPal i IBAN |
| `RATE_LIMIT_DISABLED`, `AUTH_EXPOSE_RESET_TOKEN*`, `ALLOW_DEMO_AUTH` | **neprazno = greška** | samo za lokalni razvoj/E2E |
| `TRUST_PROXY=true` | ne | dozvoljava lažni IP; podrazumevana vrednost je ispravna |
| `NEXT_PUBLIC_DE_MARKET_ENABLED` | `false` dok pravnik ne potvrdi Impressum/Datenschutz | nemačke stranice |

**Načini plaćanja na lansiranju: samo PayPal i IBAN.** Stripe, Wise i Kriptoman se uključuju isključivo zastavicom
(`STRIPE_ENABLED`, `WISE_ENABLED`, `KRIPTOMAN_ENABLED` = `true`), a ne samim ključem — `FINANCE_KEY` je ujedno i Stripe
secret, a podešen `FINANCE_URL`/`FINANCE_KEY` je ranije sam uključivao Wise. Dok je zastavica `false`, provajder nije u
`GET /api/v1/payments/methods` (portal ne prikazuje dugme) i sve njegove rute (`/payments/stripe/*`, `/payments/wise/*`,
`/payments/kriptoman/*`, uključujući webhook-ove) vraćaju 404. Provera posle deploy-a:

```bash
curl -fsS https://api.omnigrouptech.com/api/v1/payments/methods | grep -o '"id":"[a-z]*"'   # samo paypal i manual
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://api.omnigrouptech.com/api/v1/payments/stripe/webhook   # 404
```

### 14.1 GDPR zahtevi

Kako odgovoriti na zahtev za pristup, izvoz, ispravku ili brisanje podataka (rokovi, koji endpoint, šta se čuva zbog
faktura): `docs/GDPR-DSR-RUNBOOK.md`.

---

## 15. Postojeće PowerShell skripte

- `scripts/deploy-to-vps.ps1` nema zakucanu IP adresu (`5.189.184.103` je samo u primeru) — radi sa
  `-VpsHost NOVI_IP -SiteDomain omnigrouptech.com`. Ali: pokreće se sa **Windows** računara, šalje **lokalnu radnu
  kopiju** (tar), očekuje pripremljene `.env.vps.prod` fajlove iz `scripts/prepare-vps-prod.ps1` +
  `deploy-secrets.local/deploy.config.json`, a podrazumevani `-FactoryPhase` je `M0`. Za prvi deploy koristi bash
  korake iz ovog dokumenta (§5–§11); oni rade isto što i skripta (build → forge chown → migrate → seed → up → caddy →
  cron), samo direktno iz git-a na serveru.
- Ako ipak koristiš skriptu: u `deploy.config.json` postavi `vpsHost` na novi IP i `factoryPhase` na `M6`, pa
  `.\scripts\deploy-to-vps.ps1 -SafeDeploy` za kasnije deploy-e.
- `scripts/deploy-soft.ps1` je za stari deljeni server (host nginx, `-SkipTls`, portovi 8080/3000 javni) — **ne
  koristi** ga za novi server.
- `scripts/vps-bootstrap.sh` je kraća verzija §2–§4 (Docker + ufw), bez SSH hardening-a.
