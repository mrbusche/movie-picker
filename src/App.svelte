<script>
  import { onMount } from "svelte";
  import * as drive from "./drive.js";
  import { insertInReleaseOrder, pickNextMovie } from "./movies.js";

  const uid = () => crypto.randomUUID();
  const newList = (name) => ({ id: uid(), name, entries: [] });
  const stored = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  };
  const savedLists = stored("aftercredits-lists", []);
  const initialLists = Array.isArray(savedLists) && savedLists.length ? savedLists : [newList("My watchlist")];
  let lists = $state(initialLists);
  let activeId = $state(initialLists[0].id);
  let active = $derived(lists.find((list) => list.id === activeId) || lists[0]);
  let movies = $derived(active.entries.flatMap((entry) => entry.movies));
  let remaining = $derived(movies.filter((movie) => !movie.watched).length);
  let watched = $derived(movies.length - remaining);
  let query = $state("");
  let results = $state([]);
  let searchBusy = $state(false);
  let searched = $state(false);
  let view = $state("list");
  let settingsOpen = $state(false);
  let driveOpen = $state(false);
  let tmdbKey = $state(localStorage.getItem("aftercredits-tmdb") || import.meta.env.VITE_TMDB_API_KEY || "");
  let clientId = $state(localStorage.getItem("aftercredits-client") || import.meta.env.VITE_GOOGLE_CLIENT_ID || "");
  let token = $state("");
  let driveFiles = $state([]);
  let busy = $state(false);
  let message = $state("");
  let picked = $state(null);
  let groupTarget = $state("");
  let sharedId = $state(new URL(location.href).searchParams.get("list") || "");
  let shareUrl = $state("");

  $effect(() => { localStorage.setItem("aftercredits-lists", JSON.stringify(lists)); });

  onMount(() => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    document.head.appendChild(script);
    return () => script.remove();
  });

  function notice(text) {
    message = text;
    setTimeout(() => { if (message === text) message = ""; }, 5000);
  }

  function saveSettings() {
    localStorage.setItem("aftercredits-tmdb", tmdbKey.trim());
    localStorage.setItem("aftercredits-client", clientId.trim());
    settingsOpen = false;
    notice("Settings saved on this browser.");
  }

  async function search(event) {
    event.preventDefault();
    if (!query.trim()) return;
    if (!tmdbKey.trim()) { settingsOpen = true; notice("Add a TMDB API key to search for movies."); return; }
    searchBusy = true;
    searched = true;
    try {
      const params = new URLSearchParams({ api_key: tmdbKey.trim(), query: query.trim(), include_adult: "false" });
      const response = await fetch(`https://api.themoviedb.org/3/search/movie?${params}`);
      if (!response.ok) throw new Error("Movie search failed. Check your TMDB API key and try again.");
      const data = await response.json();
      results = data.results || [];
    } catch (error) { results = []; notice(error.message); }
    finally { searchBusy = false; }
  }

  function addMovie(movie) {
    if (movies.some((item) => item.tmdbId === movie.id)) { notice("This movie is already in this list."); return; }
    const item = { id: uid(), tmdbId: movie.id, title: movie.title, year: (movie.release_date || "").slice(0, 4), poster: movie.poster_path || "", watched: false };
    const target = active.entries.find((entry) => entry.id === groupTarget);
    if (target) insertInReleaseOrder(target.movies, item);
    else active.entries.push({ id: uid(), movies: [item] });
    notice(`${movie.title} added to ${active.name}.`);
  }

  function moveMovie(entry, index, direction) {
    const next = index + direction;
    if (next < 0 || next >= entry.movies.length) return;
    [entry.movies[index], entry.movies[next]] = [entry.movies[next], entry.movies[index]];
  }

  function removeMovie(entry, movie) {
    entry.movies = entry.movies.filter((item) => item.id !== movie.id);
    if (!entry.movies.length) active.entries = active.entries.filter((item) => item.id !== entry.id);
    if (picked?.id === movie.id) picked = null;
  }

  function moveToGroup(entry, movie, targetId) {
    if (!targetId) return;
    const target = active.entries.find((item) => item.id === targetId);
    if (targetId !== "new" && !target) return;
    entry.movies = entry.movies.filter((item) => item.id !== movie.id);
    if (!entry.movies.length) active.entries = active.entries.filter((item) => item.id !== entry.id);
    if (targetId === "new") active.entries.push({ id: uid(), movies: [movie] });
    else insertInReleaseOrder(target.movies, movie);
  }

  function pickMovie() {
    picked = pickNextMovie(active.entries);
    if (!picked) notice("Add an unwatched movie before picking.");
  }

  function createList() {
    const name = prompt("What would you like to call your list?");
    if (!name?.trim()) return;
    const list = newList(name.trim());
    lists.push(list);
    activeId = list.id;
    picked = null;
    shareUrl = "";
    view = "list";
  }

  function renameList() {
    const name = prompt("Rename this list", active.name);
    if (name?.trim()) active.name = name.trim();
  }

  function deleteList() {
    if (!confirm(`Remove “${active.name}” from this browser? Drive files are not deleted.`)) return;
    lists = lists.filter((list) => list.id !== activeId);
    if (!lists.length) lists = [newList("My watchlist")];
    activeId = lists[0].id;
    picked = null;
    shareUrl = "";
  }

  async function connect() {
    try {
      busy = true;
      token = await drive.signIn(clientId.trim());
      if (sharedId) await loadDriveFile(sharedId);
      else { driveFiles = await drive.listFiles(token); driveOpen = true; }
      notice("Connected to Google Drive.");
    } catch (error) { notice(error.message); }
    finally { busy = false; }
  }

  async function loadDriveFile(id) {
    const data = await drive.openFile(token, id);
    if (!data || data.version !== 1 || typeof data.name !== "string" || !Array.isArray(data.entries) ||
      new Set(data.entries.map((entry) => entry?.id)).size !== data.entries.length ||
      !data.entries.every((entry) => typeof entry?.id === "string" && Array.isArray(entry.movies) && entry.movies.length > 0 &&
        new Set(entry.movies.map((movie) => movie?.id)).size === entry.movies.length &&
        entry.movies.every((movie) => typeof movie?.id === "string" && typeof movie.title === "string" && typeof movie.watched === "boolean" &&
          (movie.year == null || typeof movie.year === "string") && (movie.poster == null || typeof movie.poster === "string")))) {
      throw new Error("This is not a valid Aftercredits list.");
    }
    const existing = lists.find((list) => list.driveId === id);
    if (existing && !confirm("Opening this Drive list replaces your local copy. Unsaved local changes will be lost. Continue?")) return;
    const list = { id: existing?.id || uid(), driveId: id, name: data.name, entries: data.entries };
    if (existing) lists = lists.map((item) => item.id === existing.id ? list : item);
    else lists.push(list);
    activeId = list.id;
    picked = null;
    shareUrl = "";
    sharedId = "";
    history.replaceState(null, "", location.pathname);
    driveOpen = false;
    view = "list";
  }

  async function openDrive(id) {
    try { busy = true; await loadDriveFile(id); }
    catch (error) { notice(error.message); }
    finally { busy = false; }
  }

  async function saveToDrive() {
    if (!token) { notice("Connect Google Drive first."); return; }
    try {
      busy = true;
      const list = active;
      list.driveId = await drive.saveFile(token, list);
      notice("List saved to Google Drive.");
    } catch (error) { notice(error.message); }
    finally { busy = false; }
  }

  async function share() {
    if (!token) { notice("Connect Google Drive first."); return; }
    if (!confirm("Anyone with the link will be able to view and edit this list in Google Drive. Continue?")) return;
    try {
      busy = true;
      const list = active;
      list.driveId = await drive.saveFile(token, list);
      await drive.shareFile(token, list.driveId);
      const url = new URL(location.href);
      url.search = "";
      url.searchParams.set("list", list.driveId);
      shareUrl = url.toString();
      try {
        await navigator.clipboard.writeText(shareUrl);
        notice("Share link copied. Anyone with it can edit this list.");
      } catch {
        notice("Share link ready. Copy it from the collection page.");
      }
    } catch (error) { notice(error.message); }
    finally { busy = false; }
  }
