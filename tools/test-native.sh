#!/usr/bin/env bash
# 对比可信内置示例的 Rattle 本机执行结果和「言」解释器输出。
set -euo pipefail
if [[ $# -ne 1 ]]; then
  echo '用法：bash tools/test-native.sh /path/to/rattle/rattle' >&2
  exit 2
fi
project=$(cd "$(dirname "$0")/.." && pwd)
upstream=$(cd "$1" && pwd)
cd "$upstream"
if [[ ! -x build/rattle ]]; then
  echo '请先按 docs/Rattle.md 构建上游工具链。' >&2
  exit 2
fi
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
bazel build --output_groups=code //library/{core,os,access,heap,global,alloc,std}
libs=()
for c in core os access heap global alloc std; do
  libs+=("$c=bazel-bin/library/$c/$c.rti")
done
index=0
for name in 你好 条件判断 斐波那契 递归阶乘 倒计时 契约检查; do
  index=$((index+1))
  src="$project/examples/$name.yan"
  node "$project/yan.js" run "$src" > "$tmp/expected"
  node "$project/yan.js" build "$src" -o "$tmp/sample$index.rt"
  build/rattle build --unproved --crate-name demo --output "$tmp/demo$index" \
    --library-crates core,os,access,heap,global,alloc,std \
    "${libs[@]}" "demo=$tmp/sample$index.rt,core,std"
  timeout 10s "$tmp/demo$index" > "$tmp/actual"
  diff -u "$tmp/expected" "$tmp/actual"
  echo "$name.yan 的输出一致"
done
