/*

Box features (right-click on a wall):
 - grouping of the 4 walls of the same box (box_id)
 - adding balls inside, and counting them (count_balls_in_box)
 - lid (ceiling) that prevents balls from going past the top
 - adjusting the size of the box: length (x), width (y), height (z)

*/

function get_box_walls(wall){

      /*
      Returns all the walls sharing the box_id of 'wall' (otherwise the wall alone).
      */

      if (wall.box_id === undefined){ return [wall] }
      var res = []
      for (var i in objects){
            if (objects[i].type === 'wall_box' && objects[i].box_id === wall.box_id){ res.push(objects[i]) }
      }
      return res
}

function get_box_bounds(walls){

      /*
      Inner x-y footprint + height of the box, deduced from the wall positions.
      Walls with x normal give the x bounds; those with y normal, the y bounds.
      */

      var xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity, h = 150
      for (var i=0;i<walls.length;i++){
            var w = walls[i]
            h = w.height
            if (Math.abs(w.orientation.x) > 0.5){           // x normal -> x bound
                  if (w.position.x < xmin) xmin = w.position.x
                  if (w.position.x > xmax) xmax = w.position.x
            } else {                                        // y normal -> y bound
                  if (w.position.y < ymin) ymin = w.position.y
                  if (w.position.y > ymax) ymax = w.position.y
            }
      }
      return { xmin:xmin, xmax:xmax, ymin:ymin, ymax:ymax, height:h }
}

function add_balls_in_box(wall, count){

      /*
      Adds 'count' balls at random positions INSIDE the box, with the current initial
      velocity (Initialisation > Speed) and altitude (Initialisation > Positions: on the
      plane, or uniform between z min and z max).
      */

      var walls = get_box_walls(wall)
      var b = get_box_bounds(walls)
      if (!(b.xmax > b.xmin && b.ymax > b.ymin)){ return }  // invalid footprint
      var m = radius_spring + 5                              // margin to the walls
      var xspan = (b.xmax - b.xmin) - 2*m, yspan = (b.ymax - b.ymin) - 2*m
      if (xspan <= 0 || yspan <= 0){ return }
      var coords = random_speed_z ? ['x','y','z'] : ['x','y']
      for (var k=0;k<count;k++){
            var x = b.xmin + m + Math.random()*xspan
            var y = b.ymin + m + Math.random()*yspan
            var sph = basic_sphere(random_name(), {"x":x, "y":y, "z":initial_z()}, {"x":0,"y":0,"z":0}, color_sphere_default)
            random_speed_chose_xyz(sph, coords)
            sph.magnet = false
            list_moving_objects.push(sph)
      }
      if (typeof emit_infos_scene === 'function'){ emit_infos_scene() }
}

function count_balls_in_box(wall){

      /*
      Number of balls inside the box: centre within the walls' footprint, and not above the
      top of the walls (a ball that flew out over them is no longer in the box).
      */

      var b = get_box_bounds(get_box_walls(wall))
      if (!(b.xmax > b.xmin && b.ymax > b.ymin)){ return 0 }
      var n = 0
      for (var i=0;i<objects.length;i++){
            var o = objects[i]
            if (!o || o.type !== 'sphere'){ continue }
            var p = o.position
            if (p.x > b.xmin && p.x < b.xmax && p.y > b.ymin && p.y < b.ymax && p.z <= b.height){ n++ }
      }
      return n
}

function balls_in_box(wall){

      /*
      The balls inside the box (same rule as count_balls_in_box).
      */

      var b = get_box_bounds(get_box_walls(wall))
      if (!(b.xmax > b.xmin && b.ymax > b.ymin)){ return [] }
      var a = []
      for (var i=0;i<objects.length;i++){
            var o = objects[i]
            if (!o || o.type !== 'sphere'){ continue }
            var p = o.position
            if (p.x > b.xmin && p.x < b.xmax && p.y > b.ymin && p.y < b.ymax && p.z <= b.height){ a.push(o) }
      }
      return a
}

