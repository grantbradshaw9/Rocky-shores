// Builds the Android app's page from the game: the same game, with its fonts bundled so it plays offline.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let h = fs.readFileSync(path.join(root, 'game/gullhaven.html'), 'utf8');
const before = h.length;
h = h.replace(/<link rel="preconnect"[^>]*>\n?/g, '').replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>/, '<link rel="stylesheet" href="fonts/fonts.css">');
if (!h.includes('fonts/fonts.css') || /fonts\.googleapis/.test(h)) throw new Error('could not swap the font link');
const page = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">' +
  '<style>:root{color-scheme:dark}html,body{height:100%;margin:0;background:#172026;overflow:hidden}body{font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style>' +
  '</head><body>' + h + '</body></html>';
const out = path.join(root, 'android/app/src/main/assets/index.html');
fs.writeFileSync(out, page);
console.log(`android page: ${(page.length / 1024).toFixed(1)} KB (game ${(before / 1024).toFixed(1)} KB)`);
