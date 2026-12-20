/*

Fits of the Trajectories window (z(t), |v|(t) and x–y).

Each graph holds a LIST of fits (« + fit » adds one, × removes it), all drawn at once so they
can be compared: e.g. an exponential on curve 1 and another on curve 3, or a linear and a
polynomial on the same curve. Each fit has its own:
  - model        mean (y = c, the former ⟨z⟩ line), linear, polynomial (degree 2 to 6),
                 exponential y = a·exp(b·(x − x0)) + c (x0 = first fitted point);
  - curve(s)     all the tracked ones, those of one color, or a single curve (single curves
                 are offered while at most FIT_MAX_SINGLE are tracked);
  - points       all  -> one fit per chosen curve, over the DISPLAYED window (zoom on a
                         stretch to fit it alone; the whole curve on x–y);
                 picked -> ONE fit through points clicked on the chosen curve(s) (« pick »
                         mode: a click takes the nearest sample, a click on a picked point
                         removes it). Picks are cleared with the trajectories (reset) and on
                         scene load, since the samples they point to are gone.
Fits are told apart by their dash pattern (fit #1, #2...), the curve by its color. A table
under the graph lists every fit drawn: pattern, number, curve, formula, R². Hovering a fit
line gives the same. « fit only » (per graph) hides the curves and keeps the fits.

x is the simulation time (a.u.) on z(t) and |v|(t), and x itself on the x–y graph (y as a
function of x). Least squares in the browser; the curves are decimated to at most
FIT_MAX_PTS points, and a fit is recomputed at most every FIT_REFRESH_MS per curve, since
draw_trajectories runs on every frame.

Saved with the scene: traj_fit[view] = { only, fits:[{ type, deg, curve, scope }] }. The
older one-fit form { type, deg, scope, curve, only } is converted on the fly.

*/

var FIT_MAX_PTS = 2000
var FIT_REFRESH_MS = 400
var FIT_MAX_DEG = 6
var FIT_MAX_SINGLE = 30                      // beyond, the curve selector only offers colors
var FIT_TABLE_ROWS = 8                       // per fit, in the table under the graph
var FIT_DASH = [[5,3], [10,3], [2,3], [10,3,2,3], [6,2,1,2,1,2]]   // fit #1, #2, ... (cycled)
var FIT_VIEWS = ['xy', 'z', 'v']
var traj_fits = { xy:[], z:[], v:[] }        // fits of the last drawing -> hover + table
var _fit_cache = {}                          // object name + graph + fit index -> { at, sig, n, fit }
var traj_picks = { xy:[], z:[], v:[] }       // per graph, per fit: [{ obj, k, x, y, color }]
var traj_pick_fit = { xy:[], z:[], v:[] }    // per graph, per fit: the fit through the picks
var traj_pick_on = { xy:-1, z:-1, v:-1 }     // index of the fit whose « pick » is armed, or -1

function _fit_entry(e, dflt){                // one fit's settings, whatever was saved
      if (!e || typeof e !== 'object'){ e = {} }
      if (['none', 'mean', 'linear', 'poly', 'exp'].indexOf(e.type) < 0){ e.type = dflt || 'linear' }
      e.deg = Math.max(2, Math.min(FIT_MAX_DEG, Math.round(e.deg) || 2))
      if (e.scope !== 'picked'){ e.scope = 'all' }
      if (typeof e.curve !== 'string' || !e.curve){ e.curve = 'all' }   // 'all' | 'c:<css color>' | 'o:<object name>'
      delete e.only                          // graph-level, left over by the older one-fit form
      return e
}

function traj_fit_view(view){                // settings of one graph: { only, fits:[...] }
      if (typeof traj_fit !== 'object' || !traj_fit){ traj_fit = {} }
      var c = traj_fit[view]
      if (c && typeof c === 'object' && !Array.isArray(c.fits)){      // older one-fit form
            c = { only:!!c.only, fits:(c.type && c.type !== 'none') ? [_fit_entry(c)] : [] }
      }
      if (!c || typeof c !== 'object'){ c = { only:false, fits:(view === 'z') ? [_fit_entry({ type:'mean' })] : [] } }
      c.only = !!c.only
      c.fits = c.fits.map(function(e){ return _fit_entry(e) })
      traj_fit[view] = c
      var n = c.fits.length                  // runtime arrays follow the list
      while (traj_picks[view].length < n){ traj_picks[view].push([]); traj_pick_fit[view].push(null) }
      if (traj_picks[view].length > n){ traj_picks[view].length = n; traj_pick_fit[view].length = n }
      if (traj_pick_on[view] >= n){ traj_pick_on[view] = -1 }
      return c
}

function traj_fit_any(view){ return traj_fit_view(view).fits.some(function(e){ return e.type !== 'none' }) }
function traj_fit_hide_curves(view){ return traj_fit_view(view).only && traj_fit_any(view) }

