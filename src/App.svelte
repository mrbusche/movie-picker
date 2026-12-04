<script lang="ts">
  import { onMount } from 'svelte';

  import { initGoogleAuth, requestSignIn, shareListFile } from './lib/drive';
  import { store } from './lib/store.svelte';
  import { searchMovies, posterUrl } from './lib/tmdb';
  import type { MovieItem } from './lib/types';

  let searchQuery = $state('');
  let searchResults = $state<MovieItem[]>([]);
  let newListName = $state('');
  let newGroupName = $state('');
  let targetGroupId = $state<string>('');
  let shareUrl = $state('');
  let selectedForGroup = $state<string[]>([]);
  let mergeGroupName = $state('');
  let authReady = $state(false);
  let authError = $state('');

  const groups = $derived(store.activeDoc?.entries.filter((e) => e.type === 'group') ?? []);

  onMount(() => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      try {
        initGoogleAuth(
          () => store.onAuthSuccess(),
          (message) => {
            authError = message;
          },
        );
        authReady = true;
      } catch (error) {
        authError = error instanceof Error ? error.message : 'Could not initialize Google sign-in.';
      }
    };
    script.onerror = () => {
      authError = 'Could not load Google sign-in. Check your connection or browser extensions.';
    };
    document.head.appendChild(script);
    return () => {
      script.remove();
    };
  });

  async function handleSearch() {
    searchResults = await searchMovies(searchQuery);
  }

  async function handleShare() {
    if (!store.activeMeta) return;
    shareUrl = await shareListFile(store.activeMeta.fileId, 'writer');
    await navigator.clipboard.writeText(shareUrl);
  }

  function toggleSelectForGroup(entryId: string) {
    if (selectedForGroup.includes(entryId)) {
      selectedForGroup = selectedForGroup.filter((id) => id !== entryId);
    } else {
      selectedForGroup = [...selectedForGroup, entryId];
    }
  }

  async function handleMergeSelected() {
    if (!mergeGroupName.trim() || selectedForGroup.length < 2) return;
    await store.mergeMoviesIntoNewGroup(selectedForGroup, mergeGroupName.trim());
    selectedForGroup = [];
    mergeGroupName = '';
  }
</script>

