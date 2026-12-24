#!/usr/bin/env bash
# Makes the owner's key of the Android app (docs/android-app.md, «Ключ
# владельца»). Run it once, on your own computer: Mac, Linux, or Git Bash on
# Windows. Needs only openssl, which is already there.
#
#   bash scripts/android-key.sh [folder]        by default ~/tourricon-android-key
#
# The key stays in that folder; the screen shows only the fingerprint, which
# is not a secret. When GitHub's `gh` is signed in here, the script offers to
# put the key into the repository's secrets itself.
set -euo pipefail
umask 077

folder="${1:-$HOME/tourricon-android-key}"
repo="zhanxdani/pixel-perfect-display"
key="$folder/tourricon-key.p12"

command -v openssl > /dev/null || { echo "Нет openssl. На Windows запустите этот файл в Git Bash (ставится вместе с Git)."; exit 1; }
if [ -e "$key" ]; then
  echo "Ключ уже есть: $key"
  echo "Второй не нужен: обновления ставятся только с тем же ключом."
  exit 1
fi
mkdir -p "$folder"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Letters and digits only: such a password is copied without mistakes.
openssl rand -hex 24 | tr -d '\r\n' > "$folder/password.txt"
cat > "$work/certificate.cnf" << 'CNF'
[req]
prompt = no
distinguished_name = name
[name]
CN = Tourricon
O = Highland Haven LLC
C = KG
CNF
echo "Создаю ключ…"
# 100 years: a phone takes updates only while the certificate has not ended.
openssl req -x509 -newkey rsa:4096 -sha256 -days 36500 -nodes \
  -config "$work/certificate.cnf" -keyout "$work/key.pem" -out "$work/certificate.pem" 2> /dev/null
openssl pkcs12 -export -name upload -inkey "$work/key.pem" -in "$work/certificate.pem" \
  -out "$key" -passout "file:$folder/password.txt"
openssl base64 -A -in "$key" -out "$folder/keystore-base64.txt"
fingerprint="$(openssl x509 -in "$work/certificate.pem" -noout -fingerprint -sha256 | sed 's/.*=//')"
printf '%s\n' "$fingerprint" > "$folder/fingerprint.txt"

echo
echo "Готово. Ключ лежит в папке $folder"
echo
echo "Отпечаток ключа (не секрет, его нужно прислать для сайта):"
echo "  $fingerprint"
echo

if command -v gh > /dev/null && gh auth status > /dev/null 2>&1; then
  printf 'Положить ключ в секреты GitHub (%s)? [y/N] ' "$repo"
  read -r answer || answer=""
  if [ "$answer" = "y" ] || [ "$answer" = "Y" ]; then
    gh secret set ANDROID_UPLOAD_KEYSTORE_BASE64 --repo "$repo" < "$folder/keystore-base64.txt"
    gh secret set ANDROID_UPLOAD_STORE_PASSWORD --repo "$repo" < "$folder/password.txt"
    echo "Секреты на месте."
    in_github=yes
  fi
fi
if [ -z "${in_github:-}" ]; then
  echo "Положите ключ в секреты GitHub: https://github.com/$repo/settings/secrets/actions → New repository secret"
  echo "  ANDROID_UPLOAD_KEYSTORE_BASE64 — содержимое файла keystore-base64.txt"
  echo "  ANDROID_UPLOAD_STORE_PASSWORD  — содержимое файла password.txt"
  echo
fi
echo "Сохраните папку целиком в менеджере паролей и ещё в одном надёжном месте."
echo "Без этого ключа приложение у людей нельзя будет обновить. В чат и в репозиторий его не кладите."
