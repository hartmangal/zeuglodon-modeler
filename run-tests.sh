#!/bin/sh
set -e
for t in tests/*.test.mjs; do node $t; done
(cd spec-geoproj && node tests/validate.test.mjs)
