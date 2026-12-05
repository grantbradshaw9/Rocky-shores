#!/bin/bash
# Joins the game's parts into one page, gullhaven.html, and checks the script parses.
set -e
cd "$(dirname "$0")"
{ cat p1.html; echo "<script>"; cat p2.js p2b.js p2c.js p3.js p3b.js p4b.js p4c.js p4.js; echo "</script>"; } > gullhaven.html
node -e "
const fs=require('fs');const h=fs.readFileSync('gullhaven.html','utf8');
const m=h.match(/<script>([\s\S]*)<\/script>/);new Function(m[1]);console.log('syntax ok', (h.length/1024).toFixed(1)+' KB');"
