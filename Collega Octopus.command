#!/bin/zsh
set -eu
umask 077
cd "${0:A:h}"
export PATH="$HOME/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
label=it.energiacasa.octopus
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$label.plist"
echo 'Energia Casa · Octopus Italia'
echo '1  Collega con chiave API personale'
echo '2  Collega con client OAuth pubblico autorizzato per dispositivo'
echo '3  Aggiorna adesso con il collegamento esistente'
echo '4  Ferma gli aggiornamenti e rimuovi la credenziale locale'
echo 'Invio per uscire'
read -r choice
case "$choice" in
  1|2) ;;
  3) exec node sync.mjs --sync ;;
  4)
    if launchctl print "$domain/$label" >/dev/null 2>&1; then
      launchctl bootout "$domain/$label"
    fi
    if [[ -f "$plist" ]]; then rm "$plist"; fi
    if [[ -x private/portachiavi ]]; then private/portachiavi remove; fi
    echo 'Collegamento locale rimosso. I consumi restano disponibili.'
    exit 0 ;;
  *) exit 0 ;;
esac
echo 'Dopo la verifica salvo la credenziale nel Portachiavi del Mac.'
echo 'Ogni giorno alle 13:15 aggiorno i dati sul Mac.'
echo 'Usa solo un accesso che Octopus ha confermato gratuito. Non inserire la password.'
if [[ ! -x private/portachiavi ]]; then swiftc keychain.swift -o private/portachiavi; fi
if [[ "$choice" = 1 ]]; then
  mode=--key
  echo 'Inserisci la chiave API italiana e premi Invio. Il testo resta nascosto.'
else
  mode=--device
  echo 'Inserisci il client ID pubblico e premi Invio.'
fi
read -rs credential
echo
[[ -n "$credential" ]] || exit 0
print -rn -- "$credential" | node sync.mjs "$mode"
unset credential
# Registra il servizio soltanto dopo una lettura autenticata e valida.
mkdir -p "$HOME/Library/LaunchAgents"
node --input-type=module - "$label" <<'JS' | plutil -convert xml1 -o private/octopus.plist -
const root = process.cwd();
const log = root + '/private/octopus.log';
console.log(JSON.stringify({
  Label: process.argv[2], ProgramArguments: [process.execPath, root + '/sync.mjs', '--sync'],
  WorkingDirectory: root, EnvironmentVariables: { PATH: process.env.PATH },
  StartCalendarInterval: { Hour: 13, Minute: 15 }, ProcessType: 'Background',
  StandardOutPath: log, StandardErrorPath: log, Umask: 63,
}));
JS
plutil -lint private/octopus.plist
if launchctl print "$domain/$label" >/dev/null 2>&1; then
  launchctl bootout "$domain/$label"
fi
mv private/octopus.plist "$plist"
launchctl bootstrap "$domain" "$plist"
launchctl print "$domain/$label" >/dev/null
echo 'Aggiornamento giornaliero configurato sul Mac.'
