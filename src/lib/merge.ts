import type { ListEntry, MovieItem, MovieListDocument } from './types';

function indexWatchedState(doc: MovieListDocument): Map<number, { watched: boolean; watchedAt?: string }> {
  const map = new Map<number, { watched: boolean; watchedAt?: string }>();
  for (const entry of doc.entries) {
    if (entry.type === 'movie') {
      map.set(entry.movie.tmdbId, {
        watched: entry.movie.watched,
        watchedAt: entry.movie.watchedAt,
      });
    } else {
      for (const m of entry.movies) {
        map.set(m.tmdbId, { watched: m.watched, watchedAt: m.watchedAt });
      }
    }
  }
  return map;
}

function collectTmdbIds(doc: MovieListDocument): Set<number> {
  const ids = new Set<number>();
  for (const entry of doc.entries) {
    if (entry.type === 'movie') ids.add(entry.movie.tmdbId);
    else entry.movies.forEach((m) => ids.add(m.tmdbId));
  }
  return ids;
}

function mergeMovieWatched(
  movie: MovieItem,
  baseWatched: Map<number, { watched: boolean; watchedAt?: string }>,
  remoteWatched: Map<number, { watched: boolean; watchedAt?: string }>,
): MovieItem {
  const base = baseWatched.get(movie.tmdbId);
  const remote = remoteWatched.get(movie.tmdbId);

  // If local user didn't change this movie's watched state, adopt remote's change
  const localChanged = base ? movie.watched !== base.watched : true;
  if (!localChanged && remote && base && remote.watched !== base.watched) {
    return { ...movie, watched: remote.watched, watchedAt: remote.watchedAt };
  }
  return movie;
}

export function mergeMovieLists(base: MovieListDocument, local: MovieListDocument, remote: MovieListDocument): MovieListDocument {
  const baseWatched = indexWatchedState(base);
  const remoteWatched = indexWatchedState(remote);
  const baseEntryIds = new Set(base.entries.map((e) => e.id));
  const localEntryIds = new Set(local.entries.map((e) => e.id));
  const localTmdbIds = collectTmdbIds(local);

  // 1. Start from local entries (preserving local grouping/reordering) and fold in remote watched flips
  const mergedEntries: ListEntry[] = local.entries.map((entry) => {
    if (entry.type === 'movie') {
      return {
        ...entry,
        movie: mergeMovieWatched(entry.movie, baseWatched, remoteWatched),
      };
    }
    return {
      ...entry,
      movies: entry.movies.map((m) => mergeMovieWatched(m, baseWatched, remoteWatched)),
    };
  });

  // 2. Append brand-new entries added remotely since `base` (avoiding duplicates)
  for (const remoteEntry of remote.entries) {
    if (baseEntryIds.has(remoteEntry.id) || localEntryIds.has(remoteEntry.id)) {
      continue;
    }

    if (remoteEntry.type === 'movie') {
      if (!localTmdbIds.has(remoteEntry.movie.tmdbId)) {
        mergedEntries.push(remoteEntry);
        localTmdbIds.add(remoteEntry.movie.tmdbId);
      }
    } else {
      const freshMovies = remoteEntry.movies.filter((m) => !localTmdbIds.has(m.tmdbId));
      if (freshMovies.length > 0) {
        mergedEntries.push({ ...remoteEntry, movies: freshMovies });
        freshMovies.forEach((m) => localTmdbIds.add(m.tmdbId));
      }
    }
  }

  return {
    ...local,
    updatedAt: new Date().toISOString(),
    entries: mergedEntries,
  };
}
