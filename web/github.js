// A GitHub repository as a place for files: many are read and written in one go, and
// writing fails if another computer was faster.
const PART = 1500000 // characters in one request

class Problem extends Error {
  constructor(status, message, limited) {
    super(message)
    Object.assign(this, {status, limited})
  }
}

exports.connect = ({token, repo}) => {
  const ask = async (path, {accept = 'application/vnd.github+json', text = false, ...options} = {}) => {
    const response = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      cache: 'no-store', // GitHub allows browsers to keep answers for a minute
      ...options,
      headers: {Authorization: `Bearer ${token}`, Accept: accept, ...(options.body ? {'Content-Type': 'application/json'} : {})},
    })
    if (response.ok) return text ? response.text() : response.json()
    const {message = ''} = await response.json().catch(() => ({}))
    throw new Problem(response.status, message, response.headers.get('x-ratelimit-remaining') === '0' || response.status === 429)
  }
  const send = (path, method, body) => ask(path, {method, body: JSON.stringify(body)})
  let branch = null

  // The latest commit's id; a new repository gets its first file.
  const latest = async (first) => {
    if (!branch) branch = (await ask('')).default_branch || 'main'
    const read = async () => (await ask(`/git/ref/heads/${encodeURIComponent(branch)}`)).object.sha
    try {
      return await read()
    } catch (err) {
      if (err.status !== 409 && err.status !== 404) throw err
      await send('/contents/README.md', 'PUT', {message: 'Start', content: btoa(first)})
      return read()
    }
  }
  return {
    about: () => ask(''),
    latest,
    // {commit, tree, files: Map path → id of the content}
    files: async (commit) => {
      const {tree} = await ask(`/git/commits/${commit}`)
      const {tree: list, truncated} = await ask(`/git/trees/${tree.sha}?recursive=1`)
      if (truncated) throw new Error('The repository has too many files.')
      return {commit, tree: tree.sha, files: new Map(list.filter((x) => x.type === 'blob').map((x) => [x.path, x.sha]))}
    },
    read: (id) => ask(`/git/blobs/${id}`, {accept: 'application/vnd.github.raw+json', text: true}),
    // changes: [{path, content} or {path, sha}]; sha null deletes. Answers with the new commit.
    write: async (state, changes, message) => {
      let tree = state.tree
      let part = []
      let size = 0
      const flush = async () => {
        if (part.length) tree = (await send('/git/trees', 'POST', {base_tree: tree, tree: part.map((x) => ({mode: '100644', type: 'blob', ...x}))})).sha
        part = []
        size = 0
      }
      for (const change of changes) {
        const length = (change.content || '').length
        if (size + length > PART || part.length >= 200) await flush()
        part.push(change)
        size += length
      }
      await flush()
      const {sha} = await send('/git/commits', 'POST', {message, tree, parents: [state.commit]})
      try {
        await send(`/git/refs/heads/${encodeURIComponent(branch)}`, 'PATCH', {sha, force: false})
      } catch (err) {
        if (err.status === 422 || err.status === 409) err.overtaken = true
        throw err
      }
      return sha
    },
  }
}