function traj_fit_target(e, obj){            // does fit e apply to this curve?
      var sel = e.curve
      if (sel === 'all'){ return true }
      if (sel.indexOf('c:') === 0){ return traj_color(obj) === sel.slice(2) }
      if (sel.indexOf('o:') === 0){ return obj.name === sel.slice(2) }
      return true
}

function traj_pick_armed(view){
      var i = traj_pick_on[view], c = traj_fit_view(view)
      return (i >= 0 && c.fits[i] && c.fits[i].scope === 'picked' && c.fits[i].type !== 'none') ? i : -1
}

function _curve_label(obj){                  // « curve k » = rank among the tracked curves
      var t = tracked_objects(), k = t.indexOf(obj)
      return (k >= 0 ? 'curve ' + (k+1) : 'curve') + ', m ' + fmt_energy(obj.mass)
}

function _dash_svg(i, col){
      return '<svg width="24" height="8" style="vertical-align:middle; flex:none"><line x1="0" y1="4" x2="24" y2="4" stroke="' + col
           + '" stroke-width="2" stroke-dasharray="' + FIT_DASH[i % FIT_DASH.length].join(',') + '"/></svg>'
}

//------------------------------------------------------------------ least squares

function _solve(A, b){                       // Gauss with partial pivoting; null if singular
      var n = b.length
      for (var i=0;i<n;i++){
            var p = i
            for (var r=i+1;r<n;r++){ if (Math.abs(A[r][i]) > Math.abs(A[p][i])){ p = r } }
            if (Math.abs(A[p][i]) < 1e-12){ return null }
            var t = A[i]; A[i] = A[p]; A[p] = t; var tb = b[i]; b[i] = b[p]; b[p] = tb
            for (var r=i+1;r<n;r++){
                  var f = A[r][i]/A[i][i]
                  for (var c=i;c<n;c++){ A[r][c] -= f*A[i][c] }
                  b[r] -= f*b[i]
            }
      }
      var x = new Array(n)
      for (var i=n-1;i>=0;i--){
            var s = b[i]
            for (var c=i+1;c<n;c++){ s -= A[i][c]*x[c] }
            x[i] = s/A[i][i]
      }
      return x
}

function _r2(xs, ys, f){
      var m = 0; for (var i=0;i<ys.length;i++){ m += ys[i] } m /= ys.length
      var ss = 0, st = 0
      for (var i=0;i<ys.length;i++){ var e = ys[i] - fit_eval(f, xs[i]); ss += e*e; st += (ys[i]-m)*(ys[i]-m) }
      return st > 0 ? 1 - ss/st : 1
}

function fit_poly(xs, ys, deg){

      /*
      Polynomial least squares. Solved on u = (x − m)/s, centred and scaled, otherwise the
      normal equations are hopeless as soon as x reaches a few thousand (t⁶ ~ 10²⁰); the
      coefficients are then expanded back in powers of x, which is what one wants to read.
      */

      var n = xs.length; if (deg > n-1){ return null }
      var m = 0; for (var i=0;i<n;i++){ m += xs[i] } m /= n
      var s = 0; for (var i=0;i<n;i++){ s = Math.max(s, Math.abs(xs[i]-m)) } s = s || 1
      var N = deg + 1, A = [], b = []
      for (var r=0;r<N;r++){ A.push(new Array(N).fill(0)); b.push(0) }
      var pw = new Array(2*deg+1)
      for (var i=0;i<n;i++){
            var u = (xs[i]-m)/s; pw[0] = 1
            for (var k=1;k<=2*deg;k++){ pw[k] = pw[k-1]*u }
            for (var r=0;r<N;r++){ b[r] += pw[r]*ys[i]; for (var c=0;c<N;c++){ A[r][c] += pw[r+c] } }
      }
      var q = _solve(A, b); if (!q){ return null }
      // p(x) = Σ q_k ((x − m)/s)^k  ->  Σ c_j x^j   (binomial expansion)
      var c = new Array(N).fill(0)
      for (var k=0;k<N;k++){
            var qk = q[k]/Math.pow(s, k), binom = 1
            for (var j=0;j<=k;j++){                  // C(k,j) x^j (−m)^(k−j)
                  c[j] += qk*binom*Math.pow(-m, k-j)
                  binom = binom*(k-j)/(j+1)
            }
      }
      var f = { kind:'poly', c:c }
      f.r2 = _r2(xs, ys, f)
      return f
}

