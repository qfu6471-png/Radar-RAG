#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="/home/fu/Desktop/dev-repo/P2"
UNIT_DIR="/etc/systemd/system"

sudo cp "$ROOT_DIR/ops/systemd/api.service" "$UNIT_DIR/"
sudo cp "$ROOT_DIR/ops/systemd/mcp.service" "$UNIT_DIR/"
sudo cp "$ROOT_DIR/ops/systemd/radar-daily.service" "$UNIT_DIR/"
sudo cp "$ROOT_DIR/ops/systemd/radar-daily.timer" "$UNIT_DIR/"
sudo cp "$ROOT_DIR/ops/systemd/radar-weekly.service" "$UNIT_DIR/"
sudo cp "$ROOT_DIR/ops/systemd/radar-weekly.timer" "$UNIT_DIR/"
sudo cp "$ROOT_DIR/ops/systemd/radar-monthly.service" "$UNIT_DIR/"
sudo cp "$ROOT_DIR/ops/systemd/radar-monthly.timer" "$UNIT_DIR/"

sudo systemctl daemon-reload
sudo systemctl enable --now api.service
sudo systemctl enable --now mcp.service
sudo systemctl enable --now radar-daily.timer
sudo systemctl enable --now radar-weekly.timer
sudo systemctl enable --now radar-monthly.timer

echo "systemd units installed"
