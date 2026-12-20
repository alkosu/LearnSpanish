#!/bin/sh
# Новая версия: меняет ?v= у скриптов и имя кэша service worker, чтобы телефоны сразу получили свежий код.
cd "$(dirname "$0")/.." || exit 1
n=$(( $(sed -n "s/.*esp-v\([0-9]*\).*/\1/p" sw.js) + 1 ))
sed -i "s/esp-v[0-9]*/esp-v$n/" sw.js
sed -i "s/\.js?v=[0-9]*/.js?v=$n/g" index.html
echo "version $n"