function fit_exp(xs, ys){

      /*
      y = a·exp(b·(x − x0)) + c. For a given b the model is linear in (a, c): two-parameter
      least squares. The residual is then minimised over b alone, first on a coarse grid of
      rates (in units of the fitted span, decays as well as growths), then by golden section
      around the best one.
      */

      var n = xs.length; if (n < 3){ return null }
      var x0 = Infinity, x1 = -Infinity
      for (var i=0;i<n;i++){ if (xs[i] < x0){ x0 = xs[i] } if (xs[i] > x1){ x1 = xs[i] } }
      var span = (x1 - x0) || 1
      function ac(b){                          // best (a, c) for this b, and the residual
            var s11=0, s1=0, sy1=0, sy=0
            for (var i=0;i<n;i++){ var e = Math.exp(b*(xs[i]-x0)); s11 += e*e; s1 += e; sy1 += ys[i]*e; sy += ys[i] }
            var det = s11*n - s1*s1; if (!(Math.abs(det) > 1e-12)){ return null }
            var a = (sy1*n - s1*sy)/det, c = (s11*sy - s1*sy1)/det, ss = 0
            for (var i=0;i<n;i++){ var r = ys[i] - (a*Math.exp(b*(xs[i]-x0)) + c); ss += r*r }
            return { a:a, c:c, ss:ss }
      }
      var best = null, bb = 0, K = 30, RATIO = Math.pow(300, 1/K)
      for (var g=-K; g<=K; g++){                // |rate| from 0.1/span to 30/span, both signs
            if (g === 0){ continue }
            var b = (g < 0 ? -1 : 1)*0.1*Math.pow(300, (Math.abs(g)-1)/(K-1))/span
            var r = ac(b); if (r && (!best || r.ss < best.ss)){ best = r; bb = b }
      }
      if (!best){ return null }
      // golden section between the neighbouring grid rates
      var lo = bb/RATIO, hi = bb*RATIO, gr = (Math.sqrt(5)-1)/2
      if (lo > hi){ var t = lo; lo = hi; hi = t }
      var c1 = hi - gr*(hi-lo), c2 = lo + gr*(hi-lo), f1 = ac(c1), f2 = ac(c2)
      for (var it=0; it<40 && f1 && f2; it++){
            if (f1.ss < f2.ss){ hi = c2; c2 = c1; f2 = f1; c1 = hi - gr*(hi-lo); f1 = ac(c1) }
            else { lo = c1; c1 = c2; f1 = f2; c2 = lo + gr*(hi-lo); f2 = ac(c2) }
      }
      var bm = (lo + hi)/2, rm = ac(bm)
      if (rm && rm.ss < best.ss){ best = rm; bb = bm }
      var f = { kind:'exp', a:best.a, b:bb, c:best.c, x0:x0 }
      f.r2 = _r2(xs, ys, f)
      return f
}

function fit_eval(f, x){
      if (f.kind === 'exp'){ return f.a*Math.exp(f.b*(x - f.x0)) + f.c }
      var y = 0; for (var j=f.c.length-1;j>=0;j--){ y = y*x + f.c[j] }
      return y
}

function fit_min_pts(type, deg){ return { mean:1, linear:2, poly:deg+1, exp:3 }[type] || 2 }

function fit_run(type, deg, xs, ys){
      if (xs.length < fit_min_pts(type, deg) || xs.length < 1){ return null }
      if (type === 'mean'){ return fit_poly(xs, ys, 0) }
      if (type === 'linear'){ return fit_poly(xs, ys, 1) }
      if (type === 'poly'){ return fit_poly(xs, ys, deg) }
      if (type === 'exp'){ return fit_exp(xs, ys) }
      return null
}

function _num(v){                               // compact number for the formulas
      if (!isFinite(v)){ return String(v) }
      var a = Math.abs(v)
      if (a !== 0 && (a >= 1e4 || a < 1e-3)){ return v.toExponential(3) }
      return String(+v.toPrecision(4))
}

function fit_formula(f, xn, yn){
      if (!f){ return '' }
      if (f.kind === 'exp'){
            var arg = (Math.abs(f.x0) < 1e-9) ? xn : '(' + xn + (f.x0 >= 0 ? ' − ' : ' + ') + _num(Math.abs(f.x0)) + ')'
            var s = yn + ' = ' + _num(f.a) + '·exp(' + _num(f.b) + '·' + arg + ') '
                  + (f.c < 0 ? '− ' : '+ ') + _num(Math.abs(f.c))
            if (f.b !== 0){ s += '  (' + (f.b < 0 ? 'τ' : 'growth time') + ' = ' + _num(1/Math.abs(f.b)) + ')' }
            return s
      }
      var s = ''
      for (var j=0;j<f.c.length;j++){
            var c = f.c[j]
            var term = _num(Math.abs(c)) + (j === 0 ? '' : '·' + xn + (j > 1 ? '<sup>' + j + '</sup>' : ''))
            s += (j === 0 ? (c < 0 ? '−' : '') : (c < 0 ? ' − ' : ' + ')) + term
      }
      return yn + ' = ' + s
}

//------------------------------------------------------------------ per curve, cached