function box_ball_colors(wall){

      /*
      Colours of the balls inside the box, with their counts: [{hex, n}], most numerous first.
      */

      var c = {}
      balls_in_box(wall).forEach(function(o){ var h = obj_hex(o); c[h] = (c[h] || 0) + 1 })
      return Object.keys(c).map(function(h){ return { hex: h, n: c[h] } })
                   .sort(function(a, b){ return b.n - a.n })
}

function shuffle_balls_in_box(wall, hex){

      /*
      Scatters the balls of colour `hex` ('all' = every ball) that are inside the box at
      random positions in it, uniformly, to make their distribution homogeneous again.

      - x, y: uniform over the inner footprint, a radius away from the walls;
      - z: if these balls all lie in one plane (a flat gas), each keeps its altitude, so the
        layout stays 2D; otherwise uniform between the floor and the top of the walls
        (or the lid);
      - no overlap: each ball is drawn again (up to 40 times) while it overlaps one already
        there -- the balls left in place included -- using a grid of cells to stay fast;
      - the speeds are kept; blocked balls stay where they are.
      Returns the number of balls moved.
      */

      var walls = get_box_walls(wall)
      var b = get_box_bounds(walls)
      if (!(b.xmax > b.xmin && b.ymax > b.ymin)){ return 0 }
      var inside = balls_in_box(wall)
      var movers = inside.filter(function(o){ return !o.blocked && (hex === 'all' || obj_hex(o) === hex) })
      if (!movers.length){ return 0 }
      var half_t = 0
      walls.forEach(function(w){ if (w.thickness){ half_t = Math.max(half_t, w.thickness/2) } })
      var rad = function(o){ return (o.radius !== undefined) ? o.radius : radius_spring }
      var zs = movers.map(function(o){ return o.position.z })
      var flat = (Math.max.apply(null, zs) - Math.min.apply(null, zs)) < 1
      var top = b.height
      var li = box_lid_index(wall.box_id)
      if (li >= 0){ top = Math.min(top, list_lids[li].mesh.position.z - 2) }

      // grid of the balls that stay: the movers are added as they land
      var rmax = 0
      inside.forEach(function(o){ rmax = Math.max(rmax, rad(o)) })
      var cell = Math.max(1, 2*rmax), grid = {}
      var key = function(x, y){ return Math.floor(x/cell) + ',' + Math.floor(y/cell) }
      var put = function(o){ var k = key(o.position.x, o.position.y); (grid[k] = grid[k] || []).push(o) }
      inside.forEach(function(o){ if (movers.indexOf(o) < 0){ put(o) } })
      var overlaps = function(x, y, z, r){
            var cx = Math.floor(x/cell), cy = Math.floor(y/cell)
            for (var i=-1;i<=1;i++){ for (var j=-1;j<=1;j++){
                  var l = grid[(cx+i) + ',' + (cy+j)]; if (!l){ continue }
                  for (var k=0;k<l.length;k++){
                        var q = l[k].position, d = r + rad(l[k])
                        var dx = q.x - x, dy = q.y - y, dz = q.z - z
                        if (dx*dx + dy*dy + dz*dz < d*d){ return true }
                  }
            } }
            return false
      }
      for (var m=0;m<movers.length;m++){
            var o = movers[m], r = rad(o), e = r + half_t + 1
            var x0 = b.xmin + e, x1 = b.xmax - e, y0 = b.ymin + e, y1 = b.ymax - e
            if (x1 <= x0 || y1 <= y0){ continue }               // the box is narrower than the ball
            var z0 = r, z1 = Math.max(r, top - r)
            var x, y, z
            for (var tries=0; tries<40; tries++){
                  x = x0 + Math.random()*(x1 - x0)
                  y = y0 + Math.random()*(y1 - y0)
                  z = flat ? o.position.z : z0 + Math.random()*(z1 - z0)
                  if (!overlaps(x, y, z, r)){ break }
            }
            o.position.set(x, y, z)
            if (o._ppos){ o._ppos.copy(o.position) }            // not a crossing: the wall detection must not pull it back
            if (o.traj && typeof reset_trajectory === 'function'){ reset_trajectory(o) }   // no straight line across the box
            put(o)
      }
      if (typeof emit_infos_scene === 'function'){ emit_infos_scene() }
      return movers.length
}

