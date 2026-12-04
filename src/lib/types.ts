export interface MovieItem {
  tmdbId: number;
  title: string;
  year: string;
  posterPath: string | null;
  watched: boolean;
  watchedAt?: string;
}

export interface StandaloneEntry {
  type: 'movie';
  id: string;
  movie: MovieItem;
}

export interface GroupEntry {
  type: 'group';
  id: string;
  name: string; // e.g., "Home Alone Series"
  movies: MovieItem[]; // Ordered watch sequence
}

export type ListEntry = StandaloneEntry | GroupEntry;

export interface MovieListDocument {
  schemaVersion: 1;
  name: string;
  updatedAt: string;
  entries: ListEntry[];
}

export interface DriveListMeta {
  fileId: string;
  name: string;
  canEdit: boolean;
  isShared?: boolean;
  version?: string;
}

export type RandomPick =
  | { entryId: string; type: 'movie'; movie: MovieItem }
  | {
      entryId: string;
      type: 'group';
      groupName: string;
      movie: MovieItem;
      position: number;
      total: number;
    };