function traj_fit_curve(obj, view, i, k0, k1){

      /*
      Fit #i of graph `view` on one tracked object, over the samples k0..k1 (the displayed
      window). Cached: recomputed only when the window or the settings change, or
      FIT_REFRESH_MS after the previous fit while the curve keeps growing.
      */

      var e = traj_fit_view(view).fits[i]
      if (!e || e.type === 'none' || e.scope !== 'all' || obj._ghost || !traj_fit_target(e, obj)){ return null }
      var tr = obj.traj; if (!tr){ return null }
      var fy = (view === 'xy') ? tr.y : tr[view], fx = (view === 'xy') ? tr.x : null
      if (!fy || fy.length < 2){ return null }
      var n = fy.length
      k0 = Math.max(0, Math.floor(k0)); k1 = Math.min(n-1, Math.ceil(k1))
      if (k1 - k0 < 1){ return null }
      var key = (obj.name || obj.uuid) + '|' + view + '|' + i
      var sig = e.type + '|' + e.deg + '|' + k0 + '|' + (k1 === n-1 ? 'end' : k1)
      var now = performance.now(), c = _fit_cache[key]
      if (c && c.sig === sig && (c.n === n || now - c.at < FIT_REFRESH_MS)){ return c.fit }
      var st = Math.max(1, Math.ceil((k1 - k0 + 1)/FIT_MAX_PTS)), xs = [], ys = []
      for (var k=k0;k<=k1;k+=st){
            var x = fx ? fx[k] : traj_time_at(k, n), y = fy[k]
            if (isFinite(x) && isFinite(y)){ xs.push(x); ys.push(y) }
      }
      var f = fit_run(e.type, e.deg, xs, ys)
      _fit_cache[key] = { at:now, sig:sig, n:n, fit:f }
      return f
}

function traj_fit_reset_cache(){ _fit_cache = {} }

//------------------------------------------------------------------ drawing

function _stroke_fit(ctx, i, col, picked){
      ctx.strokeStyle = col; ctx.lineWidth = picked ? 1.8 : 1.3
      ctx.setLineDash(FIT_DASH[i % FIT_DASH.length])
}

function draw_traj_fit_time(ctx, view, obj, n, k0, k1, PX, PY, col){

      /*
      Fits (« all points ») of one curve on a time graph: each evaluated at the time of the
      samples, plotted at their abscissa, over the fitted window only.
      */

      var fits = traj_fit_view(view).fits
      k0 = Math.max(0, Math.floor(k0)); k1 = Math.min(n-1, Math.ceil(k1))
      for (var i=0;i<fits.length;i++){
            var f = traj_fit_curve(obj, view, i, k0, k1); if (!f){ continue }
            var st = Math.max(1, Math.ceil((k1 - k0 + 1)/300))
            _stroke_fit(ctx, i, col, false); ctx.beginPath()
            for (var k=k0;k<=k1;k+=st){ var y = PY(fit_eval(f, traj_time_at(k, n))); if (k === k0){ ctx.moveTo(PX(k), y) } else { ctx.lineTo(PX(k), y) } }
            ctx.lineTo(PX(k1), PY(fit_eval(f, traj_time_at(k1, n))))
            ctx.stroke(); ctx.setLineDash([])
            traj_fits[view].push({ fit:f, i:i, obj:obj, n:n, k0:k0, k1:k1, color:col })
      }
}

function draw_traj_fit_xy(ctx, obj, PX, PY, col){                 // y(x) over the x range of the curve
      var tr = obj.traj, n = tr.x.length, fits = traj_fit_view('xy').fits
      var x0 = Infinity, x1 = -Infinity
      for (var k=0;k<n;k+=Math.max(1, Math.ceil(n/FIT_MAX_PTS))){ if (tr.x[k] < x0){ x0 = tr.x[k] } if (tr.x[k] > x1){ x1 = tr.x[k] } }
      if (!(x1 > x0)){ return }
      for (var i=0;i<fits.length;i++){
            var f = traj_fit_curve(obj, 'xy', i, 0, n-1); if (!f){ continue }
            _stroke_fit(ctx, i, col, false); ctx.beginPath()
            for (var s=0;s<=200;s++){ var x = x0 + (x1-x0)*s/200, px = PX(x), py = PY(fit_eval(f, x)); if (s === 0){ ctx.moveTo(px, py) } else { ctx.lineTo(px, py) } }
            ctx.stroke(); ctx.setLineDash([])
            traj_fits.xy.push({ fit:f, i:i, obj:obj, x0:x0, x1:x1, color:col })
      }
}

//------------------------------------------------------------------ picked points

function traj_pick_clear(view, i){                 // no view: every graph (reset); no i: every fit
      var vs = view ? [view] : FIT_VIEWS
      for (var a=0;a<vs.length;a++){
            var v = vs[a]
            for (var j=0;j<traj_picks[v].length;j++){
                  if (i === undefined || i === j){ traj_picks[v][j] = []; traj_pick_fit[v][j] = null }
            }
      }
}

