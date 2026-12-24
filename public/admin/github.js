// Minimal GitHub REST client for the admin page. The token is sent only to api.github.com.

const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export class ConflictError extends Error {}

/** The settings point at files that are not in the repository (`paths`), so nothing was committed. */
export class MissingError extends Error {
  constructor(paths) {
    super('Some files the settings use are not in the repository.');
    this.paths = paths;
  }
}

function decodeBase64Utf8(b64) {
  const bytes = Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export class GitHub {
  constructor({ token, owner, repo, branch }) {
    this.token = token;
    this.owner = owner;
    this.repo = repo;
    this.branch = branch;
  }

  get base() {
    return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`;
  }

  async request(path, { method = 'GET', body } = {}) {
    const response = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new GitHubError(response.status, data.message || response.statusText || 'Request failed');
    }
    return response.status === 204 ? null : response.json();
  }

  /**
   * Who the token belongs to. Also sets the name the editor's commits are signed with: left to itself, GitHub
   * signs them with the account's own email address, for everyone to read in the repository's history. The
   * account's no-reply address names the same account without giving that away.
   */
  async user() {
    const user = await this.request('/user');
    if (user?.id && user?.login) this.author = { name: user.login, email: `${user.id}+${user.login}@users.noreply.github.com` };
    return user;
  }

  repository() {
    return this.request(this.base);
  }

  async readFile(path, ref = this.branch) {
    const data = await this.request(`${this.base}/contents/${path}?ref=${encodeURIComponent(ref)}`);
    return { sha: data.sha, text: decodeBase64Utf8(data.content) };
  }

  /** Paths of every file in a folder and its subfolders, or null when GitHub cut the listing short. */
  async listFiles(dir, treeSha = this.branch) {
    const listing = await this.request(`${this.base}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`);
    if (listing.truncated) return null;
    return listing.tree.filter((entry) => entry.type === 'blob' && entry.path.startsWith(`${dir}/`)).map((entry) => entry.path);
  }

  /**
   * Commit several files at once (one commit = one deploy).
   * files: [{ path, content, encoding: 'utf-8' | 'base64' }] or [{ path, delete: true }]
   * expect: { path, sha } aborts with ConflictError if that file changed since it was loaded.
   * folder: { dir, needs, keep } keeps one folder in step with what is being committed. The commit is refused
   *   with MissingError when a path in `needs` is neither in `dir` nor among `files`, and every file in `dir`
   *   that `keep(path)` turns down is deleted with the same commit.
   * Returns { commit, blobs, removed } where blobs maps path -> blob sha and removed lists the deleted paths.
   */
  async commit({ message, files, expect, folder }) {
    // Never commit under the account's own email address (see user()).
    if (!this.author) await this.user();
    if (!this.author) throw new GitHubError(0, 'GitHub ni povedal, čigav je žeton, zato objava ni mogoča.');

    const ref = await this.request(`${this.base}/git/ref/heads/${encodeURIComponent(this.branch)}`);
    const headSha = ref.object.sha;
    const head = await this.request(`${this.base}/git/commits/${headSha}`);

    if (expect) {
      const current = await this.request(`${this.base}/contents/${expect.path}?ref=${headSha}`).catch((error) => {
        if (error.status === 404) return { sha: null };
        throw error;
      });
      if (current.sha !== expect.sha) throw new ConflictError('The settings changed on GitHub since you loaded them.');
    }

    const blobs = {};
    const tree = [];
    const removed = [];
    // Without a full listing nobody can say what is missing or unused, so then nothing is refused or deleted.
    const present = folder ? await this.listFiles(folder.dir, head.tree.sha) : null;
    if (present) {
      const written = new Set(files.filter((file) => !file.delete).map((file) => file.path));
      const missing = (folder.needs ?? []).filter((path) => !present.includes(path) && !written.has(path));
      if (missing.length) throw new MissingError(missing);
      for (const path of present) {
        if (written.has(path) || folder.keep(path)) continue;
        tree.push({ path, mode: '100644', type: 'blob', sha: null });
        removed.push(path);
      }
    }
    for (const file of files) {
      if (file.delete) {
        tree.push({ path: file.path, mode: '100644', type: 'blob', sha: null });
        continue;
      }
      const blob = await this.request(`${this.base}/git/blobs`, { method: 'POST', body: { content: file.content, encoding: file.encoding } });
      blobs[file.path] = blob.sha;
      tree.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const newTree = await this.request(`${this.base}/git/trees`, { method: 'POST', body: { base_tree: head.tree.sha, tree } });
    // GitHub uses the author as the committer too when none is given.
    const commit = await this.request(`${this.base}/git/commits`, { method: 'POST', body: { message, tree: newTree.sha, parents: [headSha], author: this.author } });
    try {
      await this.request(`${this.base}/git/refs/heads/${encodeURIComponent(this.branch)}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
    } catch (error) {
      if (error.status === 422) throw new ConflictError('Someone else published at the same moment. Try again.');
      throw error;
    }
    return { commit, blobs, removed };
  }

  history(path, perPage = 25) {
    return this.request(`${this.base}/commits?path=${encodeURIComponent(path)}&sha=${encodeURIComponent(this.branch)}&per_page=${perPage}`);
  }

  /** Latest run of the deploy workflow (other workflows, like Dependabot's, are ignored). */
  async latestRun(sha) {
    const query = sha ? `head_sha=${sha}&per_page=1` : `branch=${encodeURIComponent(this.branch)}&per_page=1`;
    const data = await this.request(`${this.base}/actions/workflows/deploy.yml/runs?${query}`);
    return data.workflow_runs?.[0] ?? null;
  }
}
