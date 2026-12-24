// The game library's storage: the browser's IndexedDB.
//   games    {id, sgf, folder, tags, recording, created, changed, …info(sgf)}
//   values   folders: the list of folders (a folder may be empty)
const NAME = 'go-study'

const promise = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

let opening = null
const database = () => {
  if (!opening) {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('games', {keyPath: 'id'})
      request.result.createObjectStore('values')
    }
    opening = promise(request)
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
  remove: (ids) => change(['games'], (store) => ids.forEach((id) => store.delete(id))),
}
