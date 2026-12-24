// Packs Sabaki for the browser. Sabaki's own code (sabaki/) is unchanged: the
// desktop modules it asks for are replaced here by the browser versions in web/.
const path = require('path')
const {ProvidePlugin} = require('webpack')
const web = (file) => path.join(__dirname, 'web', file)

module.exports = {
  entry: './web/main.js',
  output: {filename: 'bundle.js', path: path.join(__dirname, 'docs')},
  target: 'web',
  devtool: false,
  performance: {hints: false},
  resolve: {
    alias: {
      electron$: web('electron.js'),
      fs$: web('fs.js'),
      '@sabaki/i18n$': web('languages.js'),
      winston$: web('winston.js'),
      'fix-path$': web('noop.js'),
      rimraf$: web('noop.js'),
      react: 'preact/compat',
      'react-dom/test-utils': 'preact/test-utils',
      'react-dom': 'preact/compat',
      'react/jsx-runtime': 'preact/jsx-runtime',
    },
    fallback: {
      path: require.resolve('path-browserify'),
      buffer: require.resolve('buffer/'),
      events: require.resolve('events/'),
      stream: false,
      string_decoder: require.resolve('string_decoder/'),
    },
  },
  module: {
    rules: [
      // The translations are loaded as text and run by Sabaki's i18n.js.
      {test: /\.i18n\.js$/, type: 'asset/source'},
      // Sabaki's files mix import and require.
      {test: /\.js$/, resolve: {fullySpecified: false}},
    ],
  },
  plugins: [
    new ProvidePlugin({process: web('process.js'), Buffer: ['buffer', 'Buffer']}),
  ],
}
