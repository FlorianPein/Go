// The game library's storage: the browser's IndexedDB.
//   games    {id, sgf, folder, tags, recording, created, changed, …info(sgf)}
//   reviews  {id of the game, …}, see review.js; apart from the games because they are large
//   drills   {id, sgf, …}, see drills.js
//   progress {id of the drill, …}: when it comes back, see schedule.js
//   values   folders: the list of folders (a folder may be empty); sync: what the last
//            sync left, see sync.js. Here, so that it never outlives the games
const NAME = 'go-study'

const promise = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

let opening = null
const database = () => {
  if (!opening) {
    const request = indexedDB.open(NAME, 3)
    request.onupgradeneeded = ({oldVersion}) => {
      if (oldVersion < 1) {
        request.result.createObjectStore('games', {keyPath: 'id'})
        request.result.createObjectStore('values')
      }
      if (oldVersion < 2) request.result.createObjectStore('reviews', {keyPath: 'id'})
      if (oldVersion < 3) {
        request.result.createObjectStore('drills', {keyPath: 'id'})
        request.result.createObjectStore('progress', {keyPath: 'id'})
      }
    }
    // An older version of the page in another tab keeps the storage locked.
    request.onblocked = () => alert('Please close the other tabs of this app: it has been updated.')
    opening = promise(request).then((db) => {
      db.onversionchange = () => db.close()
      return db
    })
  }
  return opening
}

// Does all of `work` or, if something fails, none of it.
async function change(stores, work) {
  const transaction = (await database()).transaction(stores, 'readwrite')
  const done = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = transaction.onabort = () => reject(transaction.error)
  })
  work(...stores.map((name) => transaction.objectStore(name)))
  await done
}
const read = async (store) => (await database()).transaction(store).objectStore(store)

module.exports = {
  games: async () => promise((await read('games')).getAll()),
  game: async (id) => promise((await read('games')).get(id)),
  folders: async () => (await promise((await read('values')).get('folders'))) || [],
  put: (games, folders) =>
    change(['games', 'values'], (store, values) => {
      for (const game of games) store.put(game)
      if (folders) values.put(folders, 'folders')
    }),
  remove: (ids) => change(['games', 'reviews'], (...stores) => stores.forEach((store) => ids.forEach((id) => store.delete(id)))),
  review: async (id) => promise((await read('reviews')).get(id)),
  reviews: async () => promise((await read('reviews')).getAll()),
  putReviews: (reviews) => change(['reviews'], (store) => reviews.forEach((review) => store.put(review))),
  drills: async () => promise((await read('drills')).getAll()),
  putDrills: (drills) => change(['drills'], (store) => drills.forEach((drill) => store.put(drill))),
  progress: async () => promise((await read('progress')).getAll()),
  putProgress: (list) => change(['progress'], (store) => list.forEach((progress) => store.put(progress))),
  removeDrills: (ids) => change(['drills', 'progress'], (...stores) => stores.forEach((store) => ids.forEach((id) => store.delete(id)))),
  synced: async () => promise((await read('values')).get('sync')),
  // The result of a sync, all of it or nothing.
  applySync: (work, synced) =>
    change(['games', 'reviews', 'drills', 'progress', 'values'], (games, reviews, drills, progress, values) => {
      work.games.forEach((x) => games.put(x))
      work.removeGames.forEach((id) => (games.delete(id), reviews.delete(id)))
      work.reviews.forEach((x) => reviews.put(x))
      work.drills.forEach((x) => drills.put(x))
      work.removeDrills.forEach((id) => drills.delete(id))
      work.progress.forEach((x) => progress.put(x))
      work.removeProgress.forEach((id) => progress.delete(id))
      if (work.folders) values.put(work.folders, 'folders')
      values.put(synced, 'sync')
    }),
}
