// Countdown for the Christmas Game Show.
// The tablet drives it, every screen follows the same Firestore document:
// { duration (s), left (ms when started or paused), running, visible, run, rev, startedAt }.
// run counts the starts: showing or hiding the chrono never restarts it.
(function(root){
  var PRESETS = [5, 10, 15, 30, 45, 60, 90];
  var MAX = 60 * 60;          // one hour is plenty for a party game
  var LOW = 5000;             // the last five seconds turn red

  // "45", "45s", "1:30", "2m" or "1,5 min" become seconds; anything else is 0.
  function parse(text){
    var t = String(text == null ? '' : text).toLowerCase().replace(/\s+/g, '').replace(',', '.');
    var m, s = 0;
    if((m = t.match(/^(\d+):([0-5]\d)$/))) s = Number(m[1]) * 60 + Number(m[2]);
    else if((m = t.match(/^(\d+(?:\.\d+)?)(?:m|min)$/))) s = Math.round(Number(m[1]) * 60);
    else if((m = t.match(/^(\d+)(?:s|sec)?$/))) s = Number(m[1]);
    return s > 0 && s <= MAX ? s : 0;
  }

  // Shown as 0:45 or 1:30, rounded up so 0:00 only appears at the very end.
  function format(ms){
    var s = Math.ceil(Math.max(0, ms) / 1000);
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }

  function normalize(d){
    d = d || {};
    var duration = Number(d.duration);
    if(!(duration > 0 && duration <= MAX)) duration = 30;
    var left = Number(d.left);
    if(!(left >= 0)) left = duration * 1000;
    return {
      duration: duration,
      left: Math.min(left, duration * 1000),
      running: d.running === true,
      visible: d.visible === true,
      run: Number(d.run) || 0,
      rev: Number(d.rev) || 0,
      startedAt: d.startedAt || null
    };
  }

  function next(s, changes){ return Object.assign({}, s, changes, { rev: s.rev + 1 }); }

  // Starting also shows the chrono on the screens: that is almost always wanted.
  function start(s){ return next(s, { running: true, visible: true, left: s.left > 0 ? s.left : s.duration * 1000, run: s.run + 1, startedAt: 'now' }); }
  function pause(s, left){ return next(s, { running: false, left: Math.max(0, Math.round(left)) }); }
  function reset(s){ return next(s, { running: false, left: s.duration * 1000 }); }
  function setDuration(s, seconds){ return next(s, { running: false, duration: seconds, left: seconds * 1000 }); }
  function setVisible(s, on){ return next(s, { visible: !!on }); }

  // Time left, counted from the moment this device saw the chrono start.
  function leftAt(s, anchor, now){ return s.running ? Math.max(0, s.left - (now - anchor)) : s.left; }

  function view(s, left){
    return {
      text: format(left),
      share: s.duration ? left / (s.duration * 1000) : 0,
      low: left <= LOW && left < s.duration * 1000,
      done: left === 0,
      running: s.running && left > 0,
      visible: s.visible,
      started: left < s.duration * 1000
    };
  }

  var api = { PRESETS: PRESETS, parse: parse, format: format, normalize: normalize, start: start, pause: pause,
    reset: reset, setDuration: setDuration, setVisible: setVisible, leftAt: leftAt, view: view };

  if(typeof module !== 'undefined' && module.exports){ module.exports = api; return; }

  // ---------------------------------------------------------------------
  // Browser part: follow the shared document and ring at the end.
  // ---------------------------------------------------------------------
  var audio = null;
  api.unlock = function(){
    var A = window.AudioContext || window.webkitAudioContext;
    if(!A) return;
    audio = audio || new A();
    audio.resume();
  };

  // A soft bell chord, made on the spot: no sound file to load.
  function ring(){
    if(!audio || audio.state !== 'running') return;
    [[523, 0], [659, .12], [784, .24], [1047, .36], [1047, 1.1], [1319, 1.1]].forEach(function(p){
      var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + p[1];
      o.type = 'sine';
      o.frequency.setValueAtTime(p[0], t);
      g.gain.setValueAtTime(.0001, t);
      g.gain.exponentialRampToValueAtTime(.25, t + .02);
      g.gain.exponentialRampToValueAtTime(.0001, t + 1.8);
      o.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + 1.9);
    });
  }

  // Calls onTick(view, state) several times a second. With ring: true the
  // end bell plays once per countdown, even with two chrono pages open here.
  api.follow = function(ref, onTick, options){
    var ringHere = options && options.ring;
    var state = normalize({}), anchor = Date.now(), first = true, armed = false;

    ref.onSnapshot(function(snap){
      var d = normalize(snap.exists ? snap.data({ serverTimestamps: 'estimate' }) : {});
      if(first || d.run !== state.run || d.running !== state.running){
        // A start or a pause seen live counts from now. Opened while it runs: trust the server clock.
        var live = !first || snap.metadata.hasPendingWrites;
        anchor = d.running && !live && d.startedAt && d.startedAt.toMillis ? d.startedAt.toMillis() : Date.now();
        armed = d.running && leftAt(d, anchor, Date.now()) > 0;
      }
      first = false;
      state = d;
      tick();
    }, function(){ /* the page keeps the last known time */ });

    function tick(){
      var left = leftAt(state, anchor, Date.now());
      if(armed && left === 0){
        armed = false;
        if(ringHere && localStorage.getItem('cp2_chrono_rang') !== String(state.run)){
          localStorage.setItem('cp2_chrono_rang', String(state.run));
          ring();
        }
      }
      onTick(view(state, left), state);
    }
    setInterval(tick, 200);

    return {
      state: function(){ return state; },
      left: function(){ return leftAt(state, anchor, Date.now()); }
    };
  };

  api.save = function(ref, s){
    var data = Object.assign({}, s);
    if(data.startedAt === 'now') data.startedAt = firebase.firestore.FieldValue.serverTimestamp();
    return ref.set(data);
  };

  root.Chrono = api;
})(this);