function set_box_height(wall, H){

      /*
      Changes the height (z) of the box walls and repositions the lid if any.
      */

      if (H <= 0){ return }
      var walls = get_box_walls(wall)
      for (var i=0;i<walls.length;i++){
            var w = walls[i]
            if (w.geometry && w.geometry.dispose){ w.geometry.dispose() }
            w.geometry = new THREE.CubeGeometry(w.thickness, w.width, H)
            w.position.z = H/2
            w.height = H
      }
      var li = box_lid_index(wall.box_id)                   // follows the lid
      if (li >= 0){ list_lids[li].z = H; list_lids[li].mesh.position.z = H }
      if (typeof emit_infos_scene === 'function'){ emit_infos_scene() }
}

function set_box_size(wall, size){

      /*
      Changes the inner footprint of the box: size = { x: length along x, y: width along y },
      either one or both. The box keeps its centre: the two walls facing x move to
      centre ± x/2 and their length becomes y, the two facing y move to centre ± y/2 and
      their length becomes x. The lid follows (new size, same height). The balls stay
      where they are: shrinking the box can leave some of them outside.
      */

      var walls = get_box_walls(wall)
      var b = get_box_bounds(walls)
      if (!(b.xmax > b.xmin && b.ymax > b.ymin)){ return }  // not a closed box
      var cx = (b.xmin + b.xmax)/2, cy = (b.ymin + b.ymax)/2
      var sx = (size.x > 0) ? size.x : b.xmax - b.xmin
      var sy = (size.y > 0) ? size.y : b.ymax - b.ymin
      for (var i=0;i<walls.length;i++){
            var w = walls[i], xNormal = Math.abs(w.orientation.x) > 0.5
            if (xNormal){
                  w.position.x = cx + (w.position.x >= cx ? 1 : -1) * sx/2
                  w.width = sy                                   // spans the box along y
            } else {
                  w.position.y = cy + (w.position.y >= cy ? 1 : -1) * sy/2
                  w.width = sx                                   // spans the box along x
            }
            if (w.geometry && w.geometry.dispose){ w.geometry.dispose() }
            w.geometry = new THREE.CubeGeometry(w.thickness, w.width, w.height)
      }
      var li = box_lid_index(wall.box_id)                   // the lid: new footprint, same height
      if (li >= 0){
            var lid = list_lids[li], nb = get_box_bounds(walls)
            if (lid.mesh.geometry && lid.mesh.geometry.dispose){ lid.mesh.geometry.dispose() }
            lid.mesh.geometry = new THREE.BoxGeometry(nb.xmax - nb.xmin, nb.ymax - nb.ymin, 4)
            lid.mesh.position.x = cx; lid.mesh.position.y = cy
            lid.bounds = nb
      }
      if (typeof emit_infos_scene === 'function'){ emit_infos_scene() }
}

function box_size(wall){                                  // { x, y } inner footprint of the box
      var b = get_box_bounds(get_box_walls(wall))
      return { x: b.xmax - b.xmin, y: b.ymax - b.ymin }
}

function box_lid_index(box_id){
      for (var i=0;i<list_lids.length;i++){ if (list_lids[i].box_id === box_id){ return i } }
      return -1
}

