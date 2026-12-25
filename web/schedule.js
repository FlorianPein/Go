// When a drill comes back, and which one is next. Taken from the Chinese app
// (docs/srs.js there) without studying and setting aside, which drills don't have.
//
// Progress: {id, step, due, learning, reps, lapses, miss, last, at, replies}
//   step      1–9: a step on the ladder; 0 never answered
//   due       the day ('YYYY-MM-DD') it is next asked
//   learning  while it waits its 1 or 10 minutes: the time (ms) it is back, otherwise 0
//   miss      from a Don't know until a later day's Know or better
//   first     the day of the first answer; uploaded: a prepared drill, see `room`
//   replies   how often each reply of the opponent was asked, see drills.reply
const LADDER = [1, 3, 7, 14, 30, 60, 120, 240, 365] // days
const LABELS = ['1 d', '3 d', '7 d', '14 d', '1 mo', '2 mo', '4 mo', '8 mo', '1 yr']
const AGAIN = {1: 1, 2: 10} // minutes
// How far Know, Safely know and Securely know move a drill, by how long it waited.
const MOVES = {start: {3: 1, 4: 2, 5: 3}, days: {3: 0, 4: 1, 5: 2}, months: {3: -1, 4: 0, 5: 1}}
const DAY_STARTS = 4 // o'clock: after midnight is still the day before
const MIN_GAP = 3 // a drill you got wrong waits for this many others, if there are any

exports.GRADES = ['Don’t know', 'Barely know', 'Know', 'Safely know', 'Securely know']
exports.MIN_GAP = MIN_GAP

const band = (step) => (step <= 1 ? 'start' : step <= 4 ? 'days' : 'months')
const clamp = (step) => Math.max(1, Math.min(LADDER.length, step))
const nextStep = (step, grade) =>
  grade === 1 ? 1 : grade === 2 ? (band(step) === 'start' ? 1 : clamp(step - 2)) : clamp(step + MOVES[band(step)][grade])

const dayOf = (ms) => {
  const d = new Date(ms)
  d.setHours(d.getHours() - DAY_STARTS)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}
const utc = (day) => Date.parse(day + 'T00:00:00Z')
const addDays = (day, n) => new Date(utc(day) + n * 86400000).toISOString().slice(0, 10)
exports.dayOf = dayOf

// Only an answer on its day moves a drill up. One that comes back in the same
// session doesn't climb: the answer only says whether it is done for today.
exports.answer = (progress, grade, now) => {
  const p = {step: 0, due: '', learning: 0, reps: 0, lapses: 0, miss: false, ...progress}
  const today = dayOf(now)
  if (!progress) p.first = today
  if (!p.learning) {
    p.reps++
    if (grade === 1 && p.step > 0) p.lapses++
    p.step = nextStep(p.step, grade)
    if (grade >= 3) p.miss = false
  } else if (grade === 1) p.step = 1
  if (grade === 1) p.miss = true
  p.learning = grade <= 2 ? now + AGAIN[grade] * 60000 : 0
  p.due = grade <= 2 ? today : addDays(today, LADDER[p.step - 1])
  p.last = grade
  p.at = now
  return p
}

// What a button would do: '1 min', '3 d' …
exports.preview = (progress, grade) =>
  grade <= 2 ? `${AGAIN[grade]} min` : LABELS[(progress && progress.learning ? progress.step : nextStep(progress ? progress.step : 0, grade)) - 1]

// How many more prepared drills may begin today: they come in large collections, so
// only `perDay` new ones are asked. Your own always come.
const room = (progress, now, perDay) => {
  const today = dayOf(now)
  let begun = 0
  for (const p of progress.values()) if (p.uploaded && p.first === today) begun++
  return Math.max(0, perDay - begun)
}

// `drills` in the order in which new ones should come; `progress` is a Map by id.
const sort = (drills, progress, now, perDay) => {
  const today = dayOf(now)
  const at = (drill) => progress.get(drill.id)
  const learning = drills.filter((x) => at(x) && at(x).learning).sort((a, b) => at(a).learning - at(b).learning)
  const due = drills.filter((x) => at(x) && !at(x).learning && at(x).due <= today)
    .sort((a, b) => !!at(b).miss - !!at(a).miss || utc(at(a).due) - utc(at(b).due))
  const fresh = drills.filter((x) => !at(x))
  const prepared = fresh.filter((x) => x.uploaded)
  const begin = prepared.slice(0, room(progress, now, perDay))
  return {learning, due, fresh: [...fresh.filter((x) => !x.uploaded), ...begin], later: prepared.length - begin.length}
}

// What a session has left. later: new ones that wait for another day.
exports.counts = (drills, progress, now, perDay = Infinity) => {
  const {learning, due, fresh, later} = sort(drills, progress, now, perDay)
  return {again: learning.length, due: due.length, fresh: fresh.length, all: learning.length + due.length + fresh.length, later}
}

// The next drill or null: one whose minutes are up, then the due ones, the new ones,
// and when nothing else is left those still waiting. `recent`: ids of the last few shown.
exports.next = (drills, progress, now, recent = [], perDay = Infinity) => {
  const {learning, due, fresh} = sort(drills, progress, now, perDay)
  const free = (drill) => !recent.includes(drill.id)
  return learning.find((x) => progress.get(x.id).learning <= now && free(x)) || due[0] || fresh[0] ||
    learning.find(free) || learning[0] || null
}

// When it comes back, in words.
exports.when = (progress, now) => {
  if (!progress) return 'new'
  const days = Math.round((utc(progress.due) - utc(dayOf(now))) / 86400000)
  if (progress.learning || days <= 0) return 'today'
  return days === 1 ? 'tomorrow' : `in ${days} days`
}
// The first day on which something comes back, or null.
exports.soonest = (drills, progress) =>
  drills.map((x) => progress.get(x.id)).filter(Boolean).sort((a, b) => utc(a.due) - utc(b.due))[0] || null
