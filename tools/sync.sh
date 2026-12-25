#!/bin/bash
# Збирає сайт і переносить джерела в репозиторій
set -e; R=/home/claude/hodynka; D=/home/claude/hodynka-site; cd $R; npm run build | tail -2
cd $D; rm -rf src supabase dev android tools docs
(cd $R; tar c --exclude='.pgdata*' --exclude=android/build --exclude=android/assets src supabase dev android tools build.mjs package.json package-lock.json) | tar x
cp -r $R/dist docs; cp $R/CONTRACT.md API.md; git add -A; git status --short | wc -l