function traj_pick_at(view, p){

      /*
      Click at p (canvas px) on graph `view` while the « pick » of fit #i is armed: removes a
      picked point of that fit under the cursor, otherwise adds the nearest sample of the
      nearest curve the fit applies to (within a few pixels). Returns true if anything changed.
      */

      var i = traj_pick_armed(view), v = traj_view[view]; if (i < 0 || !v){ return false }
      var e = traj_fit_view(view).fits[i], list = traj_picks[view][i]
      var PX = function(a){ return v.L + (a - v.a0)/((v.a1 - v.a0) || 1)*v.W }
      var PY = function(b){ return traj_px_y(v, b) }
      for (var j=0;j<list.length;j++){
            var q = list[j], qx = (view === 'xy') ? PX(q.x) : PX(q.k)
            if (Math.hypot(qx - p.x, PY(q.y) - p.y) < 6){ list.splice(j, 1); traj_pick_refit(view, i); return true }
      }
      var t = tracked_objects(), best = null, bd = 9
      for (var o=0;o<t.length;o++){
            var tr = t[o].traj; if (!tr || !traj_fit_target(e, t[o])){ continue }   // only the chosen curve(s)
            var fy = (view === 'xy') ? tr.y : tr[view]; if (!fy || fy.length < 1){ continue }
            var n = fy.length
            if (view === 'xy'){
                  var st = Math.max(1, Math.floor(n/20000))
                  for (var k=0;k<n;k+=st){
                        var d = Math.hypot(PX(tr.x[k]) - p.x, PY(tr.y[k]) - p.y)
                        if (d < bd){ bd = d; best = { obj:t[o], k:k, x:tr.x[k], y:tr.y[k] } }
                  }
            } else {
                  var kc = Math.round(traj_data_x(v, p.x)), w = Math.max(3, Math.ceil((v.a1 - v.a0)/v.W*6))
                  for (var k=Math.max(0, kc-w); k<=Math.min(n-1, kc+w); k++){
                        var d = Math.hypot(PX(k) - p.x, PY(fy[k]) - p.y)
                        if (d < bd){ bd = d; best = { obj:t[o], k:k, x:traj_time_at(k, n), y:fy[k] } }
                  }
            }
      }
      if (!best){ return false }
      best.color = traj_color(best.obj)
      list.push(best)
      traj_pick_refit(view, i)
      return true
}

function traj_pick_refit(view, i){
      var e = traj_fit_view(view).fits[i]; if (!e){ return }
      var list = traj_picks[view][i]
      traj_pick_fit[view][i] = (e.type === 'none' || e.scope !== 'picked') ? null
            : fit_run(e.type, e.deg, list.map(function(q){ return q.x }), list.map(function(q){ return q.y }))
}

function traj_pick_color(list){                     // the curve's color if all picks are on one color
      if (!list.length){ return '#333' }
      for (var j=1;j<list.length;j++){ if (list[j].color !== list[0].color){ return '#333' } }
      return list[0].color
}

function draw_traj_picks(ctx, view, PX, PY){

      /*
      Fits « on picked points »: the picked points (ringed; the armed fit's ones in black) and
      the fit through them, over the whole window on the time graphs.
      */

      var fits = traj_fit_view(view).fits, armed = traj_pick_armed(view)
      for (var i=0;i<fits.length;i++){
            if (fits[i].scope !== 'picked' || fits[i].type === 'none'){ continue }
            var list = traj_picks[view][i]; if (!list.length){ continue }
            var f = traj_pick_fit[view][i], col = traj_pick_color(list)
            if (f){
                  var a0 = Infinity, a1 = -Infinity
                  for (var j=0;j<list.length;j++){ var a = (view === 'xy') ? list[j].x : list[j].k; if (a < a0){ a0 = a } if (a > a1){ a1 = a } }
                  if (view !== 'xy'){ var v = traj_view[view]; if (v){ a0 = Math.min(a0, v.a0); a1 = Math.max(a1, v.a1) } }
                  var tr0 = list[0].obj.traj, n0 = tr0 ? ((view === 'xy') ? tr0.y : tr0[view]).length : 0
                  _stroke_fit(ctx, i, col, true); ctx.beginPath()
                  for (var s=0;s<=200;s++){
                        var a = a0 + (a1 - a0)*s/200
                        var px = PX(a), py = PY(fit_eval(f, (view === 'xy') ? a : traj_time_at(a, n0)))
                        if (s === 0){ ctx.moveTo(px, py) } else { ctx.lineTo(px, py) }
                  }
                  ctx.stroke(); ctx.setLineDash([])
                  traj_fits[view].push({ fit:f, i:i, picked:true, npts:list.length, a0:a0, a1:a1, n:n0, color:col })
            }
            for (var j=0;j<list.length;j++){
                  var q = list[j], px = (view === 'xy') ? PX(q.x) : PX(q.k), py = PY(q.y)
                  ctx.fillStyle = '#fff'; ctx.strokeStyle = q.color; ctx.lineWidth = 2
                  ctx.beginPath(); ctx.arc(px, py, 3.5, 0, 2*Math.PI); ctx.fill(); ctx.stroke()
                  ctx.strokeStyle = (i === armed) ? '#000' : '#999'; ctx.lineWidth = 0.8
                  ctx.beginPath(); ctx.arc(px, py, 5.5, 0, 2*Math.PI); ctx.stroke()
            }
      }
}

//------------------------------------------------------------------ table + hover

