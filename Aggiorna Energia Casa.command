#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="$HOME/.local/bin:$PATH"
npm test
node import.mjs --recent
echo 'Aggiornamento completato. Ricarica Energia Casa.'
