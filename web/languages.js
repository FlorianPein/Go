// Sabaki's translations, put into our file system for sabaki/src/i18n.js to read.
const fs = require('./fs')
const index = require('../node_modules/@sabaki/i18n/index.json')
const texts = require.context('../node_modules/@sabaki/i18n/src', false, /\.i18n\.js$/)

for (const locale in index) {
  index[locale].filename = `/languages/${locale}.js`
  fs.files.set(index[locale].filename, texts(`./${locale}.i18n.js`))
}
module.exports = index
