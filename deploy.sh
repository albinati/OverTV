#!/usr/bin/env bash
# Empacota ./app, assina com os certificados Samsung em ./certs e instala na TV.
# Personalização (fora do git): as linhas "# app: Nome" e "# iniciais: A&B" do
# app/hesaplar.txt trocam o nome do app na TV e geram o ícone com as iniciais,
# numa cópia do app em .deploy/app (o ./app versionado não muda).
# Uso: ./deploy.sh            (TV em Developer Mode, mesmo Wi-Fi)
#      TV_IP=192.168.1.231 ./deploy.sh
#      ./deploy.sh --no-launch   (só instala, não abre o app na TV)
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] && . ./.env            # TV_IP e CERT_PASS (não versionado)
TV_IP="${TV_IP:?defina TV_IP no .env ou no ambiente}"
PASS="${CERT_PASS:?defina CERT_PASS no .env (senha dos .p12)}"
LAUNCH=1; [ "${1:-}" = "--no-launch" ] && LAUNCH=0
APP_ID=IptvPlyr01.IPTVPlayer

# 1. Cópia do app com nome / ícone da família
rm -rf .deploy && mkdir -p .deploy && cp -r app .deploy/app
rm -f .deploy/app/*.wgt .deploy/app/.manifest.tmp
APP_NAME=$(grep -oP '^#\s*app\s*:\s*\K.+' app/hesaplar.txt 2>/dev/null | head -1 | sed 's/[[:space:]]*$//') || true
INITIALS=$(grep -oP '^#\s*iniciais\s*:\s*\K.+' app/hesaplar.txt 2>/dev/null | head -1 | sed 's/[[:space:]]*$//') || true
if [ -n "$APP_NAME" ]; then
  XML_NAME=$(printf '%s' "$APP_NAME" | sed 's/&/\&amp;/g; s/</\&lt;/g')
  sed -i "s|<name>[^<]*</name>|<name>${XML_NAME//&/\\&}</name>|" .deploy/app/config.xml
fi
[ -n "$INITIALS" ] && python3 tools/make_icon.py "$INITIALS" .deploy/app/icon.png

# 2. Assina (node-forge, sem Tizen Studio)
[ -d tools/tizen-cli/node_modules ] || (cd tools/tizen-cli && npm install --silent --no-audit --no-fund)
(cd .deploy/app && node ../../tools/tizen-cli/cli.js build . -t wgt -o ../../IPTVPlayer.wgt \
  --author ../../certs/samsung/author.p12 --authorPwd "$PASS" \
  --distributor ../../certs/samsung/distributor.p12 --distributorPwd "$PASS")

# 3. Envia e instala pelo sdb (imagem Docker x86 com o Tizen CLI oficial)
docker image inspect tizen-cli >/dev/null 2>&1 || docker build --platform linux/amd64 -t tizen-cli tools/tizen-docker
rm -rf .deploy && mkdir .deploy && cp IPTVPlayer.wgt certs/samsung/device-profile.xml .deploy/ && chmod -R 777 .deploy
docker run --rm --platform linux/amd64 --network host -v "$PWD/.deploy:/d" tizen-cli bash -c "
  sdb kill-server >/dev/null 2>&1; sdb connect $TV_IP:26101 >/dev/null; sleep 2
  sdb devices | grep -q "$TV_IP" || { echo 'TV não conectou via sdb (Developer Mode ligado? IP certo?)'; exit 1; }
  sdb push /d/device-profile.xml /home/owner/share/tmp/sdk_tools/ 2>&1 | grep -v WARNING
  sdb push /d/IPTVPlayer.wgt /home/owner/share/tmp/sdk_tools/tmp/app.wgt 2>&1 | grep -v WARNING
  sdb shell 0 vd_appinstall $APP_ID /home/owner/share/tmp/sdk_tools/tmp/app.wgt 2>&1 | grep -E 'fail|reason|completed'
  [ $LAUNCH = 1 ] && sdb shell 0 was_execute $APP_ID 2>&1 | grep -E 'launched|fail' || true"
rm -rf .deploy
