// 解释经类型检查的语法树。每次运行单独创建调用栈、计数器和输出缓冲区。
(function (Yan) {
  'use strict';
  const show = v => typeof v === 'boolean' ? (v ? '真' : '假') : String(v);
  const fail = (message, at) => { throw new Yan.YanError(message, at); };

  function execute(program, { maxSteps = 200000 } = {}) {
    const functions = new Map(program.functions.map(fn => [fn.id, fn]));
    const main = program.functions.find(fn => fn.name === '主程序');
    const out = [];
    let steps = 0, depth = 0, printed = 0, work = 0;
    function tick(node) {
      if (++steps > maxSteps) fail('已达到 ' + maxSteps + ' 步运行上限，请检查循环和递归。', node);
    }
    function textCost(length, node) {
      work += length;
      if (length > 262144 || work > 8388608) fail('文本处理量超出本次运行限制。', node);
    }
    function binary(n, frame) {
      const a = evalExpr(n.left, frame);
      if (n.op === '&&') return a && evalExpr(n.right, frame);
      if (n.op === '||') return a || evalExpr(n.right, frame);
      const b = evalExpr(n.right, frame);
      if (typeof a === 'string') textCost(a.length + b.length, n);
      switch (n.op) {
        case '==': return a === b;
        case '!=': return a !== b;
        case '<': return a < b;
        case '>': return a > b;
        case '<=': return a <= b;
        case '>=': return a >= b;
        case '+': return n.type === 'str' ? a + b : Yan.inRange(a + b, n.type, n);
        case '-': return Yan.inRange(a - b, n.type, n);
        case '*': return Yan.inRange(a * b, n.type, n);
        case '/':
        case '%':
          if (b === 0n) fail('除数不能为零。', n);
          return n.op === '/' ? Yan.inRange(a / b, n.type, n) : a % b;
      }
    }
    function evalExpr(n, frame) {
      tick(n);
      switch (n.kind) {
        case 'var': return frame.get(n.id);
        case 'unary': {
          const v = evalExpr(n.value, frame);
          return n.op === '!' ? !v : Yan.inRange(-v, n.type, n);
        }
        case 'binary': return binary(n, frame);
        case 'call': {
          const args = n.args.map(a => evalExpr(a, frame));
          if (n.name === '转文本') return show(args[0]);
          if (n.name === '输出') {
            const parts = args.map(show);
            for (const s of parts) printed += s.length;
            if (++printed > 262144) fail('输出过多，请减少输出内容或循环次数。', n);
            out.push(parts.join(''));
            return;
          }
          return invoke(functions.get(n.id), args, n);
        }
        default: return n.value;
      }
    }
    // 用对象区分无返回值的「返回」和正常执行到块末尾。
    function block(body, frame) {
      for (const n of body) {
        tick(n);
        switch (n.kind) {
          case 'let':
          case 'set': frame.set(n.id, evalExpr(n.value, frame)); break;
          case 'return': return { value: n.value ? evalExpr(n.value, frame) : undefined };
          case 'expr': evalExpr(n.value, frame); break;
          case 'if': {
            const result = block(evalExpr(n.test, frame) ? n.then : n.else, frame);
            if (result) return result;
            break;
          }
          case 'for': {
            const from = evalExpr(n.from, frame), to = evalExpr(n.to, frame);
            for (let i = from; i <= to; i++) {
              tick(n);
              frame.set(n.id, i);
              const result = block(n.body, frame);
              if (result) return result;
            }
            break;
          }
          case 'while':
            while (evalExpr(n.test, frame)) {
              tick(n);
              const result = block(n.body, frame);
              if (result) return result;
            }
            break;
        }
      }
    }
    function invoke(fn, args, call) {
      if (++depth > 128) fail('函数调用超过 128 层，请检查递归的结束条件。', call);
      const frame = new Map(fn.params.map((p, i) => [p.id, args[i]]));
      const ensure = (rules, word) => {
        for (const rule of rules) {
          if (!evalExpr(rule, frame)) {
            fail('「' + fn.name + '」的' + word + '未满足，调用位于第 ' + call.line + ' 行。', rule);
          }
        }
      };
      ensure(fn.requires, '要求');
      const result = block(fn.body, frame)?.value;
      frame.set(0, result);
      ensure(fn.ensures, '保证');
      depth--;
      return result;
    }
    try {
      if (main) invoke(main, [], main);
      else block(program.body, new Map());
    } catch (error) {
      if (error instanceof RangeError) fail('调用或表达式嵌套太深，请分步执行。');
      throw error;
    }
    return { output: out.join('\n'), lines: out.length, steps };
  }

  Object.assign(Yan, { execute, run: (source, options) => execute(Yan.compile(source), options) });
})(globalThis.Yan);