<main class="min-h-screen bg-slate-950 p-6 text-slate-100">
  <div class="mx-auto max-w-4xl space-y-6">
    <!-- Header -->
    <header class="flex items-center justify-between border-b border-slate-800 pb-4">
      <h1 class="text-2xl font-bold tracking-tight">Movie Tracker</h1>
      {#if !store.signedIn}
        <button
          onclick={() => {
            authError = '';
            requestSignIn();
          }}
          disabled={!authReady}
          class="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 font-medium hover:bg-indigo-500 disabled:opacity-50"
        >
          Sign in with Google
        </button>
      {:else}
        <span class="text-sm text-slate-400">
          {#if store.syncStatus === 'syncing'}
            Syncing to Drive...
          {:else if store.syncStatus === 'merged'}
            <span class="text-emerald-400">Merged friend's updates & synced</span>
          {:else}
            Synced to Google Drive
          {/if}
        </span>
      {/if}
    </header>

    {#if authError}
      <p role="alert" class="text-red-400">{authError}</p>
    {/if}

    {#if store.signedIn}
      <!-- List Switcher & Creator -->
      <section class="flex flex-wrap items-center gap-3">
        <select
          class="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"
          value={store.activeMeta?.fileId ?? ''}
          onchange={(e) => store.selectList(e.currentTarget.value)}
        >
          {#each store.lists as list}
            <option value={list.fileId}>{list.name}</option>
          {/each}
        </select>

        <form
          class="flex gap-2"
          onsubmit={(e) => {
            e.preventDefault();
            if (newListName.trim()) {
              store.createList(newListName.trim());
              newListName = '';
            }
          }}
        >
          <input
            bind:value={newListName}
            placeholder="New list name..."
            class="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
          />
          <button class="cursor-pointer rounded-lg bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700"> + Create List </button>
        </form>

        {#if store.activeMeta?.canEdit}
          <button
            onclick={handleShare}
            class="ml-auto cursor-pointer rounded-lg bg-emerald-700 px-3 py-2 text-sm font-medium hover:bg-emerald-600"
          >
            Share List Link
          </button>
        {/if}
      </section>

      {#if shareUrl}
        <div class="flex items-center justify-between rounded-lg border border-emerald-800 bg-emerald-950/60 p-3 text-sm">
          <span class="truncate">Copied share link: {shareUrl}</span>
          <button onclick={() => (shareUrl = '')} class="ml-4 cursor-pointer text-slate-400 hover:text-white"> Dismiss </button>
        </div>
      {/if}

      {#if store.activeDoc}
        <!-- Random Picker Card -->
        <section class="flex flex-col items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900 p-5 sm:flex-row">
          <div>
            <p class="text-sm text-slate-400">
              {store.randomPool.length} eligible {store.randomPool.length === 1 ? 'entry' : 'entries'} in pool
            </p>
            {#if store.lastPick}
              <h2 class="mt-1 text-xl font-bold text-indigo-400">
                {store.lastPick.movie.title} ({store.lastPick.movie.year})
              </h2>
              {#if store.lastPick.type === 'group'}
                <p class="text-xs text-slate-400">
                  From group "{store.lastPick.groupName}" — Movie {store.lastPick.position} of {store.lastPick.total}
                </p>
              {/if}
            {/if}
          </div>

          <div class="flex gap-2">
            <button
              onclick={() => store.pickRandom()}
              disabled={store.randomPool.length === 0}
              class="cursor-pointer rounded-lg bg-indigo-600 px-5 py-2.5 font-semibold hover:bg-indigo-500 disabled:opacity-40"
            >
              Pick Random Movie
            </button>

            {#if store.lastPick && store.activeMeta?.canEdit}
              <button
                onclick={async () => {
                  if (!store.lastPick) return;
                  await store.toggleWatched(store.lastPick.entryId, store.lastPick.movie.tmdbId);
                  store.lastPick = null;
                }}
                class="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2.5 font-medium hover:bg-emerald-500"
              >
                Mark Watched
              </button>
            {/if}
          </div>
        </section>

        <!-- Search & Group Controls (only if user has edit access) -->
        {#if store.activeMeta?.canEdit}
          <section class="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div class="flex flex-wrap gap-2">
              <form
                class="flex flex-1 gap-2"
                onsubmit={(e) => {
                  e.preventDefault();
                  handleSearch();
                }}
              >
                <input
                  bind:value={searchQuery}
                  placeholder="Search TMDB for a movie..."
                  class="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
                <button class="cursor-pointer rounded-lg bg-slate-800 px-4 py-2 text-sm hover:bg-slate-700"> Search </button>
              </form>

              <select bind:value={targetGroupId} class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
                <option value="">Add as standalone</option>
                {#each groups as g}
                  <option value={g.id}>Add to group: {g.name}</option>
                {/each}
              </select>
            </div>

            {#if searchResults.length > 0}
              <div class="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
                {#each searchResults as movie}
                  <div class="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950 p-2">
                    <div class="flex min-w-0 items-center gap-3">
                      {#if movie.posterPath}
                        <img src={posterUrl(movie.posterPath)} alt={movie.title} class="h-14 w-10 rounded object-cover" />
                      {/if}
                      <div class="truncate">
                        <p class="truncate text-sm font-medium">{movie.title}</p>
                        <p class="text-xs text-slate-400">{movie.year}</p>
                      </div>
                    </div>
                    <button
                      onclick={() => store.addMovie(movie, targetGroupId || undefined)}
                      class="shrink-0 cursor-pointer rounded bg-indigo-600 px-3 py-1 text-xs font-medium hover:bg-indigo-500"
                    >
                      + Add
                    </button>
                  </div>
                {/each}
              </div>
            {/if}

            <form
              class="flex gap-2 border-t border-slate-800 pt-2"
              onsubmit={(e) => {
                e.preventDefault();
                store.createGroup(newGroupName);
                newGroupName = '';
              }}
            >
              <input
                bind:value={newGroupName}
                placeholder="Create a franchise/group (e.g., Home Alone)..."
                class="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
              <button class="cursor-pointer rounded-lg bg-slate-800 px-4 py-2 text-sm hover:bg-slate-700"> + New Group </button>
            </form>
          </section>
        {/if}

        <!-- Floating Merge Bar (appears when 2+ standalone movies are selected) -->
        {#if selectedForGroup.length >= 2 && store.activeMeta?.canEdit}
          <form
            onsubmit={(e) => {
              e.preventDefault();
              handleMergeSelected();
            }}
            class="sticky top-4 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-indigo-500 bg-indigo-950/95 p-3 shadow-lg"
          >
            <span class="text-sm font-medium">
              Group {selectedForGroup.length} selected movies:
            </span>
            <input
              bind:value={mergeGroupName}
              placeholder="Group name (e.g., Home Alone)..."
              class="min-w-48 flex-1 rounded-lg border border-indigo-700 bg-slate-950 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              disabled={!mergeGroupName.trim()}
              class="cursor-pointer rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium hover:bg-indigo-500 disabled:opacity-40"
            >
              Merge into Group
            </button>
            <button type="button" onclick={() => (selectedForGroup = [])} class="cursor-pointer text-xs text-slate-400 hover:text-white">
              Cancel
            </button>
          </form>
        {/if}

        <!-- Active List Entries -->
        <section class="space-y-3">
          {#each store.activeDoc.entries as entry (entry.id)}
            {#if entry.type === 'movie'}
              <div
                class="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-slate-900 p-3 transition-colors"
                class:border-indigo-500={selectedForGroup.includes(entry.id)}
                class:border-slate-800={!selectedForGroup.includes(entry.id)}
              >
                <label class="flex cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={entry.movie.watched}
                    disabled={!store.activeMeta?.canEdit}
                    onchange={() => store.toggleWatched(entry.id, entry.movie.tmdbId)}
                    class="h-4 w-4 accent-indigo-500"
                  />
                  <span class:line-through={entry.movie.watched} class:text-slate-500={entry.movie.watched}>
                    {entry.movie.title} <span class="text-xs text-slate-400">({entry.movie.year})</span>
                  </span>
                </label>

                {#if store.activeMeta?.canEdit}
                  <div class="flex items-center gap-2">
                    <button
                      onclick={() => toggleSelectForGroup(entry.id)}
                      class="cursor-pointer rounded border px-2.5 py-1 text-xs"
                      class:bg-indigo-600={selectedForGroup.includes(entry.id)}
                      class:border-indigo-500={selectedForGroup.includes(entry.id)}
                      class:bg-slate-800={!selectedForGroup.includes(entry.id)}
                      class:border-slate-700={!selectedForGroup.includes(entry.id)}
                    >
                      {selectedForGroup.includes(entry.id) ? 'Selected' : 'Select to Group'}
                    </button>

                    {#if groups.length > 0}
                      <select
                        class="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-300"
                        value=""
                        onchange={(e) => {
                          const gId = e.currentTarget.value;
                          if (gId) store.moveMovieToGroup(entry.id, gId);
                          e.currentTarget.value = '';
                        }}
                      >
                        <option value="" disabled>Move to group...</option>
                        {#each groups as g}
                          <option value={g.id}>{g.name}</option>
                        {/each}
                      </select>
                    {/if}
                  </div>
                {/if}
              </div>
            {:else}
              <div class="space-y-2 rounded-lg border border-indigo-900/60 bg-slate-900 p-4">
                <div class="flex items-center justify-between">
                  <h3 class="font-semibold text-indigo-300">{entry.name}</h3>
                  <span class="text-xs text-slate-400">
                    {entry.movies.filter((m) => m.watched).length}/{entry.movies.length} watched · Counts as 1 pick
                  </span>
                </div>

                <ul class="space-y-1.5 pl-2">
                  {#each entry.movies as movie, idx (movie.tmdbId)}
                    <li class="flex items-center justify-between gap-2 border-b border-slate-800/60 py-1 last:border-0">
                      <label class="flex cursor-pointer items-center gap-3">
                        <span class="w-4 text-xs text-slate-500">{idx + 1}.</span>
                        <input
                          type="checkbox"
                          checked={movie.watched}
                          disabled={!store.activeMeta?.canEdit}
                          onchange={() => store.toggleWatched(entry.id, movie.tmdbId)}
                          class="h-4 w-4 accent-indigo-500"
                        />
                        <span class:line-through={movie.watched} class:text-slate-500={movie.watched}>
                          {movie.title} <span class="text-xs text-slate-400">({movie.year})</span>
                        </span>
                      </label>

                      {#if store.activeMeta?.canEdit}
                        <div class="flex gap-1">
                          <button
                            onclick={() => store.reorderInGroup(entry.id, idx, -1)}
                            disabled={idx === 0}
                            class="cursor-pointer rounded bg-slate-800 px-2 py-0.5 text-xs hover:bg-slate-700 disabled:opacity-30"
                          >
                            Up
                          </button>
                          <button
                            onclick={() => store.reorderInGroup(entry.id, idx, 1)}
                            disabled={idx === entry.movies.length - 1}
                            class="cursor-pointer rounded bg-slate-800 px-2 py-0.5 text-xs hover:bg-slate-700 disabled:opacity-30"
                          >
                            Down
                          </button>
                          <button
                            onclick={() => store.ungroupMovie(entry.id, movie.tmdbId)}
                            class="cursor-pointer rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-400 hover:bg-rose-900/80 hover:text-rose-200"
                            title="Move back to standalone"
                          >
                            Ungroup
                          </button>
                        </div>
                      {/if}
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
          {/each}
        </section>
      {/if}
    {/if}
  </div>
</main>