function add_lid(wall){

      /*
      Creates a lid: semi-transparent horizontal panel at the top of the box
      + ceiling constraint (see lid_bounce in objects_animation.js).
      */

      if (wall.box_id === undefined || box_lid_index(wall.box_id) >= 0){ return }
      var walls = get_box_walls(wall)
      var b = get_box_bounds(walls)
      var sx = b.xmax - b.xmin, sy = b.ymax - b.ymin
      var geom = new THREE.BoxGeometry(sx, sy, 4)
      var mat = new THREE.MeshBasicMaterial({ color: 0x8899aa, transparent: true, opacity: 0.3 })
      var mesh = new THREE.Mesh(geom, mat)
      mesh.position.set((b.xmin+b.xmax)/2, (b.ymin+b.ymax)/2, b.height)
      mesh.type = 'lid'
      mesh.box_id = wall.box_id
      mesh.locked = true          // a lid covers its box from above and is easy to grab by mistake:
                                  // locked by default, unlocked from its right-click menu. Moving the
                                  // BOX (or changing its height) still carries it along — the lock only
                                  // blocks dragging the lid on its own, which slid it off its box.
      scene.add(mesh)
      objects.push(mesh)
      list_lids.push({ box_id: wall.box_id, mesh: mesh, bounds: b, z: b.height })
}

function remove_lid(box_id){

      var idx = box_lid_index(box_id)
      if (idx < 0){ return }
      var lid = list_lids[idx]
      scene.remove(lid.mesh)
      var oi = objects.indexOf(lid.mesh)
      if (oi >= 0){ objects.splice(oi, 1) }
      list_lids.splice(idx, 1)
}

function set_box_movable(wall, val){

      /*
      Allows (or blocks) moving a box: marks all its walls.
      */

      var walls = get_box_walls(wall)
      for (var i=0;i<walls.length;i++){ walls[i].movable = val }
      if (typeof emit_infos_scene === 'function'){ emit_infos_scene() }
}

function box_parts(wall){

      /*
      Elements moved as a block: the box walls + its lid if any.
      */

      var parts = get_box_walls(wall).slice()
      var li = box_lid_index(wall.box_id)
      if (li >= 0){ parts.push(list_lids[li].mesh) }
      return parts
}

function box_contents(wall, parts){

      /*
      Everything inside the box, to move with it: any object whose centre is within the
      walls' footprint and not above their top (same rule as count_balls_in_box), balls,
      blocks, a smaller box and its lid... The box's own parts are left out, and so are
      the elastic segments, which are redrawn from their two balls every frame.
      */

      var b = get_box_bounds(get_box_walls(wall))
      if (!(b.xmax > b.xmin && b.ymax > b.ymin)){ return [] }
      var inside = []
      for (var i=0;i<objects.length;i++){
            var o = objects[i]
            if (!o || parts.indexOf(o) >= 0){ continue }
            if (o.type === 'elastic' || o.type === 'spring'){ continue }
            var p = o.position
            if (p.x > b.xmin && p.x < b.xmax && p.y > b.ymin && p.y < b.ymax && p.z <= b.height){ inside.push(o) }
      }
      return inside
}

function box_drag_begin(planePoint){

      /*
      Starts moving a box if the grabbed wall (SELECTED) is "movable".
      Stores the original positions and the grab point (relative move -> no jump).
      */

      dragging_box = false
      box_drag_content = []
      box_drag_last = { dx:0, dy:0 }
      var parts = null
      if (SELECTED && SELECTED.type === 'wall_box' && SELECTED.movable){
            parts = box_parts(SELECTED)                                // movable box: walls + lid
            box_drag_content = box_contents(SELECTED, parts)           // + what is inside it
      } else if (SELECTED && SELECTED.group_id !== undefined && typeof group_members === 'function'){
            parts = group_members(SELECTED.group_id)                   // persistent group (Ctrl+Shift+G)
      }
      if (parts && parts.length > 1){
            box_drag_parts = parts
            box_drag_orig = []
            for (var i=0;i<box_drag_parts.length;i++){
                  var p = box_drag_parts[i].position
                  box_drag_orig.push({ x:p.x, y:p.y, z:p.z })
            }
            box_drag_anchor = { x: planePoint.x, y: planePoint.y }
            box_drag_sel = (SELECTED.group_id !== undefined)           // persistent group: the selection area follows
            box_drag_dotted_orig = []
            box_drag_corners_orig = []
            if (box_drag_sel){
                  for (var i=0;i<list_dotted_area.length;i++){ var pd = list_dotted_area[i].position; box_drag_dotted_orig.push({ x:pd.x, y:pd.y }) }
                  for (var i=0;i<list_sel_corners.length;i++){ var pc = list_sel_corners[i].position; box_drag_corners_orig.push({ x:pc.x, y:pc.y }) }
            }
            nearest_elem = null
            dragging_box = true
      }
}

