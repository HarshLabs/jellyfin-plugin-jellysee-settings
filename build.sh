#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
p=Jellyfin.Plugin.JellySeeSettings
if [[ -x "$PWD/.lab/dotnet9/dotnet" && -d "$PWD/.lab/dotnet9/sdk" ]]; then export PATH="$PWD/.lab/dotnet9:$PATH"; fi
node scripts/shell.mjs
dotnet restore --locked-mode
dotnet build --no-restore -c Release -warnaserror
for v in 9 10; do
    if dotnet --list-runtimes | grep -q "^Microsoft.AspNetCore.App $v\."; then
        dotnet test "$p.Tests" --no-build -c Release -f "net$v.0"
    else
        echo "Skipping net$v.0 tests (ASP.NET runtime missing)"
    fi
done
node --test scripts/*.test.mjs
python3 -m unittest discover -s scripts -p 'test_*.py'
python3 scripts/package.py
