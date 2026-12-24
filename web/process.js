// Stands in for Node's `process`.
module.exports = {
  platform: 'linux', // which only decides the wording of some shortcuts
  versions: {electron: 'browser'},
  // Makes Sabaki set window.__sabaki, which web/main.js uses to attach KataGo.
  env: {SABAKI_E2E: '1'},
  argv: [],
  pid: 1,
  cwd: () => '/',
  chdir: () => {},
  nextTick: (f, ...args) => queueMicrotask(() => f(...args)),
}
