#!/usr/bin/env python3
"""
Iconotheca Launcher
Starts server.js: serves public/ (Discover + Shop), /api/search, /api/themes,
/api/shop, and /proxy. Use this for the current app — not legacy proxy.js.

Usage:
  python3 launch_iconotheca.py
  — or double-click on macOS/Windows —
  — or run launch_iconotheca.sh / launch_iconotheca.bat —
"""
import subprocess
import sys
import os
import webbrowser
import threading
import time

PORT = int(os.environ.get('PORT', 8000))
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SERVER_JS = os.path.join(SCRIPT_DIR, 'server.js')


def check_node():
    try:
        subprocess.run(['node', '--version'], capture_output=True, check=True)
        return True
    except (FileNotFoundError, subprocess.CalledProcessError):
        return False


def open_browser():
    time.sleep(2)
    webbrowser.open(f'http://localhost:{PORT}')


if not check_node():
    print('ERROR: Node.js is not installed.')
    print('Install from https://nodejs.org/ and try again.')
    sys.exit(1)

if not os.path.exists(SERVER_JS):
    print(f'ERROR: server.js not found at {SERVER_JS}')
    sys.exit(1)

print(f'\n  Starting Iconotheca on http://localhost:{PORT}')
print('  Press Ctrl+C to stop.\n')

t = threading.Thread(target=open_browser, daemon=True)
t.start()

try:
    subprocess.run(['node', SERVER_JS], cwd=SCRIPT_DIR)
except KeyboardInterrupt:
    print('\nStopped.')