function box_drag_move(planePoint){

      /*
      Moves all parts of the box by the same vector (mouse − grab).
      */

      var dx = planePoint.x - box_drag_anchor.x, dy = planePoint.y - box_drag_anchor.y
      for (var i=0;i<box_drag_parts.length;i++){
            box_drag_parts[i].position.x = box_drag_orig[i].x + dx
            box_drag_parts[i].position.y = box_drag_orig[i].y + dy   // z unchanged (move in the plane)
      }
      // The contents move by the STEP since the last mouse move, not back to grab + dx:
      // the balls may be moving (simulation running) and keep their own motion.
      var sx = dx - box_drag_last.dx, sy = dy - box_drag_last.dy
      box_drag_last = { dx:dx, dy:dy }
      var moved_boxes = {}
      for (var i=0;i<box_drag_content.length;i++){
            var o = box_drag_content[i]
            o.position.x += sx
            o.position.y += sy
            if (o.type === 'wall_box' && o.box_id !== undefined){ moved_boxes[o.box_id] = o }
      }
      for (var id in moved_boxes){                                    // a box inside the box: its lid footprint follows
            var lj = box_lid_index(moved_boxes[id].box_id)
            if (lj >= 0){ list_lids[lj].bounds = get_box_bounds(get_box_walls(moved_boxes[id])) }
      }
      if (box_drag_sel){                                              // the selection area follows the persistent group
            for (var i=0;i<list_dotted_area.length;i++){
                  if (box_drag_dotted_orig[i]){ list_dotted_area[i].position.x = box_drag_dotted_orig[i].x + dx; list_dotted_area[i].position.y = box_drag_dotted_orig[i].y + dy }
            }
            for (var i=0;i<list_sel_corners.length;i++){
                  if (box_drag_corners_orig[i]){ list_sel_corners[i].position.x = box_drag_corners_orig[i].x + dx; list_sel_corners[i].position.y = box_drag_corners_orig[i].y + dy }
            }
      }
      if (SELECTED && SELECTED.box_id !== undefined){                 // update the lid footprint after the move
            var li = box_lid_index(SELECTED.box_id)
            if (li >= 0){ list_lids[li].bounds = get_box_bounds(get_box_walls(SELECTED)) }
      }
}

function box_drag_end(){

      if (dragging_box){
            dragging_box = false
            box_drag_sel = false
            box_drag_parts = []
            box_drag_content = []
            if (typeof emit_infos_scene === 'function'){ emit_infos_scene() }   // persists the new positions
      }
}

function restore_lids(msg){

      /*
      Recreates the saved lids (key _lids): for each box_id, we find a
      wall of the box (already loaded) and call add_lid again, then restore the opacity.
      */

      if (!msg['_lids']){ return }
      for (var k in msg['_lids']){
            var info = msg['_lids'][k]
            var wall = null
            for (var i in objects){
                  if (objects[i].type === 'wall_box' && objects[i].box_id === info.box_id){ wall = objects[i]; break }
            }
            if (!wall){ continue }
            add_lid(wall)
            var idx = box_lid_index(info.box_id)
            if (idx >= 0 && info.opacity !== undefined){
                  list_lids[idx].mesh.material.opacity = info.opacity
                  list_lids[idx].mesh.material.transparent = true
                  list_lids[idx].mesh.material.needsUpdate = true
            }
            if (idx >= 0 && info.locked !== undefined){       // lock (absent from an older scene -> locked, the default)
                  list_lids[idx].mesh.locked = !!info.locked
            }
      }
}