function _fit_names(view){ return { x:(view === 'xy') ? 'x' : 't', y:(view === 'xy') ? 'y' : (view === 'z' ? 'z' : '|v|') } }

var _fit_table_at = {}, _fit_table_html = {}
function traj_fit_table(view, force){

      /*
      Table under the graph: one line per fit drawn, in the order of the fits, so that they
      can be compared at a glance. Rebuilt at most every FIT_REFRESH_MS (the formulas move as
      the curves grow) and only when its text changed.
      */

      var $i = $('#fit_info_' + view); if (!$i.length){ return }
      var now = performance.now()
      if (!force && now - (_fit_table_at[view] || 0) < FIT_REFRESH_MS){ return }
      _fit_table_at[view] = now
      var fits = traj_fit_view(view).fits, nm = _fit_names(view), rows = []
      for (var i=0;i<fits.length;i++){
            var e = fits[i]; if (e.type === 'none'){ continue }
            var mine = traj_fits[view].filter(function(r){ return r.i === i })
            if (e.scope === 'picked' && !mine.length){
                  var n = traj_picks[view][i].length, need = fit_min_pts(e.type, e.deg)
                  rows.push(_dash_svg(i, '#999') + '<b>#' + (i+1) + '</b> <span style="color:#888">'
                        + (n < need ? n + ' point(s) picked, ' + need + ' needed' + (traj_pick_armed(view) === i ? '' : ' — press « pick »')
                                    : 'no fit through these points') + '</span>')
                  continue
            }
            for (var r=0;r<Math.min(FIT_TABLE_ROWS, mine.length);r++){
                  var m = mine[r]
                  rows.push(_dash_svg(i, m.color) + '<b>#' + (i+1) + '</b> <span style="color:' + m.color + '">'
                        + (m.picked ? 'picked, ' + m.npts + ' pts' : _curve_label(m.obj)) + '</span> '
                        + fit_formula(m.fit, nm.x, nm.y) + ' <span style="color:#888">R² = ' + m.fit.r2.toFixed(4) + '</span>')
            }
            if (mine.length > FIT_TABLE_ROWS){ rows.push('<span style="color:#888">#' + (i+1) + ': … ' + (mine.length - FIT_TABLE_ROWS) + ' more (hover the lines)</span>') }
      }
      var html = rows.map(function(h){ return '<div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap">' + h + '</div>' }).join('')
      if (html === _fit_table_html[view]){ return }
      _fit_table_html[view] = html
      $i.html(html).toggle(rows.length > 0)
}

function traj_fit_hover(view, v, p){

      /*
      Fit lines near the cursor on graph `view` (v = traj_view[view], p = cursor in canvas px).
      Returns the tooltip HTML, or '' if none is close: then the curve hover takes over.
      */

      var list = traj_fits[view]; if (!v || !list || !list.length){ return '' }
      var THRESH = 5, hits = [], seen = {}, nm = _fit_names(view)
      for (var j=0;j<list.length;j++){
            var e = list[j], y
            if (e.picked){
                  var a = traj_data_x(v, p.x); if (a < e.a0 || a > e.a1){ continue }
                  y = traj_px_y(v, fit_eval(e.fit, view === 'xy' ? a : traj_time_at(a, e.n)))
            } else if (view === 'xy'){
                  var x = traj_data_x(v, p.x); if (x < e.x0 || x > e.x1){ continue }
                  y = traj_px_y(v, fit_eval(e.fit, x))
            } else {
                  var k = Math.round(traj_data_x(v, p.x)); if (k < e.k0 || k > e.k1){ continue }
                  y = traj_px_y(v, fit_eval(e.fit, traj_time_at(k, e.n)))
            }
            if (Math.abs(y - p.y) > THRESH){ continue }
            var f = fit_formula(e.fit, nm.x, nm.y), key = e.i + '|' + e.color + '|' + f
            if (seen[key]){ seen[key].count++; continue }
            seen[key] = { e:e, f:f, count:1 }; hits.push(seen[key])
      }
      if (!hits.length){ return '' }
      var html = ''
      for (var h=0;h<Math.min(6, hits.length);h++){
            var it = hits[h]
            html += '<div style="display:flex; align-items:center; gap:4px; white-space:nowrap">'
                  + _dash_svg(it.e.i, it.e.color) + '<b>#' + (it.e.i+1) + '</b> '
                  + it.f + ' <span style="color:#bbb">R² = ' + it.e.fit.r2.toFixed(3) + '</span>'
                  + (it.count > 1 ? ' <span style="color:#bbb">(×' + it.count + ')</span>' : '')
                  + '</div>'
      }
      if (hits.length > 6){ html += '<div style="color:#bbb">… ' + (hits.length - 6) + ' more</div>' }
      return html
}

