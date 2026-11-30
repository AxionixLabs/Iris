#!/bin/bash
# Registers an already installed WDA Runner. Never builds, signs or installs it.
set -euo pipefail
exec /usr/bin/python3 "$(dirname "$0")/configure_wda.py" "$@"
