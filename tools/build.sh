#!/bin/bash
# Пересобрать данные курса из исходников tools/src (*.lsn — грамматика, *.voc — лексика)
set -e
cd "$(dirname "$0")/.."
python3 tools/scripts/build_lessons.py data/lessons tools/src/*.lsn tools/src/gx_*.txt
python3 tools/scripts/build_course.py . tools/src
