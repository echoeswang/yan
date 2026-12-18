'use strict';
// Node 和浏览器复用完全相同的编译流程，浏览器版由 tools/bundle.js 打包。
require('./syntax.js');
require('./check.js');
require('./runtime.js');
require('./rattle.js');
module.exports = globalThis.Yan;
