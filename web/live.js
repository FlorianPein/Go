// Sabaki's live analysis. It is paused while something else needs the processor
// or the board, and comes back when nothing does any more.
const sabaki = () => window.__sabaki
const reasons = new Set()
let id = null // the engine to go on with

exports.ready = (engine) => {
  if (reasons.size) id = engine
  else sabaki().startAnalysis(engine)
}
exports.off = () => {
  id = null
  if (sabaki().state.analyzingEngineSyncerId) sabaki().stopAnalysis()
}
exports.pause = (reason) => {
  reasons.add(reason)
  const {analyzingEngineSyncerId} = sabaki().state
  if (!analyzingEngineSyncerId) return
  id = analyzingEngineSyncerId
  sabaki().stopAnalysis()
}
exports.resume = (reason) => {
  reasons.delete(reason)
  if (reasons.size || !id) return
  if (!sabaki().state.analyzingEngineSyncerId) sabaki().startAnalysis(id)
  id = null
}
