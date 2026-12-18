# 用 Rattle 试编译「言」程序

日常运行「言」无需安装 Rattle。这里介绍可选的原生编译实验，依据 [Anthropic 上游文档，提交 3237c14](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/README.md)。本版已提供源码生成器，尚未在上游工具链中完成端到端编译测试。

## 1. 导出 Rattle 源码

在「言」项目根目录中运行以下命令。后续代码块在同一个 Bash 终端中依次执行，项目路径应避免英文逗号。

```bash
node yan.js 编译 examples/你好.yan -o hello.rt
YAN_DIR="$PWD"
```

输出文件采用 Rattle 的 Rust 方言。中文名称会转换为 ASCII 标识符。用编辑器打开 `hello.rt` 即可查看生成结果。

## 2. 准备上游工具链

上游仅支持带 AVX2 的 x86-64 Linux，构建需要 Git、GCC、rustup、Bash 4.4+、GNU coreutils 8.31+、网络和约 10 GB 可用磁盘。官方估计使用 12 核、32 GiB 内存自举需要 4 至 6 小时。首次安装可在单独的工作目录中执行以下命令。已有此版本的编译器时，直接进入含有 `build/rattle` 和 `library/` 的上游子目录。

```bash
mkdir -p "$HOME/yan-tools"
cd "$HOME/yan-tools"
git clone https://github.com/anthropics/rattle.git
cd rattle
git checkout --detach 3237c1496bb7566637d2bacf51c67d8c984d4e56
cd rattle
(cd ../antt && rustup target add x86_64-unknown-linux-musl)
./bootstrap.sh
```

## 3. 编译并运行

下面两种方式任选一种。在上游子目录中执行，成功后会把可执行文件写到「言」项目根目录。只对自己信任的代码执行这些命令。

### 方式 A · 按上游 README 预编译标准库

需要将 Bazelisk 安装为 `bazel`。同一版本的标准库可重复使用。

```bash
bazel build --output_groups=code //library/{core,os,access,heap,global,alloc,std}
libs=()
for c in core os access heap global alloc std; do
  libs+=("$c=bazel-bin/library/$c/$c.rti")
done
build/rattle build --unproved --crate-name hello --output "$YAN_DIR/hello" \
  --library-crates core,os,access,heap,global,alloc,std \
  "${libs[@]}" "hello=$YAN_DIR/hello.rt,core,std" &&
  "$YAN_DIR/hello"
```

### 方式 B · 直接传入标准库源码

按 [CLI 参数定义](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/compiler/cli/src/arguments.rt) 和 [各库依赖关系](https://github.com/anthropics/rattle/tree/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/library) 整理的实验命令。这一步无需 Bazel，每次会重新编译标准库。

```bash
build/rattle build --unproved --crate-name hello --output "$YAN_DIR/hello" \
  --library-crates core,os,access,heap,global,alloc,std \
  core=library/core/src/lib.rt \
  os=library/os/src/lib.rt,core \
  access=library/access/src/lib.rt,core,os \
  heap=library/heap/src/lib.rt,core,access,os \
  global=library/global/src/lib.rt,core \
  alloc=library/alloc/src/lib.rt,core,global \
  std=library/std/src/lib.rt,core,access,alloc,global,heap,os \
  "hello=$YAN_DIR/hello.rt,core,std" &&
  "$YAN_DIR/hello"
```

## 验证范围

`--unproved` 会跳过所有形式化证明。即使能生成并运行可执行文件，运行时断言也只检查本次执行经过的路径。AnTT 尚未证明中文到 Rattle 的转换过程或生成程序的正确性。上游为[研究预览版](https://github.com/anthropics/rattle/tree/3237c1496bb7566637d2bacf51c67d8c984d4e56)，不适用于生产或不可信输入。

## 可选的输出比对

完成上游自举并安装 Bazelisk 后，在「言」项目根目录执行以下命令。脚本将六个内置示例逐一导出，调用上游编译器，在临时目录运行生成的程序，再将标准输出与解释器逐字节对照。仅用于本地可信的上游代码和示例。

```bash
bash tools/test-native.sh "$HOME/yan-tools/rattle/rattle"
```

该脚本未在原生环境中完成实测。即使比对成功，也只说明这些示例的输出一致。
