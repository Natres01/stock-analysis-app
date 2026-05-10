# Investiční analyzátor

Online webová aplikace pro rychlou hlubší analýzu akcie podle tickeru nebo názvu společnosti.

## Funkce

- vyhledani akcie podle nazvu nebo tickeru,
- graf historické ceny od uvedení akcie na trh do aktuálních dnů,
- krátké představení společnosti,
- hlavní finanční ukazatele v dostupné reportovací měně,
- orientační vnitřní hodnota a bezpečnostní marže,
- technická analýza trendu, supportu, ATH a objemového POC,
- hodnotový screening podle pravidel PE, PB, ziskovost, CR, D/E a dividenda,
- dividendová historie a orientační vyhodnocení růstu dividend,
- SWOT analýza generovaná z finančních metrik.

## Spuštění

```bash
npm start
```

Aplikace poběží na:

```text
http://localhost:4173
```

## Nasazení online

Aplikace je připravena pro hosting, který umí spustit Node.js server, např. Render, Railway, Fly.io nebo VPS. Start command:

```bash
npm start
```

Build command neni potreba.

## Poznamka k datum

Data se načítají z online finančního zdroje při každém vyhledání. Výstup je analytická pomůcka, ne investiční doporučení.
