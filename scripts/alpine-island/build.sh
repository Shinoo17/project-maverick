#!/bin/sh
# Grows a whole new Alpine Island into artifacts/alpine-island (git ignores it). Never touches the game's files.
#   scripts/alpine-island/build.sh [erosion 15] [uplift 1.05]
# Needs a C++17 compiler with OpenMP (Mac: brew install libomp) and Python with numpy, scipy, opencv-python.
set -e
here=$(cd "$(dirname "$0")" && pwd)
out="$here/../../artifacts/alpine-island"
mkdir -p "$out/work" "$out/site/assets"
cd "$out/work"
if [ "$(uname)" = Darwin ]; then
  omp=$(brew --prefix libomp)
  clang++ -std=c++17 -O3 -ffast-math -Xpreprocessor -fopenmp -I"$omp/include" -L"$omp/lib" -lomp "$here/terrain.cpp" -o terrain
else
  g++ -std=c++17 -O3 -ffast-math -fopenmp "$here/terrain.cpp" -o terrain
fi
./terrain "${1:-15}" "${2:-1.05}"
python3 "$here/post.py"
python3 "$here/tex.py"
echo "Done: $out/site/assets (pictures), $out/work/meta.json (places), $out/work/p.png (a look at it)"
