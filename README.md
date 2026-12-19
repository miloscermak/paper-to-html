# Vědci zjistili · paper-to-html

Z vědecké studie vznikne české klikací HTML. Shrnutí obsahuje posouzení, jak moc výsledkům věřit, metodiku, zjištění s doslovnými citacemi, limity a grafy tam, kde má studie srovnatelná data. Výsledný soubor funguje i bez internetu.

Aplikace běží na [paper-to-html.inspiruj.se](https://paper-to-html.inspiruj.se/), ukázka hotové stránky na [userpersonas-inspiruj.netlify.app](https://userpersonas-inspiruj.netlify.app/). Ukázka je ve složce `ukazka` a má na Netlify vlastní web, `npm run build` ji nenasazuje.

## Web na Netlify

V Netlify zvol **Add new project → Import a Git repository** a vyber [miloscermak/paper-to-html](https://github.com/miloscermak/paper-to-html). Konfigurace z `netlify.toml` spustí `npm run build` a nasadí složku `_site`. Web nepotřebuje backend ani proměnné prostředí s klíči.

Uživatel vloží PDF, soubor TXT nebo Markdown, plný text či veřejný odkaz. Pak zadá vlastní [klíč k OpenRouteru](https://openrouter.ai/keys). Web ho drží v otevřené stránce a používá jen jako autorizaci přímého požadavku na OpenRouter. Neukládá ho do souborů, cookies ani úložiště prohlížeče. Prohlížeč posílá OpenRouteru původní PDF a očíslovaný text pro dohledání citací. OpenRouter čerpá kredit zadaného klíče.

Výchozí model je [Gemini 4 Neon](https://openrouter.ai/google/gemini-4-neon). V nabídce **DOI a model** je také [GPT‑6.2 Sol](https://openrouter.ai/openai/gpt-6.2-sol). Oba dostávají stejné zadání i nastavení. Zpracování může trvat několik minut a jde zrušit, odeslaný požadavek ale může OpenRouter naúčtovat. Po zpracování se zobrazí použitý model a cena, pokud ji OpenRouter vrátí.

Odkazy a DOI z arXivu web načte sám jako PDF, volně dostupné biomedicínské práce z archivu Europe PMC. Většina vydavatelů ale čtení z cizí stránky nepovoluje. Pak stáhni PDF a vlož ho jako soubor. Text může mít až 1,2 milionu znaků. Nad 350 000 znaků se web před odesláním zeptá, protože zpracování může stát i několik dolarů. Skeny potřebují předem doplnit textovou vrstvu. Grafy a tabulky uložené výhradně jako obrázky potřebují textový přepis, pokud z nich má nástroj ověřovat citace a čísla.

## Místní náhled

S Node.js 22.13 nebo novějším spusť:

```sh
npm ci
npm run build
python3 -m http.server 8888 --bind 127.0.0.1 --directory _site
```

Web pak otevři na [localhostu](http://127.0.0.1:8888). Místní HTTP server slouží jen k podání sestavených souborů.

## Terminál

Pro příkazovou řádku potřebuješ u PDF navíc `pdftotext` z Poppleru a pro HTML veřejných stránek Python 3. Na macOS lze Poppler doinstalovat pomocí `brew install poppler`.

Zkopíruj `.env.example` do `.env` a doplň `OPENROUTER_API_KEY`. Potom spusť:

```sh
node sumarizuj.mjs "/cesta/ke/studii.pdf"
```

Přepínač `--doi` doplní DOI a `--model` změní model. Výstup je ve složce `vystupy`. Přehled voleb ukáže `node sumarizuj.mjs --help`.

## Jak se ověřují zdroje

Pokud má práce DOI, nástroj hledá publikační záznam v Crossrefu nebo DataCite. U evidovaného stažení se zastaví. Na evidovanou opravu odkáže. Když registr propojí preprint s vydanou verzí, zkusí zpracovat její plný text. Když se nepodaří načíst, zpracuje preprint a na vydanou verzi odkáže.

Část „Jak moc tomu věřit“ má dva zdroje. Údaje o časopisu, citovanosti a financování pocházejí z Crossrefu a OpenAlexu. Typ studie, vzorek, zkreslení, předregistraci, data a střet zájmů posuzuje model a každý soud musí doložit citací ze studie. Souhrnné skóre nástroj záměrně nedává.

Těmto službám a Europe PMC nástroj posílá jen DOI nebo číslo článku, plný text dostane pouze OpenRouter.

Zadání pro model je v souboru [zadani.mjs](zadani.mjs). Vychází z [metodiky paper-to-html](metodika.md), která sama se už modelu neposílá. Citace vyhledává v textu a kontroluje v nich výskyt čísel spojených s tvrzením. Když některá hlavní část nemá ověřitelný doklad, HTML označí shrnutí jako částečné. Ke zpracování je potřeba plný text a alespoň jeden zdrojově doložený hlavní blok. Význam tvrzení, překlady a interpretaci tabulek je před zveřejněním potřeba posoudit přímo proti studii.

`npm test` sestaví web a spustí testy se simulovaným OpenRouterem bez klíče a kreditu.
