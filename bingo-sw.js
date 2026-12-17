// Keeps the bingo usable without a connection once it has been opened online.
// Registered for bingo.html only: the rest of the site is not affected.
var CACHE = 'bingo-v2';
var CORE = ['bingo.html', 'bingo.js', 'bingo-engine.js', 'game-show.js', 'firebase-config.js',
  'images/bingo/stage.webp', 'images/bingo/logo.webp', 'images/bingo/cage.webp'];

self.importScripts('bingo-engine.js');
CORE = CORE.concat(self.Bingo.SYMBOLS.map(function(s){ return 'images/bingo/' + s.id + '.webp'; }));

var LIBRARIES = ['app', 'auth', 'firestore'].map(function(n){
  return new Request('https://www.gstatic.com/firebasejs/10.14.1/firebase-' + n + '-compat.js', { mode: 'no-cors' });
});

self.addEventListener('install', function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ 
    return Promise.all([c.addAll(CORE)].concat(LIBRARIES.map(function(r){
      return fetch(r).then(function(res){ return c.put(r, res); });
    })));
  }).then(function(){ return self.skipWaiting(); }));
});

self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.filter(function(k){ return k.indexOf('bingo-') === 0 && k !== CACHE; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});

self.addEventListener('fetch', function(e){
  var url = new URL(e.request.url);
  var own = url.origin === self.location.origin;
  var library = /^(www\.gstatic\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(url.hostname);
  if(e.request.method !== 'GET' || !(own || library)) return;

  function store(res){
    if(res.ok || res.type === 'opaque'){
      var copy = res.clone();
      e.waitUntil(caches.open(CACHE).then(function(c){ return c.put(e.request, copy); }));
    }
    return res;
  }
  function cached(){ return caches.match(e.request, { ignoreSearch: own }); }

  // Pictures, fonts and libraries never change: cache first. Pages and code:
  // network first, so an update is seen at once, then the saved copy.
  if(library || /\.webp$/.test(url.pathname)){
    e.respondWith(cached().then(function(hit){ return hit || fetch(e.request).then(store); }));
  } else {
    e.respondWith(fetch(e.request).then(store).catch(cached));
  }
});
