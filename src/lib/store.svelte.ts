import * as drive from './drive';
import { mergeMovieLists } from './merge';
import type { DriveListMeta, MovieItem, MovieListDocument, RandomPick } from './types';

class MovieStore {
  signedIn = $state(false);
  lists = $state<DriveListMeta[]>([]);
  activeMeta = $state<DriveListMeta | null>(null);
  activeDoc = $state<MovieListDocument | null>(null);
  syncStatus = $state<'idle' | 'syncing' | 'merged'>('idle');
  lastPick = $state<RandomPick | null>(null);

  // Non-reactive snapshot of the last state synced with Google Drive
  private baseDoc: MovieListDocument | null = null;

  randomPool = $derived.by<RandomPick[]>(() => {
    if (!this.activeDoc) return [];
    const pool: RandomPick[] = [];

    for (const entry of this.activeDoc.entries) {
      if (entry.type === 'movie') {
        if (!entry.movie.watched) {
          pool.push({ entryId: entry.id, type: 'movie', movie: entry.movie });
        }
      } else {
        const nextIdx = entry.movies.findIndex((m) => !m.watched);
        if (nextIdx !== -1) {
          pool.push({
            entryId: entry.id,
            type: 'group',
            groupName: entry.name,
            movie: entry.movies[nextIdx],
            position: nextIdx + 1,
            total: entry.movies.length,
          });
        }
      }
    }
    return pool;
  });

  async onAuthSuccess() {
    this.signedIn = true;
    this.lists = await drive.listUserLists();
    const sharedId = new URLSearchParams(window.location.search).get('list');
    if (sharedId) {
      await this.selectList(sharedId);
    } else if (this.lists.length > 0) {
      await this.selectList(this.lists[0].fileId);
    }
  }

  async createList(name: string) {
    this.syncStatus = 'syncing';
    try {
      const { meta, doc } = await drive.createListFile(name);
      this.lists = [meta, ...this.lists];
      this.activeMeta = meta;
      this.activeDoc = doc;
      this.baseDoc = structuredClone(doc);
      this.lastPick = null;
    } finally {
      this.syncStatus = 'idle';
    }
  }

  async selectList(fileId: string) {
    this.syncStatus = 'syncing';
    try {
      const { meta, doc } = await drive.loadListFile(fileId);
      this.activeMeta = meta;
      this.activeDoc = doc;
      this.baseDoc = structuredClone(doc);
      this.lastPick = null;
    } finally {
      this.syncStatus = 'idle';
    }
  }

  /** Fetch latest Drive version, 3-way merge if someone else edited it, then save */
  private async persist() {
    if (!this.activeMeta || !this.activeDoc || !this.activeMeta.canEdit) return;
    this.syncStatus = 'syncing';
    let didMerge = false;

    try {
      const localSnapshot = structuredClone($state.snapshot(this.activeDoc));
      const remoteVersion = await drive.getRemoteVersion(this.activeMeta.fileId);

      let docToSave = localSnapshot;

      if (this.activeMeta.version && remoteVersion !== this.activeMeta.version && this.baseDoc) {
        const { doc: remoteDoc } = await drive.loadListFile(this.activeMeta.fileId);
        docToSave = mergeMovieLists(this.baseDoc, localSnapshot, remoteDoc);
        this.activeDoc = docToSave;
        didMerge = true;
      }

      const newVersion = await drive.saveListFile(this.activeMeta.fileId, docToSave);
      this.activeMeta.version = newVersion;
      this.baseDoc = structuredClone(docToSave);
    } finally {
      this.syncStatus = didMerge ? 'merged' : 'idle';
      if (didMerge) {
        setTimeout(() => {
          if (this.syncStatus === 'merged') this.syncStatus = 'idle';
        }, 3000);
      }
    }
  }

  async addMovie(movie: MovieItem, targetGroupId?: string) {
    if (!this.activeDoc) return;
    if (targetGroupId) {
      const group = this.activeDoc.entries.find((e) => e.type === 'group' && e.id === targetGroupId);
      if (group && group.type === 'group') {
        group.movies.push({ ...movie });
      }
    } else {
      this.activeDoc.entries.push({
        type: 'movie',
        id: crypto.randomUUID(),
        movie: { ...movie },
      });
    }
    await this.persist();
  }

