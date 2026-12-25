#!/bin/zsh -f
set -eu
cd "${0:A:h}"
export PATH="$HOME/.local/bin:/usr/bin:/bin"
echo 'Energia Casa · Collegamento locale per Google Chrome'
echo '1  Registra sul Mac il programma che riceve le fasce dalla sola estensione Energia Casa'
echo '2  Rimuovi la registrazione dal Mac'
echo 'Invio per uscire senza modifiche'
read -r action
case "$action" in
  1) node chrome/setup.mjs install ;;
  2) node chrome/setup.mjs remove ;;
esac
