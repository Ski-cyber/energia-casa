# Energia Casa

Esplora i consumi elettrici della tua abitazione, confronta le bollette e simula il costo degli elettrodomestici. L’app gira sul tuo computer e legge i CSV del Portale Consumi italiano.

## Prova la demo

Installa [Node.js](https://nodejs.org/) 24 o successivo e Git. Nel terminale esegui

```sh
git clone https://github.com/Ski-cyber/energia-casa.git
cd energia-casa
npm ci
npm run demo
```

Apri [la demo](http://127.0.0.1:8788) e scegli un giorno in **Analisi**. I dati sono inventati. Non serve un account. Premi `Ctrl+C` per fermare il server.

## Usa i tuoi dati

1. Crea la cartella `private/originali`. Copia [bollette.example.json](bollette.example.json) in `private/bollette.json`. Se il file esiste già, conservane una copia prima di modificarlo.
2. Sostituisci i valori di esempio nel file copiato. Usa il punto per i decimali.
   - In `year` indica l’ultimo mese del periodo (`end`, formato `AAAA-MM`), i kWh e la spesa in euro dei 12 mesi.
   - In `bills` inserisci almeno una bolletta mensile. Indica consumo (`kwh`), totale (`amount`), sola quota consumi in euro (`variable`) e canone TV (`tv`).
   - In `octopus.contract.reference` indica un mese presente in `bills`. Per le stime aggiorna quota fissa e potenza mensili in euro (`fixed`, `power`), potenza in kW (`kw`), accisa in €/kWh (`duty`) e IVA (`vat`, ad esempio `0.10`). Puoi lasciare `days` e `pun` vuoti.
3. Dal **Portale Consumi**, per la stessa fornitura multioraria, salva in `private/originali` i seguenti CSV.
   - **Scarica letture** → `letture.csv` con almeno una giornata completa di 96 intervalli.
   - **Visualizza consumi → Letture** → `registri.csv` con i registri di fine mese. Copri i 12 mesi e il fine mese precedente. Se servono più file, aggiungili al comando separati da spazi.
4. Dalla cartella del progetto importa i file e avvia l’app.

```sh
node import.mjs private/originali/letture.csv private/originali/registri.csv
npm start
```

Apri [Energia Casa](http://127.0.0.1:8787). Agli avvii successivi basta `npm start`. Per aggiungere nuove letture lascia il nuovo `letture.csv` in Download ed esegui `node import.mjs --recent`. Mantieni l’originale per il controllo della fornitura.

**Octopus Italia è facoltativo.** Per aggiungere le fasce F1, F2 e F3, apri [Importa tabella](http://127.0.0.1:8787/importa) e incolla l’elenco mensile con almeno tre giornate già presenti. Il confronto delle tariffe richiede un anno completo di fasce e indici PUN.

## Privacy e contributi

Il server ascolta solo su `127.0.0.1`. I programmi locali possono leggere i dati mentre è attivo. I riepiloghi aggiunti in **Spesa** restano nel browser. Tieni bollette e CSV in `private/`, esclusa da Git. Usa solo dati inventati nelle segnalazioni e nelle pull request.

Per eseguire i test usa `npm test`. Il progetto è distribuito con [licenza MIT](LICENSE).
