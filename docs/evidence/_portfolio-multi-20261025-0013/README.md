# Portfolio MULTI - live factory run 2026-10-25

Deploy: soft-deploy with F-14 companion + F-16 monthly pulse + ORD bind.
Flow: IBAN checkout x 69 (23 packages x 3 industries). Rate-limit hit last 3; retried after cooldown.

Fresh completed (excl. stale fails): **103 / 103**
Stale fails from earlier ORD bug (already retried OK earlier): excluded from score.

## By package
Package | OK | Total | Example industries
--------|----|-------|-------------------
ai-support-retainer | 4 | 4 | customer_service, sales, automotive
audit | 7 | 7 | professional, marketing, ecommerce, legal, finance
bundle-ops-clarity | 4 | 4 | pets, entertainment, government, agriculture
bundle-portal-presence | 4 | 4 | nonprofit, media, agriculture, fitness
bundle-sales-launch | 4 | 4 | travel, energy, home_services, beauty
custom-software | 4 | 4 | beauty, fitness, logistics
email-marketing | 5 | 5 | photography, hr_recruiting, design_creative, nonprofit, retail
integration | 4 | 4 | customer_service, sales, automotive, construction
landing | 4 | 4 | pets, entertainment, government, real-estate
lead-gen-retainer | 4 | 4 | professional, marketing, ecommerce, sales
reputation-management | 5 | 5 | technology, finance, healthcare, home_services, retail
sales-enablement | 4 | 4 | manufacturing, construction, legal, professional
seo-audit | 6 | 6 | development_it, real-estate, industrial, media, technology
setup-custom | 4 | 4 | education, hospitality, retail, technology
setup-full | 4 | 4 | manufacturing, construction, legal, finance
setup-quick | 6 | 6 | technology, finance, healthcare
support-dedicated | 4 | 4 | travel, energy, home_services, hospitality
support-priority | 4 | 4 | nonprofit, media, agriculture, retail
vertical-package | 4 | 4 | education, hospitality, retail, automotive
website-business | 5 | 5 | development_it, real-estate, industrial, education, construction
website-ecommerce | 4 | 4 | photography, hr_recruiting, design_creative, ecommerce
white-label-setup | 4 | 4 | technology, finance, healthcare, marketing
workflow-design | 5 | 5 | beauty, fitness, logistics, manufacturing, legal

## Notes
- website-business/ecommerce now ship commercial companion + kickoff (F-14)
- Rate limit on confirm/checkout: sleep ~6min between large bursts
- Evidence folders: deliverableId__industry__paymentPrefix/
