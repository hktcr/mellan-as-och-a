# Grov historisk förekomstvy – separat, ej aktiv R3-kandidat
Utgång: R2 med GPS-textfix. UI har ett uttryckligt vänteläge i historical-aggregates.json. Ingen automatisk import, schemaläggning eller publicering. Den äldre 243-listan är separat, med overifierad geografi, och används inte som källa till tids-/områdesstöd.

## Faktiskt tillgängliga underlag och risk
Den tidigare granskade historik-DB:n har endast stabilt käll-ID, taxon, namn, svensk observationsdag och grovt spår (as, a inklusive mellanzon, both, uncertain). Ingen råkoordinat eller rapportör lagras. Det är positivt för en grov säsongsvy; däremot kan en art eller ett litet delområde vara känsligt även om råpunkt inte visas. DB:n saknar ett verifierat aktuellt taxonfält för känslighetsbedömning; därför granskas de arter som får visas. Detta är en försiktighetsgrind för ny offentlig produkt, inte ett påhittat licenskrav eller tredje-parts-godkännande. Det påverkar inte den privata planeringen eller verifieringen av årets personliga artlista.

Regeln är unika artdagar, aggregerade över alla hela täckta kalenderår, inte års- eller individdetaljer. Månadsvis endast om minst 10 distinkta artdagar i minst fem olika år. Visar intervallen 10–24, 25–49, 50–99 och 100+, aldrig exakt cellantal; inga år eller datum per art. Ingen cell under gränsen och inget nollvärde. Område: endast egna exklusiva artdagar (inte blandad dag, both/uncertain). Båda breda spåren måste vardera uppfylla tröskeln för båda; ett enda spår kräver tröskel och minst 70 % av exklusivt stöd, undertrycks om minst hälften av totaldagarna är ambigua. Båda innebär alltså stöd i vardera det breda området, inte ett fynd i överlappet. Inte inventering eller prediktion. Inga geografiunderlag mer detaljerade än Söderåsen respektive Rönneådalen inkl. mellanzon.

## Lokal körväg efter verklig artgranskning
Använd den redan granskade privata historik-DB-snapshoten och befintlig Python/SQLite; inget GDAL behövs för denna exporter, eftersom den inte gör nya geoberäkningar eller WFS-frågor. Placera DB, källbedömning, artgranskning och separat utfil i en kontrollerad privat katalog **utanför alla Git-repon, worktrees och docs**, inklusive föräldrar, inga symlänkar. Ingen bypass av private_path. Befintliga skyddsmarkörer i molnkörningen gör att den inte har en verifierat tillåten skrivplats; actual DB har inte materialiserats eller öppnats i detta uppdrag.

För tidigare R3/V3 DB är den dokumenterade, granskade SHA256 379bf92e91cbd1907fc1d05fcba6bc13bdd5b02951622c917fc04ee23a82844f. Om snapshot ändrats, stoppa och granska ny verklig version. Exakt källbedömning gäller scope public-wfs-derived-historical-aggregates; det tidigare scores-underlaget ensam är inte ett godkännande av ny artefakt. Den separata källrapporten visar normal publicerad användning. Ingen ny avtalsacceptans.

Privat taxa-review schema (mall; inga faktiska godkännanden påhittade):
    {"schemaVersion":1,"boundaryVersion":"MASA-2027-FYRA-V1.0","databaseSHA256":"<EXAKT DB SHA256>","reviewedAt":"<ISO med zon, verklig kontrolltid>","eligible":[{"taxonId":"<Dyntaxa-ID>","name":"<exakt verifierat svenskt namn i DB>","evidence":"<faktiskt belägg för säker grov visning>"}]}

Kontrollera det öppna Artportalen-datasetets aktuella skyddsinformation och om arten kan ge ökad risk även i aggregeringen. Uteslut osäkra/ej granskade arter. Inga privata checklistor eller fältobservationer används. Export kräver aktuell källbedömning och artgranskning knuten till exakt DB-hash. Kör efter kontroll:

    python3 -B tools/faltkarta/history_aggregate.py --db /privat/masa-history-v3-review.sqlite --expected-db-sha256 <EXAKT_SHA> --source-review /privat/history-aggregate-source-review.json --taxa-review /privat/history-aggregate-taxa-review.json --output /privat/aggregate-review-UNIK.json

Utfilen är en ny **privat** 0600-artifakt, aldrig docs. Integritetskontroll, FK, exakt källa/filter/geometri, batchkvitton och helårskontroll krävs. DB öppnas read-only immutable, ingen migration. Inga per-rad ID eller datum lämnar SQL-grupperingen. Granska JSON och visningsrisk; överför först efter separat uttryckligt publiceringsbeslut. UI väntar annars utan verkliga historiska tids- eller områdesuppgifter. Detta påverkar aldrig prognosgrind, årskryss, observationer eller master.

## Test
    python3 -B -m unittest discover -s tools/faltkarta -p test_history_aggregate.py -v
    node --test tools/faltkarta/core.test.mjs tools/faltkarta/sw.test.mjs tools/faltkarta/store.test.mjs tools/faltkarta/aggregate-view.test.mjs

Syntetisk in-memory SQLite, ingen privat DB. Browserprovet har separat server-fixture med syntetisk art; produktions-JSON har inga test- eller realdata. Verklig Mac- och fysisk mobilgranskning återstår. Ingen installation eller credential.