function show_traj_fit_tooltip(clientX, clientY, html){
      var el = document.getElementById('traj_tooltip'); if (!el){ return }
      el.innerHTML = html; el.style.display = 'block'
      var pad = 12, w = el.offsetWidth, h = el.offsetHeight
      var x = clientX + pad; if (x + w > window.innerWidth - 4){ x = clientX - pad - w }
      var y = clientY + pad; if (y + h > window.innerHeight - 4){ y = clientY - pad - h }
      el.style.left = Math.max(4, x) + 'px'; el.style.top = Math.max(4, y) + 'px'
}

//------------------------------------------------------------------ controls

function traj_fit_build_bars(){

      /*
      Under the title of z(t), |v|(t) and x–y:
            fits  [+ fit]  [☐ fit only]
            #1 [model] [deg] of [curve] on [all points | picked points] [pick] [clear] [×]
            #2 ...
      Rows are rebuilt when a fit is added or removed, and after a scene load.
      */

      $('.traj_fit_bar').each(function(){
            var $b = $(this), view = $b.data('view')
            $b.empty().css({ margin:'0 0 3px', 'font-size':'10px', color:'#555' })
            var c = traj_fit_view(view)
            var $head = $('<div style="display:flex; align-items:center; gap:5px">')
            var $add = $('<button type="button" style="font-size:10px; cursor:pointer; padding:0 5px" title="add a fit: each has its own model, curve and points, all are drawn together">+ fit</button>')
            var $only = $('<label style="cursor:pointer; white-space:nowrap" title="hide the curves, keep the fits"><input type="checkbox" class="fit_only" style="margin:0 2px 0 0; vertical-align:middle">fit only</label>')
            $head.append($('<b>').text('fits'), $add, $only)
            $b.append($head)
            c.fits.forEach(function(e, i){ $b.append(_fit_row(view, i)) })
            $add.on('click', function(){
                  this.blur()
                  var cc = traj_fit_view(view); cc.fits.push(_fit_entry({ type:'linear' }))
                  traj_fit_view(view)                  // grows the pick arrays
                  _fit_changed(view, true)
            })
            $only.find('input').prop('checked', c.only).on('change', function(){ traj_fit_view(view).only = this.checked; _fit_changed(view) })
            $b.find('input, select, button').on('keydown keypress keyup mousedown mouseup dblclick', function(e){ e.stopPropagation() })
      })
      $('.traj_fit_info').css({ 'font-size':'10px', 'margin-top':'2px', 'line-height':'1.4' })
      traj_fit_curve_lists(true)
      FIT_VIEWS.forEach(function(v){ traj_fit_sync_row_states(v); traj_fit_table(v, true) })
}

function _fit_changed(view, rebuild){
      traj_fit_reset_cache()
      var fits = traj_fit_view(view).fits
      for (var i=0;i<fits.length;i++){ traj_pick_refit(view, i) }
      if (rebuild){ traj_fit_build_bars() } else { traj_fit_sync_row_states(view) }
      if (typeof draw_trajectories === 'function'){ draw_trajectories() }
      traj_fit_table(view, true)
      if (typeof save_monitoring_prefs === 'function'){ save_monitoring_prefs() }
}

function _fit_row(view, i){
      var e = traj_fit_view(view).fits[i]
      var $r = $('<div class="fit_row" style="display:flex; flex-wrap:wrap; align-items:center; gap:3px; margin-top:2px">').attr('data-i', i)
      var $type = $('<select class="fit_type" style="font-size:10px">'
            + '<option value="none">none</option><option value="mean">mean</option><option value="linear">linear</option>'
            + '<option value="poly">polynomial</option><option value="exp">exponential</option></select>')
            .attr('title', 'model: mean (constant), linear, polynomial (degree 2 to ' + FIT_MAX_DEG + ') or exponential a·exp(b·(x − x0)) + c').val(e.type)
      var $deg = $('<input type="number" class="fit_deg" min="2" max="' + FIT_MAX_DEG + '" step="1" style="width:34px; font-size:10px" title="degree of the polynomial">').val(e.deg)
      var $curve = $('<select class="fit_curve" style="font-size:10px; max-width:115px" title="curve(s) to fit: all the tracked ones, one color, or a single curve">').attr('data-i', i)
      var $scope = $('<select class="fit_scope" style="font-size:10px" title="all points: one fit per curve, over the displayed window · picked points: one fit through the points you click">'
            + '<option value="all">all points</option><option value="picked">picked points</option></select>').val(e.scope)
      var $pick = $('<button type="button" class="fit_pick" style="font-size:10px; cursor:pointer; padding:0 5px" title="pick mode for this fit: a click on a curve adds its nearest point, a click on a picked point removes it (the zoom is off meanwhile)">pick</button>')
      var $clear = $('<button type="button" class="fit_clear" style="font-size:10px; cursor:pointer; padding:0 5px" title="remove this fit\'s picked points">clear</button>')
      var $del = $('<span style="cursor:pointer; color:#c62828; font-weight:bold; padding:0 3px" title="remove this fit">&times;</span>')
      $r.append($(_dash_svg(i, '#555')), $('<b>').text('#' + (i+1)), $type, $deg, $('<span>').text('of'), $curve, $('<span>').text('on'), $scope, $pick, $clear, $del)
      function cur(){ return traj_fit_view(view).fits[i] }
      $type.on('change', function(){ cur().type = this.value; _fit_changed(view) })
      $deg.on('change', function(){ cur().deg = parseInt(this.value, 10); _fit_changed(view) })
      $curve.on('change', function(){
            cur().curve = this.value
            // picks on curves this fit no longer applies to would make a fit nobody asked for
            traj_picks[view][i] = traj_picks[view][i].filter(function(q){ return traj_fit_target(cur(), q.obj) })
            traj_fit_curve_lists(true)
            _fit_changed(view)
      })
      $scope.on('change', function(){
            cur().scope = this.value
            if (this.value !== 'picked' && traj_pick_on[view] === i){ traj_pick_on[view] = -1 }
            _fit_changed(view)
      })
      $pick.on('click', function(){
            this.blur()
            traj_pick_on[view] = (traj_pick_on[view] === i) ? -1 : i     // one armed fit per graph
            traj_fit_sync_row_states(view); traj_fit_table(view, true)
            if (typeof draw_trajectories === 'function'){ draw_trajectories() }
      })
      $clear.on('click', function(){ this.blur(); traj_pick_clear(view, i); _fit_changed(view) })
      $del.on('click', function(){
            var c = traj_fit_view(view)
            c.fits.splice(i, 1); traj_picks[view].splice(i, 1); traj_pick_fit[view].splice(i, 1)
            if (traj_pick_on[view] === i){ traj_pick_on[view] = -1 } else if (traj_pick_on[view] > i){ traj_pick_on[view]-- }
            _fit_changed(view, true)
      })
      return $r
}