</script>

<svelte:head>
  <meta name="description" content="Make a little room for movie night. Collect, organize, and pick your next watch." />
</svelte:head>

<svg class="icon-sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <symbol id="spark" viewBox="0 0 24 24"><path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/></symbol>
  <symbol id="grid" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></symbol>
  <symbol id="search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></symbol>
  <symbol id="plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
  <symbol id="check" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></symbol>
  <symbol id="film" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4"/></symbol>
  <symbol id="cloud" viewBox="0 0 24 24"><path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9H7z"/></symbol>
  <symbol id="share" viewBox="0 0 24 24"><path d="M12 15V3m-4 4 4-4 4 4M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></symbol>
  <symbol id="settings" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></symbol>
</svg>

<div class="app-shell">
  <aside class="sidebar">
    <a class="brand" href={location.pathname} aria-label="Aftercredits home"><span class="brand-mark">a<span>.</span></span><span>aftercredits<small>FOR THE LOVE OF MOVIES</small></span></a>
    <div class="side-label">YOUR SPACE</div>
    <nav class="main-nav" aria-label="Main navigation">
      <button class:nav-active={view === "list"} onclick={() => view = "list"}><svg><use href="#grid"/></svg> My collection <span class="nav-count">{movies.length}</span></button>
      <button class:nav-active={view === "search"} onclick={() => view = "search"}><svg><use href="#search"/></svg> Discover movies</button>
    </nav>
    <div class="side-heading"><span>YOUR LISTS</span><button aria-label="Create list" onclick={createList}><svg><use href="#plus"/></svg></button></div>
    <div class="list-nav">
      {#each lists as list (list.id)}
        <button class:chosen={activeId === list.id} onclick={() => { activeId = list.id; picked = null; shareUrl = ""; view = "list"; }}><span class="list-dot"></span><span class="truncate">{list.name}</span><span class="list-count">{list.entries.reduce((n, entry) => n + entry.movies.length, 0)}</span></button>
      {/each}
    </div>
    <div class="sidebar-bottom">
      <div class="side-note"><span>✳</span><div><strong>Good movies, good company.</strong><p>Keep your favorites close and movie night closer.</p></div></div>
      <button class="settings-link" onclick={() => settingsOpen = true}><svg><use href="#settings"/></svg> Settings & API keys</button>
    </div>
  </aside>

  <main>
    <header class="topbar"><div><span class="breadcrumb">YOUR SPACE</span><span class="slash">/</span><span>{view === "search" ? "Discover" : active.name}</span></div><div class="top-actions"><button class="icon-button mobile-settings" aria-label="Settings" onclick={() => settingsOpen = true}><svg><use href="#settings"/></svg></button><button class="drive-button" onclick={token ? async () => { try { driveFiles = await drive.listFiles(token); driveOpen = true; } catch (error) { notice(error.message); } } : connect} disabled={busy}><svg><use href="#cloud"/></svg>{token ? "Google Drive" : "Connect Drive"}</button><span class="avatar">A</span></div></header>
    <div class="content">
      {#if sharedId}
        <div class="shared-banner">Someone shared a list with you. Connect Google Drive to open and edit it. <button onclick={connect} disabled={busy}>Connect & open →</button></div>
      {/if}
      {#if view === "list"}
        <div class="page-heading"><div><div class="eyebrow"><span></span> YOUR PERSONAL MOVIE CORNER</div><h1>Your next great<br/><em>watch awaits.</em></h1><p>All the movies you want to see, in one happy place.</p></div><div class="heading-stamp"><span>✳</span><small>LESS SCROLLING<br/>MORE WATCHING</small></div></div>
        <section class="hero">
          <div class="hero-copy"><div class="hero-kicker">✳ &nbsp; CAN'T DECIDE WHAT TO WATCH?</div><h2>Leave it to<br/><em>movie magic.</em></h2><p>Skip the endless scrolling. Let fate pick your next movie night.</p><button class="primary-button" onclick={pickMovie}><svg><use href="#spark"/></svg> Pick a movie for me <span>↗</span></button></div>
          <div class="hero-art" aria-hidden="true"><div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><div class="ticket ticket-back"></div><div class="ticket ticket-front"><span>ADMIT ONE</span><strong>movie<br/>night<span>✳</span></strong><small>GOOD FILMS. GOOD FEELINGS.</small></div><div class="art-star star-one">✳</div><div class="art-star star-two">✦</div><div class="art-caption">THE BEST PART IS<br/>PRESSING PLAY.</div></div>
        </section>
        <div class="collection-heading"><div><div class="eyebrow"><span></span> THE COLLECTION</div><h2>{active.name} <span>({movies.length})</span></h2><p>Your lineup for all the nights in.</p></div><div class="collection-actions"><button class="secondary-button" onclick={renameList}>Rename</button><button class="secondary-button" onclick={deleteList}>Delete</button><button class="secondary-button" onclick={saveToDrive} disabled={busy}>Save to Drive</button><button class="secondary-button" onclick={share} disabled={busy}><svg><use href="#share"/></svg> Share</button><button class="dark-button" onclick={() => view = "search"}><svg><use href="#plus"/></svg> Add movies</button></div></div>
        {#if shareUrl}<div class="shared-banner">Anyone with this link can edit the shared list. <input aria-label="Share link" value={shareUrl} readonly onclick={(event) => event.currentTarget.select()} /> <button onclick={() => shareUrl = ""}>Dismiss</button></div>{/if}
        <div class="stats-bar"><div><span class="stat-dot"></span><strong>{movies.length}</strong> movies in your list</div><div><span class="stat-dot green"></span><strong>{remaining}</strong> left to watch</div><div><span class="stat-dot orange"></span><strong>{watched}</strong> watched</div><span class="stats-note">A LITTLE LIST OF BIG STORIES ✳</span></div>
        {#if active.entries.length}
          <div class="movie-grid">
            {#each active.entries as entry (entry.id)}
              <article class="movie-card">
                <div class="poster-wrap">
                  {#if entry.movies[0].poster}<img src={`https://image.tmdb.org/t/p/w500${entry.movies[0].poster}`} alt="" />{:else}<div class="poster-placeholder"><svg><use href="#film"/></svg><span>NO POSTER<br/>NEEDED.</span></div>{/if}
                  {#if entry.movies.length > 1}<span class="poster-badge">{entry.movies.length} MOVIE COLLECTION</span>{/if}
                </div>
                <div class="card-body"><div class="card-overline">{entry.movies.length > 1 ? "THE COLLECTION" : "FEATURE FILM"} <span>✳</span></div>
                  {#each entry.movies as movie, index (movie.id)}
                    <div class="movie-row"><div class="movie-title"><strong class:watched={movie.watched}>{movie.title}</strong><small>{movie.year || "Year unknown"}{movie.watched ? " · Watched" : ""}</small></div><div class="movie-controls"><button class:checked={movie.watched} aria-label={movie.watched ? `Mark ${movie.title} unwatched` : `Mark ${movie.title} watched`} title={movie.watched ? "Mark unwatched" : "Mark watched"} onclick={() => movie.watched = !movie.watched}><svg><use href="#check"/></svg></button><button aria-label={`Remove ${movie.title}`} title="Remove" onclick={() => removeMovie(entry, movie)}>×</button></div></div>
                    {#if entry.movies.length > 1}<div class="reorder"><span>#{index + 1} in order</span><button disabled={index === 0} onclick={() => moveMovie(entry, index, -1)} aria-label={`Move ${movie.title} up`}>↑</button><button disabled={index === entry.movies.length - 1} onclick={() => moveMovie(entry, index, 1)} aria-label={`Move ${movie.title} down`}>↓</button></div>{/if}
                    {#if active.entries.length > 1 || entry.movies.length > 1}<select class="group-select" aria-label={`Move ${movie.title} to a group`} value="" onchange={(event) => moveToGroup(entry, movie, event.currentTarget.value)}><option value="">Move to group…</option>{#if entry.movies.length > 1}<option value="new">Separate entry</option>{/if}{#each active.entries.filter((item) => item.id !== entry.id) as target (target.id)}<option value={target.id}>{target.movies.map((item) => item.title).join(" / ")}</option>{/each}</select>{/if}
                  {/each}
                </div>
              </article>
            {/each}
            <button class="add-card" onclick={() => view = "search"}><span><svg><use href="#plus"/></svg></span><strong>Add another story</strong><small>There's always room for one more.</small></button>
          </div>
        {:else}
          <div class="empty-state"><div class="empty-icon"><svg><use href="#film"/></svg></div><div><h3>Every great list starts somewhere.</h3><p>Find a film you love (or one you've been meaning to watch) and add it here.</p><button class="text-button" onclick={() => view = "search"}>Discover movies <span>↗</span></button></div><span class="empty-doodle">✳</span></div>
        {/if}
      {:else}
        <div class="discover-heading"><div class="eyebrow"><span></span> FIND YOUR NEXT FAVORITE</div><h1>Let's find a <em>film.</em></h1><p>Search millions of movies and save the ones you don't want to forget.</p></div>
        <form class="search-form" onsubmit={search}><svg><use href="#search"/></svg><input bind:value={query} aria-label="Search movies" placeholder="Search for a movie..." /><button class="dark-button" disabled={searchBusy}>{searchBusy ? "Searching..." : "Search movies"} <span>↗</span></button></form>
        <div class="search-options"><div><strong>ADDING TO</strong><span>{active.name}</span></div><label>GROUP WITH <select bind:value={groupTarget}><option value="">Add as a new entry</option>{#each active.entries as entry (entry.id)}<option value={entry.id}>{entry.movies.map((movie) => movie.title).join(" / ")}</option>{/each}</select></label></div>
        <div class="results-heading"><h2>{searched ? "Search results" : "The search is on."}</h2><span>{searched ? `${results.length} RESULTS` : "POWERED BY TMDB"}</span></div>
        {#if results.length}
          <div class="results-grid">{#each results as movie (movie.id)}<article class="result-card"><div class="result-poster">{#if movie.poster_path}<img src={`https://image.tmdb.org/t/p/w342${movie.poster_path}`} alt="" />{:else}<div class="poster-placeholder"><svg><use href="#film"/></svg></div>{/if}</div><div class="result-info"><div><h3>{movie.title}</h3><p>{movie.release_date?.slice(0, 4) || "Year unknown"}</p></div><button aria-label={`Add ${movie.title}`} title="Add to list" onclick={() => addMovie(movie)} disabled={movies.some((item) => item.tmdbId === movie.id)}><svg><use href={movies.some((item) => item.tmdbId === movie.id) ? "#check" : "#plus"}/></svg></button></div></article>{/each}</div>
        {:else}<div class="search-empty"><span>✳</span><p>{searched ? "No movies found. Try another search." : "A whole world of stories is waiting. Search for a title to get started."}</p></div>{/if}
        <p class="tmdb-credit">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      {/if}
      <footer><span>MADE FOR MOVIE PEOPLE <b>✳</b></span><span>THE END IS JUST THE BEGINNING.</span></footer>
    </div>
  </main>
</div>

{#if message}<div class="toast" role="status">{message}</div>{/if}
{#if picked}
  <div class="modal-backdrop" role="presentation"><div class="modal pick-modal" role="dialog" aria-modal="true" aria-labelledby="pick-title"><button class="close" aria-label="Close" onclick={() => picked = null}>×</button><div class="eyebrow"><span></span> THE ENVELOPE, PLEASE</div><h2 id="pick-title">Tonight's the night<br/>for <em>{picked.title}.</em></h2><p>{picked.year || "A great movie"} · Your next pick is ready when you are.</p><div class="modal-actions"><button class="primary-button" onclick={() => { picked.watched = true; picked = null; }}> <svg><use href="#check"/></svg> Mark as watched</button><button class="secondary-button" onclick={pickMovie}>Pick again ↗</button></div></div></div>
{/if}
{#if settingsOpen}
  <div class="modal-backdrop" role="presentation"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title"><button class="close" aria-label="Close" onclick={() => settingsOpen = false}>×</button><div class="eyebrow"><span></span> MAKE YOURSELF AT HOME</div><h2 id="settings-title">A little <em>setup.</em></h2><p>Keys stay in this browser. You can also configure them at build time.</p><label>TMDB API key (v3)<input bind:value={tmdbKey} type="password" placeholder="Your TMDB API key" /></label><label>Google OAuth client ID<input bind:value={clientId} placeholder="Your Google client ID" /></label><p class="modal-hint">Google Drive access is optional. See the README for setup and sharing details.</p><button class="dark-button" onclick={saveSettings}>Save settings ↗</button></div></div>
{/if}
{#if driveOpen}
  <div class="modal-backdrop" role="presentation"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="drive-title"><button class="close" aria-label="Close" onclick={() => driveOpen = false}>×</button><div class="eyebrow"><span></span> YOUR CLOUD COLLECTION</div><h2 id="drive-title">Google <em>Drive.</em></h2><p>Open a saved list, or save your current list from the collection page. Opening a list replaces its local copy.</p><div class="drive-list">{#each driveFiles as file (file.id)}<button onclick={() => openDrive(file.id)} disabled={busy}><svg><use href="#film"/></svg><span>{file.name}</span>↗</button>{:else}<p>No saved lists yet. Save your current list to get started.</p>{/each}</div><p class="modal-hint">Changes are local until you choose “Save to Drive”. Open the latest copy before editing with others; the last save wins.</p><button class="secondary-button" onclick={() => { token = ""; driveOpen = false; }}>Disconnect</button></div></div>
{/if}
