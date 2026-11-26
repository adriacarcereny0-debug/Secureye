#!/usr/bin/env bash
# Instala Centinela en la cajita (Ubuntu/Debian, Raspberry Pi OS 64-bit o JetPack).
# Uso: sudo ./install.sh
set -euo pipefail

DIR=/opt/centinela
USER_NAME=centinela

apt-get update
apt-get install -y python3 python3-venv python3-pip ffmpeg

id -u $USER_NAME >/dev/null 2>&1 || useradd --system --create-home --home-dir $DIR $USER_NAME
mkdir -p $DIR
cp -r centinela requirements.txt $DIR/
[ -f $DIR/config.yaml ] || cp config.example.yaml $DIR/config.yaml
[ -f $DIR/.env ] || cat > $DIR/.env <<'EOF'
CENTINELA_DEVICE_TOKEN=
TELEGRAM_BOT_TOKEN=
ANTHROPIC_API_KEY=
CAM1_PASSWORD=
CAM2_PASSWORD=
EOF
chmod 600 $DIR/.env

python3 -m venv $DIR/venv
$DIR/venv/bin/pip install --upgrade pip
$DIR/venv/bin/pip install -r $DIR/requirements.txt
# descarga el modelo una vez
(cd $DIR && $DIR/venv/bin/python -c "from ultralytics import YOLO; YOLO('yolo11n-pose.pt')")
chown -R $USER_NAME:$USER_NAME $DIR

cat > /etc/systemd/system/centinela.service <<EOF
[Unit]
Description=Centinela - alertas de comportamiento sospechoso
After=network-online.target
Wants=network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=$DIR
EnvironmentFile=$DIR/.env
ExecStart=$DIR/venv/bin/python -m centinela run -c $DIR/config.yaml
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable centinela
echo
echo "Listo. Ahora:"
echo "  1) Edita $DIR/config.yaml y $DIR/.env"
echo "  2) sudo systemctl start centinela"
echo "  3) journalctl -u centinela -f   (para ver lo que hace)"
