# Vědci zjistili

Z plného textu vědecké práce vznikne jedno klikací HTML. Na stránce je české shrnutí, metodika, doklady ke zjištěním a limity. Když jsou ve zdroji srovnatelná data, přibudou grafy s hodnotami a citacemi. Hotový soubor otevřeš v prohlížeči i bez internetu.

## První spuštění

Potřebuješ Node.js 22 nebo novější a klíč k OpenAI API. Pro PDF používá nástroj příkaz `pdftotext` z Poppleru. Stránky vydavatelů čte přes Python 3. Na počítači s Homebrew případně doplníš chybějící příkaz pomocí `brew install poppler` nebo `brew install python`.

V terminálu otevři složku nástroje, zkopíruj vzor nastavení a otevři kopii v TextEditu.

```sh
cd ~/ai/gender-workshop/paper-to-html
cp .env.example .env
open -e .env
```

Za `OPENAI_API_KEY=` vlož svůj klíč a soubor ulož. Klíč se načte při spuštění a je vynechán z Gitu. [Klíče k OpenAI API](https://platform.openai.com/api-keys)

## Zpracování studie

```sh
node sumarizuj.mjs "/cesta/ke/studii.pdf"
```

Místo PDF můžeš zadat soubor s plným textem (`.txt`, `.md`), DOI nebo adresu veřejné stránky či PDF. Cestu k PDF vložíš do terminálu i přetažením souboru z Finderu. Na konci se vypíše cesta k hotovému HTML ve složce `vystupy`.

Přepínač `--doi` umožňuje doplnit DOI, pokud ho nástroj ze souboru nenašel. Přepínač `--vystup` určuje cestu k výstupnímu souboru. Přehled voleb ukáže `node sumarizuj.mjs --help`.

## Co se při zpracování děje

- Nástroj načte text a dostupné tabulky v něm. Při paywallu nebo samotném abstraktu si vyžádá plný text. U naskenovaného PDF je potřeba nejprve doplnit textovou vrstvu pomocí OCR. Výsledky, které jsou jen uvnitř obrázků, potřebují textový přepis.
- Pokud má práce DOI, nástroj hledá publikační záznam v Crossrefu a podle dostupnosti v DataCite. U evidovaného stažení se zastaví. Na evidovanou opravu odkáže. Pokud najde pro preprint vydanou verzi, zkusí použít její plný text. Výsledek kontroly registru je uvedený v HTML.
- OpenAI API dostane text studie a kopii metodiky paper-to-html z AI-knihovny. Vrátí strukturovaná data. Program dohledá doslovné citace v textu a zkontroluje výskyt čísel v příslušných citacích. Položky bez dokladu vynechá. Pokud chybí doklad u úvodu, metody nebo všech hlavních zjištění, HTML nevznikne.
- Automatická kontrola ověřuje výskyt citací a hodnot. Význam tvrzení, překlady a interpretaci tabulek je před zveřejněním potřeba posoudit redakčně proti originálu.

## Model a cena

Výchozí `gpt-6.1-terra` zvládá dlouhý text a strukturovaný výstup. Používá se jedno volání API na studii. Při sazbě 1 USD za milion vstupních a 5 USD za milion výstupních tokenů stojí příklad s 20 000 vstupními a 8 000 výstupními tokeny asi **0,06 USD**. Terminál po doběhnutí ukáže tokeny a odhad pro výchozí model. [Model GPT‑6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra)

U složité statistiky lze zkusit `--model gpt-6.2-sol`. Pro trvalou změnu stačí nastavit `PAPER_MODEL` v `.env`.

Testy běží pomocí `node --test`. Používají simulovanou odpověď API a nepotřebují klíč ani kredit.
