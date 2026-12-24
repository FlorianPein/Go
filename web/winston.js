// Sabaki can log engine messages to a file. There are no log files here.
const format = () => ({})
module.exports = {
  createLogger: () => ({log() {}, add() {}, remove() {}, close() {}, transports: []}),
  format: {combine: format, timestamp: format, printf: format},
  transports: {File: class {}},
}