function traj_fit_sync_row_states(view){        // degree / pick / clear shown only where they apply
      var fits = traj_fit_view(view).fits, armed = traj_pick_armed(view)
      $('.traj_fit_bar[data-view="' + view + '"] .fit_row').each(function(){
            var i = +$(this).attr('data-i'), e = fits[i]; if (!e){ return }
            var on = e.type !== 'none', picked = on && e.scope === 'picked'
            $(this).find('.fit_deg').toggle(e.type === 'poly')
            $(this).find('.fit_scope, .fit_curve').prop('disabled', !on)
            $(this).find('.fit_pick').toggle(picked).css({ 'font-weight': armed === i ? 'bold' : 'normal', background: armed === i ? '#cfe3ff' : '' })
            $(this).find('.fit_clear').toggle(picked)
      })
      var cv = document.getElementById({ xy:'traj_canvas', z:'z_canvas', v:'v_canvas' }[view])
      if (cv){ cv.style.cursor = (armed >= 0) ? 'crosshair' : '' }
}

function traj_fit_sync_bars(){ traj_fit_build_bars() }   // after a scene load: rows from its settings

var _fit_curve_sig = ''
function traj_fit_curve_lists(force){

      /*
      Options of every curve selector, from the tracked curves: « all curves », one entry per
      color (with its count), then each curve on its own (while few enough). Rebuilt only when
      the set of tracked curves changes -- this runs on every drawing.
      */

      var t = tracked_objects(), byCol = {}, order = []
      for (var k=0;k<t.length;k++){
            var c = traj_color(t[k])
            if (!byCol[c]){ byCol[c] = []; order.push(c) }
            byCol[c].push(t[k])
      }
      var sig = t.map(function(o){ return o.name + traj_color(o) }).join(',')
      if (!force && sig === _fit_curve_sig){ return }
      _fit_curve_sig = sig
      $('.traj_fit_bar').each(function(){
            var view = $(this).data('view'), fits = traj_fit_view(view).fits
            $(this).find('.fit_curve').each(function(){
                  var i = +$(this).attr('data-i'), e = fits[i]; if (!e){ return }
                  var cur = e.curve, $s = $(this)
                  $s.empty().append($('<option value="all">').text('all curves').css('color', '#000'))
                  var found = (cur === 'all')
                  order.forEach(function(c){
                        var v = 'c:' + c; if (v === cur){ found = true }
                        $s.append($('<option>').val(v).text('● ' + c + ' (' + byCol[c].length + ')').css('color', c))
                  })
                  if (t.length <= FIT_MAX_SINGLE){
                        t.forEach(function(o){
                              var v = 'o:' + o.name; if (v === cur){ found = true }
                              $s.append($('<option>').val(v).text('— ' + _curve_label(o)).css('color', traj_color(o)))
                        })
                  }
                  if (!found){ $s.append($('<option>').val(cur).text('(not tracked any more)').css('color', '#000')) }
                  var sc = (cur.indexOf('c:') === 0) ? cur.slice(2) : ''
                  if (cur.indexOf('o:') === 0){ var oo = t.filter(function(o){ return 'o:' + o.name === cur })[0]; if (oo){ sc = traj_color(oo) } }
                  $s.val(cur).css('color', sc)
            })
      })
}