  async createGroup(name: string) {
    if (!this.activeDoc || !name.trim()) return;
    this.activeDoc.entries.push({
      type: 'group',
      id: crypto.randomUUID(),
      name: name.trim(),
      movies: [],
    });
    await this.persist();
  }

  /** Bundle selected standalone movies into a new group (placed where the first movie was) */
  async mergeMoviesIntoNewGroup(entryIds: string[], groupName: string) {
    if (!this.activeDoc || entryIds.length === 0 || !groupName.trim()) return;
    const idSet = new Set(entryIds);
    const moviesToGroup: MovieItem[] = [];
    let insertIndex = -1;

    this.activeDoc.entries = this.activeDoc.entries.filter((entry, idx) => {
      if (entry.type === 'movie' && idSet.has(entry.id)) {
        if (insertIndex === -1) insertIndex = idx;
        moviesToGroup.push(entry.movie);
        return false;
      }
      return true;
    });

    if (moviesToGroup.length === 0) return;

    const newGroup = {
      type: 'group' as const,
      id: crypto.randomUUID(),
      name: groupName.trim(),
      movies: moviesToGroup,
    };

    this.activeDoc.entries.splice(insertIndex === -1 ? this.activeDoc.entries.length : insertIndex, 0, newGroup);
    await this.persist();
  }

  /** Move an existing standalone movie into an existing group */
  async moveMovieToGroup(standaloneEntryId: string, targetGroupId: string) {
    if (!this.activeDoc) return;
    const movieIdx = this.activeDoc.entries.findIndex((e) => e.type === 'movie' && e.id === standaloneEntryId);
    const group = this.activeDoc.entries.find((e) => e.type === 'group' && e.id === targetGroupId);
    if (movieIdx === -1 || !group || group.type !== 'group') return;

    const [removed] = this.activeDoc.entries.splice(movieIdx, 1);
    if (removed.type === 'movie') {
      group.movies.push(removed.movie);
      await this.persist();
    }
  }

  /** Pull a movie back out of a group as a standalone entry */
  async ungroupMovie(groupId: string, tmdbId: number) {
    if (!this.activeDoc) return;
    const groupIdx = this.activeDoc.entries.findIndex((e) => e.type === 'group' && e.id === groupId);
    const group = this.activeDoc.entries[groupIdx];
    if (!group || group.type !== 'group') return;

    const mIdx = group.movies.findIndex((m) => m.tmdbId === tmdbId);
    if (mIdx === -1) return;

    const [movie] = group.movies.splice(mIdx, 1);
    this.activeDoc.entries.splice(groupIdx + 1, 0, {
      type: 'movie',
      id: crypto.randomUUID(),
      movie,
    });

    // Clean up empty group if last movie was removed
    if (group.movies.length === 0) {
      this.activeDoc.entries.splice(groupIdx, 1);
    }
    await this.persist();
  }

  async toggleWatched(entryId: string, tmdbId: number) {
    if (!this.activeDoc || !this.activeMeta?.canEdit) return;
    const entry = this.activeDoc.entries.find((e) => e.id === entryId);
    if (!entry) return;

    const target = entry.type === 'movie' ? entry.movie : entry.movies.find((m) => m.tmdbId === tmdbId);

    if (target) {
      target.watched = !target.watched;
      target.watchedAt = target.watched ? new Date().toISOString() : undefined;
      await this.persist();
    }
  }

  async reorderInGroup(groupId: string, fromIndex: number, direction: -1 | 1) {
    if (!this.activeDoc) return;
    const entry = this.activeDoc.entries.find((e) => e.type === 'group' && e.id === groupId);
    if (!entry || entry.type !== 'group') return;

    const toIndex = fromIndex + direction;
    if (toIndex < 0 || toIndex >= entry.movies.length) return;

    const [moved] = entry.movies.splice(fromIndex, 1);
    entry.movies.splice(toIndex, 0, moved);
    await this.persist();
  }

  pickRandom() {
    if (this.randomPool.length === 0) {
      this.lastPick = null;
      return;
    }
    const idx = Math.floor(Math.random() * this.randomPool.length);
    this.lastPick = this.randomPool[idx];
  }
}

export const store = new MovieStore();
