// For desktop modules with nothing to do in a browser.
const noop = () => {}
module.exports = Object.assign(noop, {rimraf: noop})
