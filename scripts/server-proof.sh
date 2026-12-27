#!/usr/bin/env bash
set -eu
set -a
source "$HOME/.config/jellysee-lab/lab.env"
source .lab/host.env
set +a
exec .lab/bin/python -u scripts/lab.py "$@"
