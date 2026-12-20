/*

Animation of the objects

*/

function gravity(delta){

      /*
      Gravity for all the objects
      */

      for (var i in list_moving_objects){
            list_moving_objects[i].speed.z += -9.81*delta*0.1
       }

}

function check_movement(i,delta){

      /*
      Check values
      */

      var speedz = list_moving_objects[i].speed.z
      var posz = list_moving_objects[i].position.z
      $('#curr_func').text( Math.round(speedz,1) + '___' + Math.round(posz,1) + '___' + delta)

}

function vdt(i,delta){

      /*
      increment of position for object i in x, y and z
      */

      var dtx = list_moving_objects[i].speed.x*delta
      var dty = list_moving_objects[i].speed.y*delta
      var dtz = list_moving_objects[i].speed.z*delta

      return [dtx, dty, dtz]

}

function movez(i, abs_step, posz, vdtz, hz){

      /*
      Change position of object in z
      */

      if ( (abs_step < 100) & ( (posz + vdtz) > hz) ){  //
          list_moving_objects[i].position.z += vdtz
        }
      else{ list_moving_objects[i].speed.z *= -1 } // rebouncing on the ground..

}

function movexy(i, vdtx, vdty){

      /*
      Change position of object in x and y
      */

      list_moving_objects[i].position.x += vdtx
      list_moving_objects[i].position.y += vdty

}

function param_posz(i,vdtz){

      /*
      Parameters for pos z
      */

      var abs_step = Math.abs(vdtz)
      var posz = list_moving_objects[i].position.z
      var hz = list_moving_objects[i].height/2

      return [abs_step, posz, hz]

}

function change_pos(i, vdtx, vdty, vdtz){

      /*
      Change position of object with intervall delta
      */

      var [abs_step, posz, hz] = param_posz(i,vdtz)
      movexy(i, vdtx, vdty)                   // change pos x and y
      movez(i, abs_step, posz, vdtz, hz)      // change pos z

}

function update_all_pos(delta){

      /*
      Increment position of all the objects
      */

      for (var i in list_moving_objects){
            var [vdtx, vdty, vdtz] = vdt(i,delta)     // translation during time delta..
            change_pos(i, vdtx, vdty, vdtz)           // change position of object i
            //check_movement(0,delta)                   // control what is going on..
        } // end for

}

function check_change_color(obj,col0){

      /*
      Tracking of interacting objects (without changing their color: we preserve the
      custom colors during the animation).
      */

      if (list_interact.indexOf(obj) == -1){
            list_interact.push(obj)
      }

}

function change_speed_after_center_center_collision(i,j){

      /*
      3D elastic collision via impulse along the line of centers.
      Only the NORMAL component of the relative velocity is reversed; the tangential
      components stay unchanged. This is essential for thermalization:
      a simple swap of the full velocity vectors (equal masses) would merely
      permute the velocities -> frozen |v| distribution (no statistical equilibrium).

      Impulse (restitution e = 1):  J = -2·v_n / (w_i + w_j)   (w = 1/m, 0 if blocked)
            v_i += J·w_i·n     v_j -= J·w_j·n     with n = unit normal j->i
      Also: DE-PENETRATION — the balls are pushed apart to the contact distance
      (sum of the radii), so the bounce always happens at the same depth of the
      attractive well (otherwise varying interpenetration pumps energy).
      */

      var oi = list_moving_objects[i], oj = list_moving_objects[j]
      var n = new THREE.Vector3().subVectors(oi.position, oj.position)
      var d = n.length()
      if (d === 0){ return }                                   // coincident centers: no defined normal
      n.divideScalar(d)                                        // unit normal j->i
      var wi = oi.blocked ? 0 : 1/oi.mass                      // inverse-mass (0 = frozen/anchor)
      var wj = oj.blocked ? 0 : 1/oj.mass
      var wsum = wi + wj
      if (wsum === 0){ return }                                // two frozen objects

      // --- de-penetration: bring back to the contact distance (r_i + r_j) ---
      var contact = collision_radius(oi) + collision_radius(oj)
      if (d < contact){
            var push = contact - d
            oi.position.addScaledVector(n,  push * wi/wsum)     // each pushed apart according to its inverse-mass
            oj.position.addScaledVector(n, -push * wj/wsum)
      }

      // --- elastic impulse (normal component) ---
      var vn = new THREE.Vector3().subVectors(oi.speed, oj.speed).dot(n)  // normal relative velocity
      if (vn >= 0){ return }                                   // objects already separating: no collision
      var imp = -2 * vn / wsum                                 // scalar impulse (elastic)
      oi.speed.addScaledVector(n,  imp*wi)
      oj.speed.addScaledVector(n, -imp*wj)

}

function find_obj_wall(objj,obji){

      /*
      Find obj from wall
      */

      if (objj.type  == 'wall_box'){
          var wall = objj
          var obj = obji
      }
      else{
          var wall = obji
          var obj = objj
      }
      return [obj,wall]

}

function objj_obji(i,j){

      var obji = list_moving_objects[i]
      var objj = list_moving_objects[j]

      return [obji, objj]

}

function interaction_obj_plane(i,j){

      /*
      ROBUST ball-wall bounce (hard wall, anti-tunneling):
        - CONTINUOUS detection: if the center crossed the wall plane between the old
          (_ppos) and the new position, within the lateral footprint, it's a crossing;
        - POSITION correction: the ball is brought back to the right side, at distance = radius;
        - elastic reflection of the NORMAL component of the velocity.
      => a ball can never end a frame on the other side of a wall.
      */

      var [obji, objj] = objj_obji(i,j)
      var [obj, wall] = find_obj_wall(objj,obji)               // identify ball / wall

      var n = new THREE.Vector3().copy(wall.orientation)       // wall normal
      var nlen = n.length()
      if (nlen === 0){ return }
      n.divideScalar(nlen)                                     // normalized

      //--- lateral footprint (in the wall plane): is the ball facing the wall?
      // Tested over the WHOLE step (start AND end), not only at the arrival point: the
      // crossing test below is continuous, this one must be too. A ball travelling
      // diagonally into a corner leaves the lateral span of the wall during the very step
      // it crosses its plane; judging only on the final position let it through — that is
      // how balls escaped through the corners (measured: 8 escapes, 8 of them at a corner).
      var vec_lat = new THREE.Vector3().crossVectors(new THREE.Vector3(0,0,1), n).normalize()
      var wl = wall.position.dot(vec_lat)
      var lat = Math.abs(obj.position.dot(vec_lat) - wl)
      var lat_prev = obj._ppos ? Math.abs(obj._ppos.dot(vec_lat) - wl) : lat
      var rad = (obj.radius !== undefined) ? obj.radius : dist_inter_wall_obj
      if (Math.min(lat, lat_prev) > wall.width/2 + rad){ return }   // outside the wall -> no collision

      //--- signed distances to the plane (before / after the step)
      var contact = rad + (wall.thickness ? wall.thickness/2 : 0)  // ball surface flush with the wall
      var wp = wall.position.dot(n)
      var sd_now  = obj.position.dot(n) - wp
      var sd_prev = obj._ppos ? (obj._ppos.dot(n) - wp) : sd_now
      var crossed = (sd_prev > 0) !== (sd_now > 0)             // side change = crossing
      if (!crossed && Math.abs(sd_now) >= contact){ return }   // neither crossing nor contact

      //--- side to preserve = the one BEFORE the step (the inside of the box)
      var side = (sd_prev !== 0) ? Math.sign(sd_prev) : (Math.sign(sd_now) || 1)
      obj.position.addScaledVector(n, side*contact - sd_now)   // reposition at 'contact' from the plane, correct side
      var vn = obj.speed.dot(n)
      obj.speed.addScaledVector(n, side*Math.abs(vn) - vn)     // send the normal velocity back inward (elastic)
      check_change_color(obj, 0xff0000)

}

function conditions_interaction_obj_plane(i,j){

      /*
      Conditions for interaction obj plane
      */

      var [obji, objj] = objj_obji(i,j)
      var cnd1 = objj.type == 'wall_box' | obji.type == 'wall_box'
      var cnd2 = objj.type != obji.type
      var cnd3 = (objj.type != 'pawn') & (obji.type !='pawn')

      return [cnd1, cnd2, cnd3]

}

// ---- Bounce of balls on solid boxes (cubes/blocks): sphere-box collision ----

// Solid parallelepipeds -> bounce on the 6 faces. 'wall' (simple wall, key 'n') and
// 'square_pillar' are in here too: unlike 'wall_box' they are not in list_moving_objects
// and have no .orientation, so the sphere-box path is what makes the balls bounce on them.
var SOLID_BOX_TYPES = ['simple_cube', 'pavement', 'cube_mult_tex', 'wall', 'square_pillar']
function is_solid_box(o){ return o && SOLID_BOX_TYPES.indexOf(o.type) >= 0 }

function is_solid_track(o){

      /*
      A track segment that the balls must bounce off. Same criterion as is_track_segment (the
      explicit 'is_track' flag), inlined so the physics stays independent of track_interact.js.
      Unchecking « solide » in its context menu sets track_solid = false.

      A track goes through the sphere-BOX path and NOT through the wall path of a box: the
      latter is an infinite vertical plane (deliberately — nothing must escape an enclosure),
      which would make the height meaningless. As a real box, a low track is flown over and a
      high one is rolled on.

      The criterion must NOT be guessed from the shape: the boxes of the old scenes have walls
      without a box_id, and taking them for track slabs turned them into finite boxes the balls
      could fly over.
      */

      return !!o && o.is_track === true
             && o.track_solid !== false && o.height > 0 && !o.del

}

function interaction_obj_cube(ball, cube){

      /*
      Bounce of a ball on a solid box (cube/block). We work in the LOCAL frame
      of the cube (handles its rotation): we find the point of the box closest to the
      center of the ball; if it's within one radius, we de-penetrate the ball along
      the face normal and reflect the normal component of its velocity (immobile
      wall, elastic bounce — like the ground/the walls).
      */

      if (!ball || ball.type !== 'sphere' || ball.blocked){ return }
      var R = (ball.radius !== undefined) ? ball.radius : collision_radius(ball)
      var hx = cube.thickness/2, hy = cube.width/2, hz = cube.height/2   // CubeGeometry(thickness, width, height)

      // Cheap conservative reject BEFORE the matrix inverse below: outside the bounding sphere of
      // the box (+R) there can be no contact. This loop is O(balls × boxes) and a track adds one
      // box per segment, so most pairs must cost nothing.
      var br = Math.sqrt(hx*hx + hy*hy + hz*hz) + R
      if (ball.position.distanceToSquared(cube.position) > br*br){ return }

      cube.updateMatrixWorld()                                    // matrix up to date (the cube is draggable with the mouse)
      var local = cube.worldToLocal(ball.position.clone())        // ball center in the cube frame
      var cx = Math.max(-hx, Math.min(hx, local.x))               // closest point on the box (clamp)
      var cy = Math.max(-hy, Math.min(hy, local.y))
      var cz = Math.max(-hz, Math.min(hz, local.z))
      var dx = local.x - cx, dy = local.y - cy, dz = local.z - cz
      var d2 = dx*dx + dy*dy + dz*dz
      if (d2 >= R*R){ return }                                    // no contact

      var nlx, nly, nlz, push
      if (d2 > 1e-9){                                             // center OUTSIDE the box: normal = toward the ball
            var d = Math.sqrt(d2)
            nlx = dx/d; nly = dy/d; nlz = dz/d
            push = R - d
      } else {                                                   // center INSIDE the box: exit through the nearest face
            var px = hx - Math.abs(local.x), py = hy - Math.abs(local.y), pz = hz - Math.abs(local.z)
            if (px <= py && px <= pz){ nlx = (local.x < 0 ? -1 : 1); nly = 0; nlz = 0; push = px + R }
            else if (py <= pz){        nlx = 0; nly = (local.y < 0 ? -1 : 1); nlz = 0; push = py + R }
            else {                     nlx = 0; nly = 0; nlz = (local.z < 0 ? -1 : 1); push = pz + R }
      }
      var n = new THREE.Vector3(nlx, nly, nlz).applyQuaternion(cube.quaternion).normalize()  // normal LOCAL -> WORLD
      ball.position.addScaledVector(n, push)                     // de-penetration: ball brought back to the surface
      var vn = ball.speed.dot(n)
      if (vn < 0){                                               // elastic reflection if the ball is entering
            // The de-penetration moved the ball by push·n.z in z: that gravitational work has to
            // be paid by the rebound. Without this, a ball resting on a slab vibrates on the spot
            // and heats the whole scene — same trap as ground_bounce.
            var g = gravity_ok ? GRAVITY_Z : 0
            var v2 = vn*vn - 2*g*push*n.z
            ball.speed.addScaledVector(n, (v2 > 0 ? Math.sqrt(v2) : 0) - vn)   // v·n -> +sqrt(...)
      }
      check_change_color(ball, 0xff0000)

}

function bounce_balls_on_cubes(){

      /*
      Bounces all balls off all solid boxes (cubes/blocks).
      The cubes are NOT in list_moving_objects (they stay static and draggable
      with the mouse): we iterate over them from `objects`. O(balls × cubes) — few cubes.
      */

      var cubes = []
      for (var k in objects){ if ((is_solid_box(objects[k]) && !objects[k].del) || is_solid_track(objects[k])){ cubes.push(objects[k]) } }
      if (!cubes.length){ return }
      for (var i in list_moving_objects){
            var ball = list_moving_objects[i]
            if (ball.type !== 'sphere' || ball.blocked){ continue }
            for (var c = 0; c < cubes.length; c++){ interaction_obj_cube(ball, cubes[c]) }
      }

}


function attraction(i,j,dist){

      if (one_over_r2){

        var [obji, objj] = objj_obji(i,j)
        var vec_attract_interact = new THREE.Vector3()
        vec_attract_interact.subVectors(obji.position, objj.position) // vector from O to 1 ..
        objj.speed.addScaledVector(vec_attract_interact, attract_strength_one_over_r2/dist**2)
        obji.speed.addScaledVector(vec_attract_interact, -attract_strength_one_over_r2/dist**2)

      }
}

function collision_radius(o){

      /*
      Collision radius of an object: its actual radius if it has one (spheres),
      otherwise fall back to dist_min_center_center/2 (compat. old objects without .radius).
      */

      return (o.radius !== undefined) ? o.radius : dist_min_center_center/2

}

function collision(i,j,dist){

      /*
      Collision interaction: contact when the center-center distance drops below the
      SUM OF the actual RADII of the two balls (hard spheres), rather than below a
      fixed constant.
      */

      var [obji, objj] = objj_obji(i,j)
      var contact = collision_radius(obji) + collision_radius(objj)
      if (dist < contact){
            check_change_color(obji,0xff0000)
            check_change_color(objj,0xff0000)
            change_speed_after_center_center_collision(i,j)  // physical interaction
        } // end if dist

}

function interaction_center_center(i,j){

      /*
      Interaction center to center
      */

      var [obji, objj] = objj_obji(i,j)
      var dist = getDistance(obji, objj) // distance center-center
      collision(i,j,dist)  // collision interaction (impulsive)
      // attraction: moved to compute_accelerations (smooth force integrated in Verlet)

}

function interaction_between_ij(i,j){

      /*
      Change color to red in case of interaction
      */

      var [cnd1, cnd2, cnd3] = conditions_interaction_obj_plane(i,j)
      if ( cnd1 & cnd2 &cnd3 ){ interaction_obj_plane(i,j) }   // interaction between object and plane.  .
      else { interaction_center_center(i,j) } // // interaction center to center

}

function comment_harmonic(vec_harm_interact, lphi0, lphi1,text){

      alert(text)
      alert("____lphi0.speed.x " + lphi0.speed.x)
      alert("____lphi1.speed.x " + lphi1.speed.x)
      alert("vec_harm_interact.x " + vec_harm_interact.x)

}

function check_movement_spring(new_spring){

      /*
      Check spring's values
      */

      var speedx = new_spring.speed.x
      var speedy = new_spring.speed.y
      $('#curr_func').text( Math.round(speedx,1) + '___' + Math.round(speedy,1) )

}

function change_spring(obj){

      /*
      Change the orientation, position and length of the spring
      */

      var new_spring = obj[2]
      new_spring.position.copy(obj[0].matrixWorld.getPosition()); // stick spring to object..
      var new_spring_scale = getDistance(obj[0], obj[1])/420
      new_spring.scale.set(1,1,new_spring_scale)
      new_spring.lookAt(obj[1].position)
      // new_spring.geometry.radius = radius_spring
      // new_spring.geometry.verticesNeedUpdate = true;
      //new_spring.setGeometry('TubeGeometry', { radius: radius_spring });

      // scene.remove(myMesh);
      // myMesh.geometry.dispose();
      // myMesh.material.dispose();
      // myMesh = undefined;

}

function change_elastic(obj){

      /*
      Change the orientation, position and length of the elastic
      */

      var new_elastic = obj[2]
      if (!new_elastic){ return }                 // spring with no visual: the shear and bending
                                                  // springs of a tissue are internal, drawing them
                                                  // would hide the mesh under a web of tubes
      new_elastic.position.copy(obj[0].position); // stick spring to object (local position = world, non-nested objects)
      var new_elastic_scale = getDistance(obj[0], obj[1])/420
      new_elastic.scale.set(1,1,new_elastic_scale)
      new_elastic.lookAt(obj[1].position)

}

function update_all_elastics(){

      /*
      Realigns all springs/elastics on the current position of the balls.
      Called each frame (including during a drag, with animation stopped)
      so that the chain visually follows the moved balls.
      */

      for (var i in list_paired_harmonic){
            change_elastic(list_paired_harmonic[i])
      }

}

function interact_harmonic_vectors(i){

      /*
      Vectors for harmonic interaction
      Taking in account if length of equilibrium.. (lenght_spring)
      */

      var vec_harm_interact = new THREE.Vector3()
      var lphi0 = list_paired_harmonic[i][0]
      var lphi1 = list_paired_harmonic[i][1]
      vec_harm_interact.subVectors(lphi1.position, lphi0.position) // vector from O to 1 ..
      ///////change_spring(list_paired_harmonic[i])
      var l0 = (list_paired_harmonic[i].rest_length !== undefined) ? list_paired_harmonic[i].rest_length : lenght_spring
      var diff_length = vec_harm_interact.length() - l0            // compare lengths
      vec_harm_interact = vec_harm_interact.normalize().multiplyScalar( diff_length )
      //alert("diff_length is " + diff_length)
      // alert('vec_harm_interact.x ' + vec_harm_interact.x)
      // alert('vec_harm_interact.y ' + vec_harm_interact.y)
      change_elastic(list_paired_harmonic[i])

      return [vec_harm_interact, lphi0, lphi1]
}

function interaction_harmonic_between_pairs(){

      /*
      Harmonic interaction
      */

      for (var i in list_paired_harmonic){
            var [vec_harm_interact, lphi0, lphi1] = interact_harmonic_vectors(i)
            //-------- Change the speeds
            lphi0.speed.addScaledVector(vec_harm_interact,harmonic_const)  // change speed of first pair element..
            lphi1.speed.addScaledVector(vec_harm_interact,-harmonic_const)  // change speed of second pair element..
      }

}

function permitted_interaction(index){

      /*
      Permitted index
      */

      obj = list_moving_objects[index]
      for (var i in list_forbid_obj_for_interact){
          if (obj.type != list_forbid_obj_for_interact[i]){ continue }
          else{ return false }
      } // end for
      return true
}

function allow_interaction_ij(i,j){

      /*
      Allow the interaction betwwen objects i and j
      */

      return permitted_interaction(i) & permitted_interaction(j)

}

function interactions_between_objects(){

      /*
      Impulsive interactions (not derived from a smooth potential):
          * object-wall bounce
          * elastic center-center collision
      (springs and attraction are handled as accelerations -> compute_accelerations)
      */

      list_interact = []
      if (list_moving_objects.length > 0){
          if (use_cell_lists){ interactions_between_objects_grid() }   // O(n): spatial grid
          else {
              for (var i=0; i< list_moving_objects.length; i++){       // O(n²): all pairs (exact reference)
                    for (var j=i+1; j <  list_moving_objects.length; j++){
                          if ( allow_interaction_ij(i,j) ) { interaction_between_ij(i,j) } // i j interaction
                      } // end for j
                } // end for i
          }
      } // end if in moving_objects
      // (no more pink/red recoloring: we preserve the objects' colors)

}

// 3D "half-neighborhood" stencil: the current cell + 13 "forward" cells.
// Sweeping these 14 offsets for each cell visits each pair of adjacent cells
// exactly once (the reverse offset is never in the list) -> no duplicate pair.
var HALF_NEIGHBORS = [
      [0,0,0],
      [1,0,0],
      [-1,1,0],[0,1,0],[1,1,0],
      [-1,-1,1],[0,-1,1],[1,-1,1],
      [-1,0,1],[0,0,1],[1,0,1],
      [-1,1,1],[0,1,1],[1,1,1]
]

function interactions_between_objects_grid(){

      /*
      O(n) version of the impulsive interactions via "cell lists" (spatial grid).
      Physically IDENTICAL to the double loop: we call the SAME functions
      (interaction_center_center / interaction_between_ij), only the pair
      filtering changes — two balls are tested only if a contact is geometrically
      possible (same cell or neighboring cell).

        * balls ↔ balls: filtered by the grid (contact = R_i + R_j);
        * walls (wall_box): too large for a uniform grid -> objects × walls loop.
      */

      var objs = list_moving_objects
      var n = objs.length

      // 1) separate walls / non-walls and compute the max collision radius (sizes the cell)
      var wall_idx = [], cell_idx = [], rmax = 0
      for (var i=0; i<n; i++){
            if (objs[i].type === 'wall_box'){ wall_idx.push(i) }
            else {
                  cell_idx.push(i)
                  var r = collision_radius(objs[i])
                  if (r > rmax){ rmax = r }
            }
      }

      // 2) place the non-walls into the grid. Cell = 2·rmax: guarantees that any pair
      //    in contact (dist < R_i+R_j <= 2·rmax) falls into at most neighboring cells.
      var cell = (rmax > 0) ? 2*rmax : dist_min_center_center
      var inv = 1 / cell
      var grid = new Map()
      for (var k=0; k<cell_idx.length; k++){
            var o = objs[cell_idx[k]]
            o._cx = Math.floor(o.position.x*inv)
            o._cy = Math.floor(o.position.y*inv)
            o._cz = Math.floor(o.position.z*inv)
            var key = o._cx + ',' + o._cy + ',' + o._cz
            var bucket = grid.get(key)
            if (!bucket){ bucket = []; grid.set(key, bucket) }
            bucket.push(cell_idx[k])
      }

      // 3) ball ↔ ball pairs: current cell + 13 "forward" neighbors
      for (var k=0; k<cell_idx.length; k++){
            var ia = cell_idx[k], o = objs[ia]
            for (var s=0; s<HALF_NEIGHBORS.length; s++){
                  var off = HALF_NEIGHBORS[s]
                  var bucket = grid.get((o._cx+off[0]) + ',' + (o._cy+off[1]) + ',' + (o._cz+off[2]))
                  if (!bucket){ continue }
                  var same_cell = (off[0]===0 && off[1]===0 && off[2]===0)
                  for (var b=0; b<bucket.length; b++){
                        var ib = bucket[b]
                        if (same_cell){ if (ib <= ia){ continue } }   // same cell: each pair only once
                        var i = (ia < ib) ? ia : ib, j = (ia < ib) ? ib : ia
                        if ( allow_interaction_ij(i,j) ){ interaction_center_center(i,j) }  // both non-walls -> center-center
                  }
            }
      }

      // 4) walls: few in number -> direct walls × balls loop (ball-wall bounces)
      for (var w=0; w<wall_idx.length; w++){
            for (var k=0; k<cell_idx.length; k++){
                  var i = (wall_idx[w] < cell_idx[k]) ? wall_idx[w] : cell_idx[k]
                  var j = (wall_idx[w] < cell_idx[k]) ? cell_idx[k] : wall_idx[w]
                  if ( allow_interaction_ij(i,j) ){ interaction_between_ij(i,j) }
            }
      }

}

function initialize_energies(){


      /*
      Energies initialization
      */

      tot_energy = 0
      elast_energy = 0
      kin_energy = 0
      grav_energy = 0
      attract_energy = 0

}

function attraction_potential_energy(){

      /*
      SOFTENED Newtonian gravity potential energy (consistent with accel_attraction):
      U = - Σ G·m_i·m_j / √(r² + ε²)   (Plummer softening, ε = attract_softening).
      */

      // Short-circuit: this sum is O(n²) and serves ONLY the energy graph.
      // Graph hidden -> no reason to compute it (U=0, only affects #curr_func, hidden).
      if (!show_energy_graph){ return 0 }

      var U = 0
      if (one_over_r2 && list_moving_objects.length > 1){
            for (var i=0; i< list_moving_objects.length; i++){
                  for (var j=i+1; j< list_moving_objects.length; j++){
                        if ( allow_interaction_ij(i,j) ){
                              var [cnd1, cnd2, cnd3] = conditions_interaction_obj_plane(i,j)
                              if ( !(cnd1 & cnd2 & cnd3) ){                 // center-center pairs (like accel_attraction)
                                    var oi = list_moving_objects[i], oj = list_moving_objects[j]
                                    var dist = getDistance(oi, oj)
                                    var soft = Math.sqrt(dist*dist + attract_softening*attract_softening)  // √(r²+ε²)
                                    U += - attract_strength_one_over_r2 * oi.mass * oj.mass / soft
                              }
                        }
                  }
            }
      }
      return U

}

function energy_calculation(){

      /*
      Energies calculations
      */

      initialize_energies()
      for (var i in list_moving_objects){                                  // kinetic + uniform gravity (z) of the moving objects
            var obj = list_moving_objects[i]
            if (obj.blocked){ continue }                                   // static objects (walls, anchors) excluded
            if (list_forbid_obj_for_interact.indexOf(obj.type) == -1){     // object with mass (not spring/elastic)
                  kin_energy += 0.5*obj.mass*obj.speed.dot(obj.speed)
                  grav_energy += obj.mass*9.81*obj.position.z*0.1
            }
      }
      for (var k in list_paired_harmonic){                                 // spring elastic energy: ½·k·(L-L0)²
            var l0k = (list_paired_harmonic[k].rest_length !== undefined) ? list_paired_harmonic[k].rest_length : lenght_spring
            var dx = getDistance(list_paired_harmonic[k][0], list_paired_harmonic[k][1]) - l0k
            var kc = (list_paired_harmonic[k].k_spring !== undefined) ? list_paired_harmonic[k].k_spring : harmonic_const
            elast_energy += 0.5 * kc * dx * dx
      }
      attract_energy = attraction_potential_energy()                       // Newtonian gravity PE (pairs)
      grav_energy += attract_energy                                        // gravity = uniform (z) + Newtonian
      tot_energy = elast_energy + kin_energy + grav_energy

      return [elast_energy, kin_energy, grav_energy, tot_energy]
}

function max_energies_and_text(){

      /*
      Max  values for energy
      */

      if (max_kin < kin_energy){max_kin = kin_energy}
      if (max_elast < elast_energy){max_elast = elast_energy}
      var txt_max_kin = ' __ max kinet = ' +  Math.round(max_kin,2)
      var txt_max_elast = ' __ max elast = ' +  Math.round(max_elast,2)

      return [txt_max_kin, txt_max_elast]
}

function energies_and_text(){

      /*

      */

      var txt_elast = ' _ elast = ' +  Math.round(elast_energy,2)
      var txt_grav = ' _ grav = ' +  Math.round(grav_energy,2)
      var txt_kin = ' _ kinet = ' +  Math.round(kin_energy,2)
      var txt_tot = ' _ tot = ' +  Math.round(tot_energy,2)

      return [txt_elast, txt_grav, txt_kin, txt_tot]

}

function calculate_total_energy(){

      /*
      Total energy of the system
      */

      var [elast_energy, kin_energy, grav_energy, tot_energy] = energy_calculation()
      var [txt_elast, txt_grav, txt_kin, txt_tot] = energies_and_text()
      var [txt_max_kin,txt_max_elast] = max_energies_and_text()
      //$('#curr_func').text( txt_elast + txt_kin + txt_grav + txt_tot )
      $('#curr_func').text( txt_max_elast + txt_max_kin + txt_grav + txt_tot )
      record_energy()                                        // time graph (if enabled)
      draw_velocity_hist()                                   // velocity histogram (if enabled)
      draw_altitude_hist()                                   // altitude histogram (if enabled)
      record_trajectories()                                  // trajectories + MSD (if enabled)

}

//===================================================================== Energy graph

var energy_hist = { tot: [], kin: [], pot: [] }
var ENERGY_HIST_MAX = 400

function record_energy(){

      /*
      Stores the current energy and redraws the graph (only if enabled).
      */

      if (!show_energy_graph){ return }
      energy_hist.tot.push(tot_energy)
      energy_hist.kin.push(kin_energy)
      energy_hist.pot.push(grav_energy + elast_energy)        // potential = gravity (uniform+Newton) + elastic
      if (energy_hist.tot.length > ENERGY_HIST_MAX){
            energy_hist.tot.shift(); energy_hist.kin.shift(); energy_hist.pot.shift()
      }
      draw_energy_graph()

}

function fmt_energy(v){                                       // compact format of an energy value

      var a = Math.abs(v)
      if (a !== 0 && (a >= 1e5 || a < 1e-2)){ return v.toExponential(1) }
      if (a >= 100){ return v.toFixed(0) }
      return v.toFixed(1)

}

// ===================== Monitoring windows: observation chrono + saved-figure freeze =====================
// Each window can (a) auto-save + pause when sim_time reaches an observation target (mon_chrono),
// and (b) DISPLAY a saved dated run frozen (mon_view) instead of the live data. Saved figures live
// in the shared per-scene library (report_state.library.runs) built for the Report panel.
var MON_WINDOWS = {
      traj:   { plots:['xy','z','v','msd'] },                 // multi-canvas window (traj_canvas / z_canvas / msd_canvas / v_canvas)
      energy: { plots:['energy'], canvas:'energy_graph' },
      vel:    { plots:['vhist'],  canvas:'velocity_hist' },
      alt:    { plots:['zhist'],  canvas:'altitude_hist' }
}
var mon_chrono = { traj:null, energy:null, vel:null, alt:null }   // observation target sim_time (u.a.) or null
var mon_fired  = { traj:false, energy:false, vel:false, alt:false }  // target already reached this run (re-armed on Reset)
var mon_view   = { traj:null, energy:null, vel:null, alt:null }      // selected saved run (frozen) or null = live

function _mon_scene(){ return (typeof report_scene_key === 'function') ? report_scene_key() : '' }
function _mon_frozen_plot(canvasId, plot, run){                  // render one saved plot onto its window canvas
      var cv = document.getElementById(canvasId); if (!cv){ return }
      var ctx = cv.getContext('2d'); ctx.clearRect(0, 0, cv.width, cv.height)
      var series = (run && run.plots && run.plots[plot] && typeof report_series_from_run === 'function')
            ? report_series_from_run(run, plot, _mon_scene(), (typeof _fmt_run_date === 'function' ? _fmt_run_date(run.ts) : '')) : []
      if (series.length && typeof report_plot_figure === 'function'){ report_plot_figure(cv, plot, series) }
      else { ctx.fillStyle = '#999'; ctx.font = '11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('no data', cv.width/2, cv.height/2) }
}
function mon_draw_frozen(w){                                     // draw a window entirely from its selected saved run
      var run = mon_view[w]; if (!run){ return }
      if (w === 'traj'){
            if (traj_show.xy){  _mon_frozen_plot('traj_canvas', 'xy',  run) }
            if (traj_show.z){   _mon_frozen_plot('z_canvas',    'z',   run) }
            if (traj_show.msd){ _mon_frozen_plot('msd_canvas',  'msd', run) }
            if (traj_show.v){   _mon_frozen_plot('v_canvas',    'v',   run) }
      } else { _mon_frozen_plot(MON_WINDOWS[w].canvas, MON_WINDOWS[w].plots[0], run) }
}
function mon_update_chrono_display(){                            // fill each window's chrono field per its state
      for (var w in MON_WINDOWS){
            var inp = document.querySelector('.mon-chrono[data-win="' + w + '"]')
            if (!inp || inp === document.activeElement){ continue }   // don't fight the user while they type
            if (mon_view[w]){                                    // viewing a saved figure -> show the ELAPSED sim-time it took
                  var t = (typeof mon_view[w].t === 'number') ? mon_view[w].t : null
                  inp.value = (t != null) ? mon_fmt_hms(t) : ''
                  inp.title = 'elapsed observation time of this saved figure'
            } else if (mon_chrono[w] != null){                   // armed -> COUNTDOWN (remaining time)
                  var rem = mon_chrono[w] - (typeof sim_time !== 'undefined' ? sim_time : 0)
                  inp.value = mon_fmt_hms(rem < 0 ? 0 : rem)
                  inp.title = 'observation time (h:m:s) — auto-save + pause when reached'
            } else {                                             // live, no limit
                  inp.value = ''
                  inp.title = 'observation time (h:m:s) — auto-save + pause when reached'
            }
      }
}
function mon_chrono_tick(){                                      // called each frame after sim_time advances
      mon_update_chrono_display()                               // tick the countdown
      for (var w in mon_chrono){
            if (mon_chrono[w] != null && !mon_fired[w] && sim_time >= mon_chrono[w]){
                  mon_fired[w] = true
                  if (typeof report_library_capture === 'function'){ report_library_capture() }   // save this run (all plots) to the library
                  scene_animation_ok = false                                                       // "observation finished" -> pause
                  if (typeof color_toggle === 'function'){ color_toggle('scene_animation_ok') }    // update the play/pause indicator
                  if (typeof mon_refresh_saved === 'function'){ setTimeout(mon_refresh_saved, 400) }   // the new dated run appears in the selects
            }
      }
}

function draw_energy_graph(){

      if (mon_view.energy){ mon_draw_frozen('energy'); return }   // a saved figure is displayed -> skip the live graph
      var cv = document.getElementById('energy_graph')
      if (!cv){ return }
      var ctx = cv.getContext('2d')
      var W = cv.width, H = cv.height
      ctx.clearRect(0, 0, W, H)
      var n = energy_hist.tot.length
      var ghosts = (typeof exp_visible_runs === 'function') ? exp_visible_runs().filter(function(r){ return r.energy && r.energy.tot.length > 1 }) : []
      if (n < 2 && !ghosts.length){ return }
      var ML = 48, MT = 6, MB = 6                             // margins (left = axis labels)
      var plotW = W - ML, plotH = H - MT - MB
      //--- automatic vertical scale over the 3 curves
      var lo = Infinity, hi = -Infinity
      function scan(a){ for (var k=0;k<a.length;k++){ if (a[k]<lo) lo=a[k]; if (a[k]>hi) hi=a[k] } }
      scan(energy_hist.tot); scan(energy_hist.kin); scan(energy_hist.pot)
      for (var g=0; g<ghosts.length; g++){ scan(ghosts[g].energy.tot); scan(ghosts[g].energy.kin); scan(ghosts[g].energy.pot) }
      if (lo === hi){ hi = lo + 1; lo = lo - 1 }
      var pad = (hi - lo) * 0.1; lo -= pad; hi += pad
      function X(i){ return ML + i / (ENERGY_HIST_MAX - 1) * plotW }
      function Y(v){ return MT + (1 - (v - lo) / (hi - lo)) * plotH }
      //--- grid + numeric ticks (Y axis = energy, arbitrary units)
      ctx.font = '10px sans-serif'; ctx.fillStyle = '#666'
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
      var NT = 4
      for (var t=0; t<=NT; t++){
            var val = hi - (hi - lo) * t / NT
            var y = Y(val)
            ctx.strokeStyle = '#eee'; ctx.lineWidth = 1
            ctx.beginPath(); ctx.moveTo(ML, y); ctx.lineTo(W, y); ctx.stroke()
            ctx.fillText(fmt_energy(val), ML - 4, y)
      }
      //--- zero line (marked) if it's within the range
      if (lo < 0 && hi > 0){
            ctx.strokeStyle = '#bbb'; ctx.lineWidth = 1
            ctx.beginPath(); ctx.moveTo(ML, Y(0)); ctx.lineTo(W, Y(0)); ctx.stroke()
      }
      //--- curves
      function line(a, color){
            ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 1.5
            for (var i=0;i<a.length;i++){ var x = X(i), y = Y(a[i]); if (i === 0){ ctx.moveTo(x, y) } else { ctx.lineTo(x, y) } }
            ctx.stroke()
      }
      for (var g=0; g<ghosts.length; g++){                    // the Experiment tab's kept runs, faded, under the live ones
            line(ghosts[g].energy.pot, 'rgba(30,136,229,0.3)')
            line(ghosts[g].energy.kin, 'rgba(229,57,53,0.3)')
            line(ghosts[g].energy.tot, 'rgba(0,0,0,0.3)')
      }
      line(energy_hist.pot, '#1e88e5')   // potential (blue)
      line(energy_hist.kin, '#e53935')   // kinetic (red)
      line(energy_hist.tot, '#000000')   // total (black)

}

//===================================================================== Velocity histogram

var VELO_HIST_BINS = 20                                       // number of |v| bins
var velo_win = null                                          // observation window {vlo,vhi} in |v| (set by the triangles), or null = auto 0 -> vmax
var velo_cwin = null                                         // observation window {clo,chi} on the COUNT axis, or null = auto 0 -> cmax
var velo_view = null                                         // last histogram geometry {L,T,W,H,vlo,vhi,clo,chi} (pixel <-> value)
var velo_hover = null                                        // hovered handle: 'left' | 'right' | 'top' | 'bottom' | null (triangle shows only on hover)
var velo_drag = null                                         // active handle drag (deferred: axis changes only on release)
var _velo_hist_setup = false

function velocity_objects(){                                  // moving massive objects (same exclusions as the kinetic energy)
      var a = []
      for (var i in list_moving_objects){
            var obj = list_moving_objects[i]
            if (obj.blocked){ continue }
            if (list_forbid_obj_for_interact.indexOf(obj.type) != -1){ continue }
            a.push(obj)
      }
      return a
}

function collect_speeds(){

      /*
      Speed magnitudes of the moving massive objects, filtered by the histogram's color
      select (velo_color_filter = 'all' -> all of them).
      */

      var a = velocity_objects(), speeds = []
      for (var i=0;i<a.length;i++){
            if (velo_color_filter !== 'all' && obj_hex(a[i]) !== velo_color_filter){ continue }
            speeds.push(Math.sqrt(a[i].speed.dot(a[i].speed)))
      }
      return speeds

}

function refresh_velo_color_options(){                        // velocity histogram: color counted
      velo_color_filter = refresh_color_select('velo_color_sel', velocity_objects(), velo_color_filter)
}

//===================================================================== 3D velocity arrows (show_speeds)

var speed_arrows = []                                        // active arrows: list of { obj, arrow }
var SPEED_ARROW_SCALE = 1.0                                  // arrow length = |v| * scale (adjustable)
var SPEED_ARROW_COLOR = 0x00b0ff                             // light blue

function speed_arrow_objects(){                              // moving objects carrying a velocity (same exclusions as the kinetic energy)
      var res = []
      for (var i in list_moving_objects){
            var obj = list_moving_objects[i]
            if (obj.blocked){ continue }
            if (list_forbid_obj_for_interact.indexOf(obj.type) != -1){ continue }
            if (!obj.speed){ continue }
            res.push(obj)
      }
      return res
}

function clear_speed_arrows(){                               // removes all arrows from the scene
      for (var i=0;i<speed_arrows.length;i++){
            scene.remove(speed_arrows[i].arrow)
            if (speed_arrows[i].obj){ speed_arrows[i].obj._speed_arrow = null }
      }
      speed_arrows = []
}

function update_speed_arrows(){

      /*
      Draws/updates a 3D velocity arrow on each moving object (called each frame
      from render()). The arrows are NOT added to objects[]: neither selectable nor persisted.
      */

      if (!show_speeds){ if (speed_arrows.length){ clear_speed_arrows() } return }

      var objs = speed_arrow_objects()
      var present = {}
      for (var k=0;k<objs.length;k++){
            var obj = objs[k]
            present[obj.id] = true                          // .id: unique THREE identifier
            var v = obj.speed
            var len = Math.sqrt(v.x*v.x + v.y*v.y + v.z*v.z)
            var arrow = obj._speed_arrow
            if (len < 1e-6){                                 // zero velocity -> no direction: hide the arrow
                  if (arrow){ arrow.visible = false }
                  continue
            }
            var dir = new THREE.Vector3(v.x, v.y, v.z).multiplyScalar(1/len)
            var alen = len * SPEED_ARROW_SCALE
            if (!arrow){
                  arrow = new THREE.ArrowHelper(dir, obj.position.clone(), alen, SPEED_ARROW_COLOR,
                                                Math.min(alen*0.25, 30), Math.min(alen*0.15, 18))
                  scene.add(arrow)
                  obj._speed_arrow = arrow
                  speed_arrows.push({ obj: obj, arrow: arrow })
            } else {
                  arrow.visible = true
                  arrow.position.copy(obj.position)
                  arrow.setDirection(dir)
                  arrow.setLength(alen, Math.min(alen*0.25, 30), Math.min(alen*0.15, 18))
            }
      }
      //--- remove the arrows of objects that disappeared or became ineligible
      for (var i = speed_arrows.length - 1; i >= 0; i--){
            var rec = speed_arrows[i]
            if (!present[rec.obj.id]){
                  scene.remove(rec.arrow)
                  if (rec.obj){ rec.obj._speed_arrow = null }
                  speed_arrows.splice(i, 1)
            }
      }
}

function draw_velocity_hist(){

      /*
      (Instantaneous) histogram of the distribution of speed magnitudes.
      X axis = |v|, Y axis = number of objects per bin.
      The |v| range shown is the OBSERVATION WINDOW (velo_win, set by the triangle handles) or,
      by default, 0 -> current max. Binning is done over that window with a FIXED number of bins
      (VELO_HIST_BINS) -> a smaller window keeps the same bin count = finer resolution.
      Same mechanism as the altitude histogram, turned by 90 degrees: here the adjusted axis is
      the horizontal one, so the two triangles sit on the |v| axis instead of the z axis.
      */

      if (!show_velocity_hist){ return }
      if (mon_view.vel){ mon_draw_frozen('vel'); return }         // a saved figure is displayed -> skip the live histogram
      var cv = document.getElementById('velocity_hist')
      if (!cv){ return }
      setup_velo_hist_handles()                               // |v|-axis window handles (idempotent)
      refresh_velo_color_options()                            // updates the color select if the scene's colors have changed
      var ctx = cv.getContext('2d')
      var W = cv.width, H = cv.height
      ctx.clearRect(0, 0, W, H)
      var speeds = collect_speeds()
      var n = speeds.length
      ctx.font = 'bold 11px sans-serif'; ctx.fillStyle = '#333'
      ctx.textAlign = 'right'; ctx.textBaseline = 'top'
      if (n === 0){
            velo_view = null
            ctx.fillText('N = 0', W - 4, 2); return
      }
      //--- max speed -> default upper bound
      var vmax = 0
      for (var k=0;k<n;k++){ if (speeds[k] > vmax) vmax = speeds[k] }
      var exp_r = (typeof exp_range === 'function') ? exp_range('v', velo_color_filter) : null   // kept runs of the Experiment tab
      if (exp_r && exp_r.hi > vmax){ vmax = exp_r.hi }
      if (vmax <= 0){ vmax = 1 }
      //--- displayed observation window (triangles) or auto range
      var vlo = velo_win ? velo_win.vlo : 0, vhi = velo_win ? velo_win.vhi : vmax
      if (vhi <= vlo){ vhi = vlo + 1 }
      //--- bins over the WINDOW, fixed count -> smaller window = finer resolution
      var bins = new Array(VELO_HIST_BINS).fill(0), nwin = 0
      for (var k=0;k<n;k++){
            var s = speeds[k]; if (s < vlo || s > vhi){ continue }   // outside the observation window -> not counted
            var b = Math.floor((s - vlo) / (vhi - vlo) * VELO_HIST_BINS)
            if (b >= VELO_HIST_BINS){ b = VELO_HIST_BINS - 1 } if (b < 0){ b = 0 }
            bins[b]++; nwin++
      }
      var cmax = 0
      for (var b=0;b<VELO_HIST_BINS;b++){ if (bins[b] > cmax) cmax = bins[b] }
      var exp_series = (typeof exp_hist_series === 'function') ? exp_hist_series('v', velo_color_filter, VELO_HIST_BINS, vlo, vhi) : []
      for (var r=0;r<exp_series.length;r++){ for (var b=0;b<VELO_HIST_BINS;b++){ if (exp_series[r][b] > cmax) cmax = exp_series[r][b] } }
      if (cmax <= 0){ cmax = 1 }
      //--- displayed count window (vertical triangles) or auto 0 -> cmax
      var clo = velo_cwin ? velo_cwin.clo : 0, chi = velo_cwin ? velo_cwin.chi : cmax
      if (chi <= clo){ chi = clo + 1 }
      //--- geometry
      var ML = 26, MT = 6, MB = 16                             // margins (left = counts, bottom = |v|)
      var plotW = W - ML - 6, plotH = H - MT - MB
      velo_view = { L:ML, T:MT, W:plotW, H:plotH, vlo:vlo, vhi:vhi, clo:clo, chi:chi }
      //--- N = objects within the window
      ctx.fillText('N = ' + nwin, W - 4, 2)
      //--- Y axis: ticks over the count window
      ctx.font = '10px sans-serif'; ctx.fillStyle = '#666'
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
      var NT = Math.max(1, Math.min(Math.round(chi - clo), 4))
      for (var t=0; t<=NT; t++){
            var val = clo + (chi - clo) * t / NT
            var y = MT + (1 - t / NT) * plotH
            ctx.strokeStyle = '#eee'; ctx.lineWidth = 1
            ctx.beginPath(); ctx.moveTo(ML, y); ctx.lineTo(W - 6, y); ctx.stroke()
            ctx.fillText(Math.round(val), ML - 4, y)
      }
      //--- bars: grey for « all », else the counted color. Heights are mapped on the count
      //    window, so a lowered ceiling magnifies the small bins (taller bars get clipped).
      var bw = plotW / VELO_HIST_BINS
      ctx.fillStyle = (velo_color_filter === 'all') ? '#999999' : velo_color_filter
      for (var b=0;b<VELO_HIST_BINS;b++){
            var h = (bins[b] - clo) / (chi - clo) * plotH
            if (h <= 0){ continue }                            // bin below the floor -> nothing to draw
            if (h > plotH){ h = plotH }                        // above the ceiling -> clipped at the top
            ctx.fillRect(ML + b * bw + 1, MT + plotH - h, bw - 2, h)
      }
      //--- the Experiment tab's runs: one outline each, over the live bars, and their mean
      if (exp_series.length){
            exp_draw_runs(ctx, exp_series, function(b, count, side){
                  var h = Math.max(0, Math.min(plotH, (count - clo) / (chi - clo) * plotH))
                  return [ML + (b + side) * bw, MT + plotH - h]
            })
            exp_legend(ctx, W - 4, 15, exp_series.length)
      }
      //--- X axis: bounds of the shown window
      ctx.fillStyle = '#666'; ctx.textBaseline = 'top'
      ctx.textAlign = 'left';  ctx.fillText(fmt_energy(vlo), ML, MT + plotH + 3)
      ctx.textAlign = 'right'; ctx.fillText(fmt_energy(vhi), W - 6, MT + plotH + 3)
      //--- observation-window handles (triangles on the |v| axis, on hover / while dragging)
      draw_velo_hist_handles(ctx)

}

// ---- Velocity histogram: observation-window handles, four black triangles ----
// Horizontal pair on the |v| axis (left/right), vertical pair on the count axis (bottom/top).
var VELO_LEFT_OFFSET = 16                                   // see velo_handle_points()

function velo_v_at_x(x){ var v=velo_view; return v.vlo + (x-v.L)/(v.W||1)*(v.vhi-v.vlo) }
function velo_c_at_y(y){ var v=velo_view; return v.clo + (1-(y-v.T)/(v.H||1))*(v.chi-v.clo) }
function velo_is_horiz(edge){ return edge==='left' || edge==='right' }
function velo_handle_points(){
      var v=velo_view; if (!v){ return [] }
      // 'left' is pushed inwards by VELO_LEFT_OFFSET: the origin corner is shared with 'bottom',
      // and two handles on the same pixel could not be told apart. Same trick as the altitude
      // histogram, which offsets its 'top' handle for the same reason.
      return [ { edge:'left',   cx:v.L+VELO_LEFT_OFFSET, cy:v.T+v.H },   // vlo (min speed)
               { edge:'right',  cx:v.L+v.W,              cy:v.T+v.H },   // vhi (max speed)
               { edge:'bottom', cx:v.L,                  cy:v.T+v.H },   // clo (count floor)
               { edge:'top',    cx:v.L,                  cy:v.T } ]      // chi (count ceiling)
}
function velo_handle_at(p){
      var pts=velo_handle_points(), best=null, bd=1e9
      for (var i=0;i<pts.length;i++){ var h=pts[i], d=Math.max(Math.abs(p.x-h.cx), Math.abs(p.y-h.cy)); if (d<=10 && d<bd){ bd=d; best=h.edge } }
      return best
}
function draw_velo_hist_handles(ctx){
      var v=velo_view; if (!v){ return }
      var active = velo_drag ? velo_drag.edge : velo_hover; if (!active){ return }
      var pts=velo_handle_points(), hp=null
      for (var i=0;i<pts.length;i++){ if (pts[i].edge===active){ hp=pts[i] } }
      if (!hp){ return }
      var horiz = velo_is_horiz(active)
      ctx.save()
      ctx.fillStyle = velo_drag ? '#000000' : '#444444'       // black (slightly lighter on simple hover)
      if (horiz){
            // The pointer may be dragged OUTSIDE the plot to widen the axis: the value keeps
            // following it, while the triangle stays pinned on the edge so it remains visible.
            var x = velo_drag ? Math.max(v.L, Math.min(v.L+v.W, velo_drag.previewX)) : hp.cx
            if (velo_drag){
                  ctx.strokeStyle='rgba(0,0,0,0.55)'; ctx.setLineDash([4,3]); ctx.beginPath(); ctx.moveTo(x, v.T); ctx.lineTo(x, v.T+v.H); ctx.stroke(); ctx.setLineDash([])
                  hist_draw_drag_value(ctx, fmt_energy(velo_v_at_x(velo_drag.previewX)), x, v.T+v.H-12, 'center')
            }
            ctx.beginPath()                                   // triangle pointing up, from the |v| axis
            ctx.moveTo(x, v.T+v.H-7); ctx.lineTo(x-4, v.T+v.H); ctx.lineTo(x+4, v.T+v.H); ctx.closePath(); ctx.fill()
      } else {
            var y = velo_drag ? Math.max(v.T, Math.min(v.T+v.H, velo_drag.previewY)) : hp.cy
            if (velo_drag){
                  ctx.strokeStyle='rgba(0,0,0,0.55)'; ctx.setLineDash([4,3]); ctx.beginPath(); ctx.moveTo(v.L, y); ctx.lineTo(v.L+v.W, y); ctx.stroke(); ctx.setLineDash([])
                  hist_draw_drag_value(ctx, String(Math.round(velo_c_at_y(velo_drag.previewY))), v.L+12, y, 'left')
            }
            ctx.beginPath()                                   // triangle pointing right, from the count axis
            ctx.moveTo(v.L+7, y); ctx.lineTo(v.L, y-4); ctx.lineTo(v.L, y+4); ctx.closePath(); ctx.fill()
      }
      ctx.restore()
}
function hist_draw_drag_value(ctx, txt, x, y, align){       // running value, so dragging past the edge is readable
      ctx.save()
      ctx.font = 'bold 10px sans-serif'; ctx.textAlign = align; ctx.textBaseline = 'middle'
      var w = ctx.measureText(txt).width + 6
      ctx.fillStyle = 'rgba(255,255,255,0.85)'
      ctx.fillRect((align==='center') ? x-w/2 : x-3, y-7, w, 14)   // white pad: the value stays readable over the bars
      ctx.fillStyle = '#000000'; ctx.fillText(txt, x, y)
      ctx.restore()
}
function reset_velocity_hist(){                             // double-click: BOTH axes back to their automatic range
      velo_win = null; velo_cwin = null; velo_drag = null
      draw_velocity_hist()
}

function setup_velo_hist_handles(){
      if (_velo_hist_setup){ return }
      var cv = document.getElementById('velocity_hist'); if (!cv){ return }
      _velo_hist_setup = true
      // Raw canvas coordinates, deliberately NOT clamped: dragging a handle past the edge of
      // the plot is how the axis gets WIDENED (the mapping extrapolates linearly beyond it).
      function pos(e){ var r=cv.getBoundingClientRect(); return { x:(e.clientX-r.left)*cv.width/r.width, y:(e.clientY-r.top)*cv.height/r.height } }

      // While dragging we listen on DOCUMENT, so the pointer can leave the canvas and keep
      // stretching the axis. Capture phase + stopPropagation: TrackballControls listens on
      // document too, in bubble phase, and would otherwise rotate the camera.
      function onDocMove(e){
            if (!velo_drag || !velo_view){ return }
            e.stopPropagation()
            var p = pos(e)
            velo_drag.previewX = p.x; velo_drag.previewY = p.y
            draw_velocity_hist()                              // moves the preview only; the axis changes on release
      }
      function onDocUp(e){
            if (!velo_drag){ return }
            e.stopPropagation()
            finish(true)
      }
      function detach(){
            document.removeEventListener('mousemove', onDocMove, true)
            document.removeEventListener('mouseup',   onDocUp,   true)
      }
      cv.addEventListener('mousedown', function(e){
            if (!velo_view){ return }
            var p=pos(e), edge=velo_handle_at(p); if (!edge){ return }
            e.stopPropagation(); e.preventDefault()
            var base = velo_is_horiz(edge)
                  ? (velo_win  ? { lo:velo_win.vlo,  hi:velo_win.vhi  } : { lo:velo_view.vlo, hi:velo_view.vhi })
                  : (velo_cwin ? { lo:velo_cwin.clo, hi:velo_cwin.chi } : { lo:velo_view.clo, hi:velo_view.chi })
            velo_drag = { edge:edge, previewX:p.x, previewY:p.y, base:base }
            document.addEventListener('mousemove', onDocMove, true)
            document.addEventListener('mouseup',   onDocUp,   true)
      })
      cv.addEventListener('mousemove', function(e){
            if (velo_drag || !velo_view){ return }            // dragging is handled on document
            var p=pos(e), ed=velo_handle_at(p)                // idle: reveal the handle on hover
            cv.style.cursor = ed ? 'pointer' : 'default'
            if (velo_hover !== ed){ velo_hover = ed; draw_velocity_hist() }
      })
      function finish(isUp){
            if (!velo_drag){ return }
            detach()
            if (isUp && velo_view){                           // APPLY the new bound (deferred from the drag)
                  var e = velo_drag.edge, base = velo_drag.base
                  if (velo_is_horiz(e)){
                        var s = velo_v_at_x(velo_drag.previewX)
                        if (e==='right'){ if (s > base.lo){ base.hi = s } }
                        else            { if (s < base.hi){ base.lo = s } }
                        velo_win = { vlo:base.lo, vhi:base.hi }
                  } else {
                        var c = velo_c_at_y(velo_drag.previewY)
                        if (e==='top'){ if (c > base.lo){ base.hi = c } }
                        else          { if (c < base.hi){ base.lo = c } }
                        velo_cwin = { clo:base.lo, chi:base.hi }
                  }
            }
            velo_drag = null; draw_velocity_hist()
      }
      // Leaving the canvas must NOT end a drag any more (that is precisely how one widens the
      // axis); it only clears the hover highlight.
      cv.addEventListener('mouseleave', function(){ if (velo_drag){ return } if (velo_hover!=null){ velo_hover=null; draw_velocity_hist() } })
      cv.addEventListener('dblclick',   function(e){ e.stopPropagation(); reset_velocity_hist() })   // back to auto limits
}

//===================================================================== Previews (Initialisation tab)

var PANEL_ANGLE_BINS = 24                                    // sectors of the angular rose (x-y)

function draw_panel_speed_hist(){

      /*
      Small histogram of the speed magnitudes embedded in the Initialisation tab.
      Restricted to the balls the tab ACTS ON (color select): the preview must show what
      « reinitialize » is going to change, not the whole scene.
      */

      var cv = document.getElementById('panel_speed_hist')
      if (!cv){ return }
      var ctx = cv.getContext('2d')
      var W = cv.width, H = cv.height
      ctx.clearRect(0, 0, W, H)
      var targets = speed_target_objects()
      var speeds = []
      for (var t=0;t<targets.length;t++){ speeds.push(targets[t].speed.length()) }
      var n = speeds.length
      ctx.font = '10px sans-serif'; ctx.fillStyle = '#333'
      ctx.textAlign = 'right'; ctx.textBaseline = 'top'
      ctx.fillText('N = ' + n, W - 3, 2)
      if (n === 0){ return }
      var vmax = 0
      for (var k=0;k<n;k++){ if (speeds[k] > vmax) vmax = speeds[k] }
      if (vmax <= 0){ vmax = 1 }
      var bins = new Array(VELO_HIST_BINS).fill(0)
      for (var k=0;k<n;k++){
            var b = Math.floor(speeds[k] / vmax * VELO_HIST_BINS)
            if (b >= VELO_HIST_BINS){ b = VELO_HIST_BINS - 1 }
            bins[b]++
      }
      var cmax = 0
      for (var b=0;b<VELO_HIST_BINS;b++){ if (bins[b] > cmax) cmax = bins[b] }
      if (cmax <= 0){ cmax = 1 }
      var MT = 4, MB = 12, ML = 4, MR = 4
      var plotW = W - ML - MR, plotH = H - MT - MB
      var bw = plotW / VELO_HIST_BINS
      ctx.fillStyle = '#43a047'
      for (var b=0;b<VELO_HIST_BINS;b++){
            var h = bins[b] / cmax * plotH
            ctx.fillRect(ML + b * bw + 1, MT + plotH - h, bw - 1, h)
      }
      ctx.fillStyle = '#666'; ctx.textBaseline = 'top'
      ctx.textAlign = 'left';  ctx.fillText('0', ML, MT + plotH + 2)
      ctx.textAlign = 'right'; ctx.fillText(fmt_energy(vmax), W - MR, MT + plotH + 2)

}

function draw_panel_angle_hist(){

      /*
      Angular dispersion rose of the velocities in the x-y plane (angle = atan2(vy, vx)).
      Each sector has a radius proportional to the number of objects whose velocity points
      in that direction: reveals the anisotropy (e.g.: directed jet vs isotropic gas).
      */

      var cv = document.getElementById('panel_angle_hist')
      if (!cv){ return }
      var ctx = cv.getContext('2d')
      var W = cv.width, H = cv.height
      ctx.clearRect(0, 0, W, H)
      var cx = W / 2, cy = H / 2
      var R = Math.min(W, H) / 2 - 8
      var targets = speed_target_objects()                    // same target as the buttons of the tab
      var vels = []
      for (var t=0;t<targets.length;t++){ vels.push(targets[t].speed) }
      //--- distribution of directions (we ignore ~zero velocities: no defined direction)
      var bins = new Array(PANEL_ANGLE_BINS).fill(0)
      var counted = 0
      for (var i=0;i<vels.length;i++){
            var vx = vels[i].x, vy = vels[i].y
            if (vx*vx + vy*vy < 1e-9){ continue }
            var a = Math.atan2(vy, vx)                          // -π .. π
            if (a < 0){ a += 2 * Math.PI }
            var b = Math.floor(a / (2 * Math.PI) * PANEL_ANGLE_BINS)
            if (b >= PANEL_ANGLE_BINS){ b = PANEL_ANGLE_BINS - 1 }
            bins[b]++; counted++
      }
      //--- reference circle
      ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 2 * Math.PI); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy)
      ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke()
      if (counted === 0){ return }
      var cmax = 0
      for (var b=0;b<PANEL_ANGLE_BINS;b++){ if (bins[b] > cmax) cmax = bins[b] }
      if (cmax <= 0){ cmax = 1 }
      //--- sectors (rose); screen y goes downward -> we invert the angle for a mathematical frame
      var dA = 2 * Math.PI / PANEL_ANGLE_BINS
      ctx.fillStyle = 'rgba(67,160,71,0.55)'
      ctx.strokeStyle = '#2e7d32'; ctx.lineWidth = 0.5
      for (var b=0;b<PANEL_ANGLE_BINS;b++){
            if (bins[b] === 0){ continue }
            var r = bins[b] / cmax * R
            var a0 = b * dA, a1 = (b + 1) * dA
            ctx.beginPath()
            ctx.moveTo(cx, cy)
            ctx.arc(cx, cy, r, -a0, -a1, true)               // -angle: counterclockwise on screen
            ctx.closePath()
            ctx.fill(); ctx.stroke()
      }

}

function draw_speed_panels(){                                 // the two previews of the Initialisation tab
      draw_panel_speed_hist()
      draw_panel_angle_hist()
}

//===================================================================== Colors (tracking filters)

function obj_hex(obj){

      /*
      ACTUAL color of an object, as '#rrggbb'.
      We read currentHex and not material.color: the latter is temporarily overwritten by the
      highlights (yellow = nearest, green = clicked, orange = picked, purple = group).
      */

      var hex = (obj.currentHex !== undefined) ? obj.currentHex : obj.material.color.getHex()
      return '#' + ('000000' + hex.toString(16)).slice(-6)

}

function distinct_colors(list){                               // distinct colors present, sorted (stable order from one frame to the next)
      var seen = {}, out = []
      for (var i=0;i<list.length;i++){
            var h = obj_hex(list[i])
            if (!seen[h]){ seen[h] = true; out.push(h) }
      }
      out.sort()
      return out
}

//===================================================================== Altitude histogram

var ALT_HIST_BINS = 24                                        // DEFAULT number of altitude slices
var alt_bins = ALT_HIST_BINS                                 // current bin count (slider) — stays constant when the window shrinks
var alt_win = null                                           // observation window {zlo,zhi} in z (set by the triangles), or null = auto data range
var alt_view = null                                          // last histogram geometry {L,T,W,H,zlo,zhi} (pixel <-> z)
var alt_hover = null                                         // hovered z-axis handle: 'top' | 'bottom' | null (triangle shows only on hover)
var alt_drag = null                                          // active handle drag (deferred: axis changes only on release)
var _alt_hist_setup = false
var altitude_fit = null                                      // fit curve { z:[], y:[] } (overlay), evaluated in Python
var altitude_fit_expr = ''                                   // Python expression of the fit (saved with the scene)
var alt_zmin = 0, alt_zmax = 1                               // current altitude range (for the fit request)

function request_altitude_fit(expr){

      /*
      Sends a Python expression of z to the server (/eval_fit) and overlays the resulting
      curve on the altitude histogram. Empty expression -> removes the fit.
      */

      expr = (expr || '').trim()
      altitude_fit_expr = expr                               // stored (persisted with the scene)
      $('#altitude_fit_err').text('')
      if (!expr){ altitude_fit = null; draw_altitude_hist(); return }
      $.ajax({ url:'/eval_fit', method:'POST', contentType:'application/json',
               data: JSON.stringify({ expr:expr, zmin:alt_zmin, zmax:alt_zmax, n:120 }) })
       .done(function(resp){
             var r = (typeof resp === 'string') ? JSON.parse(resp) : resp
             if (r && r.ok){ altitude_fit = { z:r.z, y:r.y } }
             else { altitude_fit = null; $('#altitude_fit_err').text((r && r.error) || 'erreur') }
             draw_altitude_hist()
       })
       .fail(function(){ $('#altitude_fit_err').text('serveur injoignable') })
}

function altitude_objects(){                                  // moving massive objects (same exclusions as the kinetic energy)
      var a = []
      for (var i in list_moving_objects){
            var obj = list_moving_objects[i]
            if (obj.blocked){ continue }
            if (list_forbid_obj_for_interact.indexOf(obj.type) != -1){ continue }
            a.push(obj)
      }
      return a
}

function collect_altitudes(){                                 // z of the retained objects, filtered by the panel's color select
      var a = altitude_objects(), zs = []
      for (var i=0;i<a.length;i++){
            if (alt_color_filter !== 'all' && obj_hex(a[i]) !== alt_color_filter){ continue }
            zs.push(a[i].position.z)
      }
      return zs
}

var _color_sel_sigs = {}                                      // per <select>: signature already rendered -> rebuild only if it changes

function refresh_color_select(sel_id, objs, current){

      /*
      Populates a color select ("all" + one entry per color present among objs) and RETURNS
      the filter value to keep ('all' if the filtered color has disappeared from the scene).
      Shared by the altitude histogram and the Initialisation tab.
      The signature is essential: this runs each frame, and rebuilding the menu 60 times
      per second would make it impossible to open.
      */

      var sel = document.getElementById(sel_id)
      if (!sel){ return current }
      var cols = distinct_colors(objs)
      var counts = {}
      for (var i=0;i<objs.length;i++){ var h = obj_hex(objs[i]); counts[h] = (counts[h] || 0) + 1 }
      if (current !== 'all' && cols.indexOf(current) < 0){ current = 'all' }   // the filtered color has disappeared
      var sig = cols.map(function(h){ return h + ':' + counts[h] }).join(',') + '|' + current
      if (sig === _color_sel_sigs[sel_id]){ return current }
      _color_sel_sigs[sel_id] = sig
      while (sel.firstChild){ sel.removeChild(sel.firstChild) }
      var o = document.createElement('option')
      o.value = 'all'; o.textContent = 'all (' + objs.length + ')'
      sel.appendChild(o)
      for (var i=0;i<cols.length;i++){
            o = document.createElement('option')
            o.value = cols[i]
            o.textContent = cols[i] + '  (' + counts[cols[i]] + ')'   // the hex alone is unreadable: we give the count
            o.style.background = cols[i]                      // swatch: the option takes the color it designates
            sel.appendChild(o)
      }
      sel.value = current
      return current

}

function refresh_alt_color_options(){                         // altitude histogram: color counted
      alt_color_filter = refresh_color_select('alt_color_sel', altitude_objects(), alt_color_filter)
}

function refresh_speed_color_options(){                       // Initialisation: color acted upon
      // speed_target_objects('all'): the list must offer EVERY color, including the ones the
      // current selection excludes — otherwise you could never come back to them.
      speed_color_filter = refresh_color_select('speed_color_sel', speed_target_objects('all'), speed_color_filter)
}

function draw_altitude_hist(){

      /*
      Number of particles as a function of altitude (z).
      VERTICAL axis = altitude (top = z max), horizontal bars = count per slice.
      The z range shown is the OBSERVATION WINDOW (alt_win, set by the triangle handles) or, by
      default, the auto data range. Binning is done over that window with a FIXED number of bins
      (alt_bins, slider) -> a smaller window keeps the same bin count = finer resolution.
      */

      if (!show_altitude_hist){ return }
      if (mon_view.alt){ mon_draw_frozen('alt'); return }        // a saved figure is displayed -> skip the live histogram
      var cv = document.getElementById('altitude_hist')
      if (!cv){ return }
      setup_alt_hist_handles()                                // z-axis window handles (idempotent)
      refresh_alt_color_options()                             // updates the select if the scene's colors have changed
      var ctx = cv.getContext('2d')
      var W = cv.width, H = cv.height
      ctx.clearRect(0, 0, W, H)
      var zs = collect_altitudes()
      var n = zs.length
      if (n === 0){
            alt_view = null
            ctx.font = 'bold 11px sans-serif'; ctx.fillStyle = '#333'; ctx.textAlign = 'right'; ctx.textBaseline = 'top'
            ctx.fillText('N = 0', W - 4, 2); return
      }
      //--- data range
      var zmin = Infinity, zmax = -Infinity
      for (var k=0;k<n;k++){ if (zs[k]<zmin) zmin=zs[k]; if (zs[k]>zmax) zmax=zs[k] }
      var exp_r = (typeof exp_range === 'function') ? exp_range('z', alt_color_filter) : null   // kept runs of the Experiment tab
      if (exp_r && exp_r.lo < zmin){ zmin = exp_r.lo }
      if (exp_r && exp_r.hi > zmax){ zmax = exp_r.hi }
      if (zmin === zmax){ zmax = zmin + 1; zmin = zmin - 1 }
      //--- displayed observation window (triangles) or auto data range
      var zlo = alt_win ? alt_win.zlo : zmin, zhi = alt_win ? alt_win.zhi : zmax
      if (zhi <= zlo){ zhi = zlo + 1 }
      alt_zmin = zlo; alt_zmax = zhi                          // the Python fit is evaluated over the shown window
      //--- bins over the WINDOW, fixed count -> smaller window = finer resolution
      var NB = Math.max(1, alt_bins|0)
      var bins = new Array(NB).fill(0), nwin = 0
      for (var k=0;k<n;k++){
            var z = zs[k]; if (z < zlo || z > zhi){ continue }   // outside the observation window -> not counted
            var b = Math.floor((z-zlo)/(zhi-zlo)*NB); if (b >= NB){ b = NB-1 } if (b < 0){ b = 0 }
            bins[b]++; nwin++
      }
      var cmax = 0
      for (var b=0;b<NB;b++){ if (bins[b] > cmax) cmax = bins[b] }
      var exp_series = (typeof exp_hist_series === 'function') ? exp_hist_series('z', alt_color_filter, NB, zlo, zhi) : []
      for (var r=0;r<exp_series.length;r++){ for (var b=0;b<NB;b++){ if (exp_series[r][b] > cmax) cmax = exp_series[r][b] } }
      if (cmax <= 0){ cmax = 1 }
      //--- geometry: altitude on Y (top = zhi), count on X (horizontal bars)
      var ML = 56, MT = 6, MB = 30, MR = 6
      var plotW = W - ML - MR, plotH = H - MT - MB
      alt_view = { L:ML, T:MT, W:plotW, H:plotH, zlo:zlo, zhi:zhi }
      //--- N = objects within the window
      ctx.font = 'bold 11px sans-serif'; ctx.fillStyle = '#333'; ctx.textAlign = 'right'; ctx.textBaseline = 'top'
      ctx.fillText('N = ' + nwin, W - 4, 2)
      //--- Y axis: altitude ticks (top = zhi, bottom = zlo)
      ctx.font = '10px sans-serif'; ctx.fillStyle = '#666'
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
      for (var t=0; t<=4; t++){
            var zval = zhi - (zhi - zlo) * t / 4
            var y = MT + t / 4 * plotH
            ctx.strokeStyle = '#eee'; ctx.lineWidth = 1
            ctx.beginPath(); ctx.moveTo(ML, y); ctx.lineTo(W - MR, y); ctx.stroke()
            ctx.fillText(fmt_energy(zval), ML - 4, y)
      }
      //--- horizontal bars (bin 0 = low altitude -> at the bottom)
      var bh = plotH / NB
      ctx.fillStyle = (alt_color_filter === 'all') ? '#999999' : alt_color_filter   // grey for « all », else the counted color
      for (var b=0;b<NB;b++){
            var w = bins[b] / cmax * plotW
            var y = MT + plotH - (b + 1) * bh                  // b increasing -> upward
            ctx.fillRect(ML, y + Math.min(1, bh/4), w, Math.max(1, bh - Math.min(2, bh/2)))
      }
      //--- the Experiment tab's runs: one outline each, over the live bars, and their mean
      if (exp_series.length){
            exp_draw_runs(ctx, exp_series, function(b, count, side){
                  return [ML + count / cmax * plotW, MT + plotH - (b + side) * bh]
            })
            exp_legend(ctx, W - 4, 15, exp_series.length)
      }
      //--- Python fit curve (overlay N(z), in red)
      if (altitude_fit && altitude_fit.z && altitude_fit.z.length > 1){
            ctx.strokeStyle = '#c62828'; ctx.lineWidth = 1.8; ctx.beginPath()
            for (var k=0;k<altitude_fit.z.length;k++){
                  var zz = altitude_fit.z[k], yy = altitude_fit.y[k]
                  var X = ML + Math.max(0, Math.min(1, yy / cmax)) * plotW    // count -> X (like the bars)
                  var Y = MT + (1 - (zz - zlo) / (zhi - zlo)) * plotH         // altitude -> Y (top = zhi)
                  if (k === 0){ ctx.moveTo(X, Y) } else { ctx.lineTo(X, Y) }
            }
            ctx.stroke()
      }
      //--- X axis: bounds 0 and cmax (count)
      ctx.fillStyle = '#666'; ctx.textBaseline = 'top'
      ctx.textAlign = 'left';  ctx.fillText('0', ML, MT + plotH + 3)
      ctx.textAlign = 'right'; ctx.fillText(cmax, W - MR, MT + plotH + 3)
      //--- axis names: z (altitude, vertical) and N (count, horizontal)
      ctx.font = 'bold 12px sans-serif'; ctx.fillStyle = '#333'
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'
      ctx.fillText('N', ML + plotW / 2, MT + plotH + 15)
      ctx.save()                                              // "z" written vertically along the altitude axis
      ctx.translate(9, MT + plotH / 2)
      ctx.rotate(-Math.PI / 2)
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText('z', 0, 0)
      ctx.restore()
      //--- observation-window handles (triangles on the z axis, on hover / while dragging)
      draw_alt_hist_handles(ctx)

}

// ---- Altitude histogram: vertical observation-window handles (two triangles on the z axis) ----
function alt_z_at_y(y){ var v=alt_view; return v.zlo + (1-(y-v.T)/(v.H||1))*(v.zhi-v.zlo) }
function alt_handle_points(){
      var v=alt_view; if (!v){ return [] }
      var O=11
      return [ { edge:'top',    cx:v.L, cy:v.T+O },           // zhi (max altitude)
               { edge:'bottom', cx:v.L, cy:v.T+v.H } ]        // zlo (min altitude) — sits on the abscissa (x) axis
}
function alt_handle_at(p){
      var pts=alt_handle_points(), best=null, bd=1e9
      for (var i=0;i<pts.length;i++){ var h=pts[i], d=Math.max(Math.abs(p.x-h.cx), Math.abs(p.y-h.cy)); if (d<=10 && d<bd){ bd=d; best=h.edge } }
      return best
}
function draw_alt_hist_handles(ctx){
      var v=alt_view; if (!v){ return }
      var active = alt_drag ? alt_drag.edge : alt_hover; if (!active){ return }
      var pts=alt_handle_points(), hp=null
      for (var i=0;i<pts.length;i++){ if (pts[i].edge===active){ hp=pts[i] } }
      if (!hp){ return }
      // The pointer may be dragged OUTSIDE the plot to widen the axis: the value keeps
      // following it, while the triangle stays pinned on the edge so it remains visible.
      var y = alt_drag ? Math.max(v.T, Math.min(v.T+v.H, alt_drag.previewY)) : hp.cy
      if (alt_drag){
            ctx.save(); ctx.strokeStyle='rgba(0,0,0,0.55)'; ctx.setLineDash([4,3]); ctx.beginPath(); ctx.moveTo(v.L, y); ctx.lineTo(v.L+v.W, y); ctx.stroke(); ctx.restore()
            hist_draw_drag_value(ctx, fmt_energy(alt_z_at_y(alt_drag.previewY)), v.L+12, y, 'left')
      }
      ctx.save(); ctx.fillStyle = alt_drag ? '#000000' : '#444444'; ctx.beginPath()   // black (slightly lighter on simple hover), same as the velocity handles
      ctx.moveTo(v.L+7, y); ctx.lineTo(v.L, y-4); ctx.lineTo(v.L, y+4); ctx.closePath(); ctx.fill(); ctx.restore()
}
function reset_altitude_hist(){                             // double-click: restore the INITIAL params (auto z-window + default bins)
      alt_win = null; alt_drag = null                      // limits back to the automatic data range
      alt_bins = ALT_HIST_BINS                              // resolution back to the default bin count
      var sl = document.getElementById('alt_bins_slider'); if (sl){ sl.value = alt_bins }   // keep the slider UI in sync
      var vv = document.getElementById('alt_bins_val');    if (vv){ vv.textContent = alt_bins }
      draw_altitude_hist()
}

function setup_alt_hist_handles(){
      if (_alt_hist_setup){ return }
      var cv = document.getElementById('altitude_hist'); if (!cv){ return }
      _alt_hist_setup = true
      // Raw canvas coordinates, deliberately NOT clamped: dragging a handle past the edge of
      // the plot is how the z axis gets WIDENED (the mapping extrapolates linearly beyond it).
      function pos(e){ var r=cv.getBoundingClientRect(); return { x:(e.clientX-r.left)*cv.width/r.width, y:(e.clientY-r.top)*cv.height/r.height } }

      // While dragging we listen on DOCUMENT, so the pointer can leave the canvas and keep
      // stretching. Capture phase + stopPropagation, because TrackballControls listens on
      // document too, in bubble phase, and would otherwise rotate the camera behind the window.
      function onDocMove(e){
            if (!alt_drag || !alt_view){ return }
            e.stopPropagation()
            alt_drag.previewY = pos(e).y
            draw_altitude_hist()                              // moves the preview only; the axis changes on release
      }
      function onDocUp(e){
            if (!alt_drag){ return }
            e.stopPropagation()
            finish(true)
      }
      function detach(){
            document.removeEventListener('mousemove', onDocMove, true)
            document.removeEventListener('mouseup',   onDocUp,   true)
      }
      cv.addEventListener('mousedown', function(e){
            if (!alt_view){ return }
            var p=pos(e), edge=alt_handle_at(p); if (!edge){ return }
            e.stopPropagation(); e.preventDefault()
            var base = alt_win ? { zlo:alt_win.zlo, zhi:alt_win.zhi } : { zlo:alt_view.zlo, zhi:alt_view.zhi }
            alt_drag = { edge:edge, previewY:p.y, base:base }
            document.addEventListener('mousemove', onDocMove, true)
            document.addEventListener('mouseup',   onDocUp,   true)
      })
      cv.addEventListener('mousemove', function(e){
            if (alt_drag || !alt_view){ return }              // dragging is handled on document
            var p=pos(e), ed=alt_handle_at(p)                 // idle: reveal the handle on hover
            cv.style.cursor = ed ? 'pointer' : 'default'
            if (alt_hover !== ed){ alt_hover = ed; draw_altitude_hist() }
      })
      function finish(isUp){
            if (!alt_drag){ return }
            detach()
            if (isUp && alt_view){                            // APPLY the new bound (deferred from the drag)
                  var z = alt_z_at_y(alt_drag.previewY), base = alt_drag.base
                  if (alt_drag.edge==='top'){ if (z > base.zlo){ base.zhi = z } }
                  else { if (z < base.zhi){ base.zlo = z } }
                  alt_win = { zlo:base.zlo, zhi:base.zhi }
            }
            alt_drag = null; draw_altitude_hist()
      }
      // Leaving the canvas must NOT end a drag any more (that is precisely how one widens the
      // axis); it only clears the hover highlight.
      cv.addEventListener('mouseleave', function(){ if (alt_drag){ return } if (alt_hover!=null){ alt_hover=null; draw_altitude_hist() } })
      cv.addEventListener('dblclick',   function(e){ e.stopPropagation(); reset_altitude_hist() })   // back to auto limits + default bins
}

//===================================================================== Trajectories + MSD

var TRAJ_MAX = 200000                                       // max samples per trajectory (memory bound, ~1h @60fps)
var TRAJ_DRAW_MAX = 2000                                    // max points plotted per curve (decimation -> fast rendering)
var traj_t = []                                             // sim_time (u.a.) of each recorded sample — ONE global array: every
                                                            // curve is sampled on the same frames, and the plots already use the
                                                            // sample index as their x coordinate. Lets index -> time (cf. traj_time_at)
function traj_color(obj){ return obj._ghost || obj_hex(obj) }   // a kept run of the Experiment tab: its faded colour             // ACTUAL color of the ball (currentHex = tint outside highlight)

function tracked_objects(){                                 // objects whose trajectory is currently DISPLAYED (checked)
      var a = []
      for (var k in objects){ if (objects[k] && objects[k].track_trajectory){ a.push(objects[k]) } }
      return a
}

function acquired_objects(){                                // objects still being RECORDED: every object that has a traj,
      var a = []                                            // even if currently un-checked (hidden) -> it keeps acquiring in
      for (var k in objects){ if (objects[k] && objects[k].traj){ a.push(objects[k]) } }  // the background, in sync with the visible ones
      return a
}

function traj_candidate_objects(){

      /*
      Objects that can be offered for tracking: the moving objects (same exclusions as altitude)
      + any object ALREADY tracked via the context menu, even if it's not moving (cube, wall...),
      so that its color still appears in the list and can still be unchecked.
      */

      var a = altitude_objects()
      var t = tracked_objects()
      for (var i=0;i<t.length;i++){ if (a.indexOf(t[i]) < 0){ a.push(t[i]) } }
      return a

}

function color_is_tracked(hex){                             // is at least one object of this color tracked?
      var a = traj_candidate_objects()
      for (var i=0;i<a.length;i++){
            if (obj_hex(a[i]) === hex && a[i].track_trajectory){ return true }
      }
      return false
}

function set_track_by_color(hex, on){

      /*
      Enables/disables tracking of ALL objects of a color — this is the action of the checkboxes
      in the Trajectories window: we choose the objects to track by their color.
      */

      var a = traj_candidate_objects(), n = 0
      for (var i=0;i<a.length;i++){
            if (obj_hex(a[i]) !== hex){ continue }
            a[i].track_trajectory = on
            // Keep the recorded curve when un-/re-checking: un-checking just hides it and pauses
            // recording (the object leaves tracked_objects), re-checking shows it again and resumes.
            // Only Reset zeroes the curves. -> reset only the first time (no traj yet).
            if (on && !a[i].traj){ reset_trajectory(a[i]) }
            n++
      }
      return n

}

function traj_mass_label(lo, hi){                           // "mass 1.0", or "mass 1.0…5.0" if the color mixes masses
      if (lo === undefined){ return 'unknown mass' }
      var a = fmt_energy(lo), b = fmt_energy(hi)
      return 'mass ' + (a === b ? a : a + '…' + b)
}

function traj_radius_label(lo, hi){                         // "radius 40", or "radius 20…40" if the color mixes radii ('' if unknown)
      if (lo === undefined){ return '' }
      var a = fmt_energy(lo), b = fmt_energy(hi)
      return 'radius ' + (a === b ? a : a + '…' + b)
}

function obj_v0(o){

      /*
      INITIAL speed magnitude of an object: recorded when its velocity is drawn (cf.
      random_speed_chose_xyz) or when the scene is loaded (cf. load_speed). Falls back to the
      current |v| for an object that predates the field — correct as long as it has not moved.
      */

      if (typeof o.v0 === 'number' && isFinite(o.v0)){ return o.v0 }
      var s = o.speed; if (!s){ return undefined }
      return Math.sqrt(s.x*s.x + s.y*s.y + s.z*s.z)
}

function traj_v0_label(lo, hi){                             // "v₀ 50", or "v₀ 20…80" if the color mixes initial speeds
      if (lo === undefined){ return 'unknown v₀' }
      var a = fmt_energy(lo), b = fmt_energy(hi)
      return 'v₀ ' + (a === b ? a : a + '…' + b)
}

var _traj_colors_sig = null                                 // signature (colors + checked state + masses) -> only rebuilds the checkboxes if it changes

function refresh_traj_color_filters(){

      /*
      One checkbox per color present in the scene: checking = track the objects of that
      color. We compare a signature before touching the DOM (this code runs each frame:
      recreating the checkboxes continuously would make them impossible to click).
      The signature includes the checked state -> the checkbox stays in sync if tracking is changed elsewhere
      (the "trajectory" checkbox of the right-click menu).

      traj_color_sort chooses the LISTING: 'color' = compact grid (just the count), 'mass' / 'v0'
      = one color per line, sorted by that quantity, with its value across from the swatch. What
      tells two populations apart is rarely their color — it's their mass or their initial speed.
      */

      var box = document.getElementById('traj_color_filters')
      if (!box){ return }
      var sortBy = (typeof traj_color_sort !== 'undefined') ? traj_color_sort : 'color'
      var byValue = (sortBy === 'mass' || sortBy === 'v0')
      var a = traj_candidate_objects()
      var cols = distinct_colors(a)
      var counts = {}, tracked = {}, ntrack = {}, mmin = {}, mmax = {}, rmin = {}, rmax = {}, vmin = {}, vmax = {}, vsum = {}, vcnt = {}
      for (var i=0;i<a.length;i++){
            var h = obj_hex(a[i])
            counts[h] = (counts[h] || 0) + 1
            var m = a[i].mass                             // min/max masses of the color (a color can mix masses)
            if (typeof m === 'number' && isFinite(m)){
                  if (mmin[h] === undefined || m < mmin[h]){ mmin[h] = m }
                  if (mmax[h] === undefined || m > mmax[h]){ mmax[h] = m }
            }
            var rad = a[i].radius                         // min/max radii of the color (idem)
            if (typeof rad === 'number' && isFinite(rad)){
                  if (rmin[h] === undefined || rad < rmin[h]){ rmin[h] = rad }
                  if (rmax[h] === undefined || rad > rmax[h]){ rmax[h] = rad }
            }
            var v0 = obj_v0(a[i])                         // initial speeds of the color: MEAN (displayed) + range (tooltip).
            if (typeof v0 === 'number' && isFinite(v0)){  // v0 is drawn at random per ball, so min…max is mostly noise:
                  if (vmin[h] === undefined || v0 < vmin[h]){ vmin[h] = v0 }        // what tells two populations apart
                  if (vmax[h] === undefined || v0 > vmax[h]){ vmax[h] = v0 }        // is the mean of their distribution
                  vsum[h] = (vsum[h] || 0) + v0; vcnt[h] = (vcnt[h] || 0) + 1
            }
            if (a[i].track_trajectory){ tracked[h] = true; ntrack[h] = (ntrack[h] || 0) + 1 }
      }
      var nsel = 0
      for (var i=0;i<cols.length;i++){ if (tracked[cols[i]]){ nsel++ } }
      var sig = sortBy + '|' + cols.map(function(h){ return h + ':' + (ntrack[h] || 0) + ':' + counts[h] + '/' + mmin[h] + '-' + mmax[h]
                                                           + '/' + rmin[h] + '-' + rmax[h] + '/' + vmin[h] + '-' + vmax[h] }).join(',')
      if (sig === _traj_colors_sig){ return }
      _traj_colors_sig = sig
      var vmean = {}                                      // ⟨v₀⟩ of each color (what gets displayed / sorted on)
      for (var h in vsum){ vmean[h] = vsum[h] / vcnt[h] }
      if (byValue){                                       // one color per line: the values must line up
            var key = (sortBy === 'mass') ? mmin : vmean
            cols = cols.slice().sort(function(h1,h2){
                  var a1 = key[h1], a2 = key[h2]
                  if (a1 === undefined && a2 === undefined){ return h1 < h2 ? -1 : 1 }
                  if (a1 === undefined){ return 1 }       // unknown values at the end
                  if (a2 === undefined){ return -1 }
                  return (a1 - a2) || (h1 < h2 ? -1 : 1)  // ascending, color as tie-breaker (stable listing)
            })
      }
      $(box).css('grid-template-columns', byValue ? '1fr' : 'repeat(auto-fill, minmax(56px, 1fr))')
      $(box).empty()
      $('#traj_colors_count').text('(' + cols.length + ' color(s)' + (nsel ? ', ' + nsel + ' tracked' : '') + ')')
      if (!cols.length){
            $(box).append($('<span style="color:#999; grid-column:1/-1">').text('no object in the scene'))
            return
      }
      for (var i=0;i<cols.length;i++){
            (function(hex){
                  // Checked only if EVERY object of the color is tracked; a dash (indeterminate)
                  // when only some are -- e.g. one ball ticked by right-click > trajectory, which
                  // used to show the whole color as checked. A click on the dash tracks them all.
                  var nt = ntrack[hex] || 0
                  var $cb = $('<input type="checkbox" style="margin:0">').prop('checked', nt > 0 && nt >= counts[hex])
                  $cb.prop('indeterminate', nt > 0 && nt < counts[hex])
                  $cb.on('change', function(){
                        set_track_by_color(hex, $cb.is(':checked'))
                        this.blur()                                     // returns keyboard focus to the scene (the 'x' shortcut stays active)
                        _traj_colors_sig = null                         // the checked state changed -> let the checkboxes resynchronize
                        draw_trajectories()
                        if (typeof save_monitoring_prefs === 'function'){ save_monitoring_prefs() }   // the selection travels with the scene
                  })
                  // (the isolation from TrackballControls is set once and for all
                  //  on #traj_colors_wrap, cf. panel_interaction.html — no need to repeat it here)
                  var $sw = $('<span style="display:inline-block; width:9px; height:9px; border:1px solid #999; vertical-align:middle; margin:0 2px; flex:none">')
                              .css('background', hex)
                  var $row = $('<label style="cursor:pointer; white-space:nowrap; display:flex; align-items:center">')
                        .append($cb).append($sw)
                        .append($('<span style="color:#888">').text(counts[hex]))
                        .attr('title', hex + ' — ' + counts[hex] + ' object(s)'
                                       + ((nt > 0 && nt < counts[hex]) ? ' (' + nt + ' tracked)' : '') + ' — ' + traj_mass_label(mmin[hex], mmax[hex])
                                       + (traj_radius_label(rmin[hex], rmax[hex]) ? ' — ' + traj_radius_label(rmin[hex], rmax[hex]) : '')
                                       + ' — ' + traj_v0_label(vmin[hex], vmax[hex]))
                  if (byValue){                                          // the value, right-aligned across from the color
                        var txt
                        if (sortBy === 'mass'){                          // mass: the exact range (a color rarely mixes masses)
                              var lo = mmin[hex], hi = mmax[hex]
                              txt = (lo === undefined) ? '?'
                                  : (fmt_energy(lo) === fmt_energy(hi) ? fmt_energy(lo) : fmt_energy(lo) + '…' + fmt_energy(hi))
                        } else {                                         // v₀: the mean of the distribution (the range is in the tooltip)
                              txt = (vmean[hex] === undefined) ? '?' : '⟨' + fmt_energy(vmean[hex]) + '⟩'
                        }
                        $row.append($('<span style="margin-left:auto; padding-left:6px; color:#333; font-variant-numeric:tabular-nums">').text(txt))
                  }
                  $(box).append($row)
            })(cols[i])
      }

}

function fmt_hms(sec){                                      // seconds -> H:MM:SS (hours omitted if zero)
      var s = Math.floor(sec % 60), m = Math.floor(sec / 60) % 60, h = Math.floor(sec / 3600)
      var mm = (m < 10 && h > 0 ? '0' : '') + m
      return (h > 0 ? h + ':' : '') + mm + ':' + (s < 10 ? '0' : '') + s
}

// The observation chrono is entered as h:m:s (or m:s, or plain seconds). Internally the target
// is kept in simulation units (u.a.): 1 u.a. = 100 ms of real time, so 1 s = 10 u.a. (same
// convention as the « t = … u.a. (h:m:s) » readout, which shows fmt_hms(sim_time/10)).
var UA_PER_SEC = 10
function mon_parse_hms(str){                                // "h:m:s" | "m:s" | "s" -> u.a. (or null)
      str = ('' + (str || '')).trim(); if (!str){ return null }
      var parts = str.split(':')
      for (var i = 0; i < parts.length; i++){ if (parts[i].trim() !== '' && isNaN(parseFloat(parts[i]))){ return null } }
      var sec
      if (parts.length === 1){ sec = parseFloat(parts[0]) || 0 }
      else if (parts.length === 2){ sec = (parseInt(parts[0], 10) || 0) * 60 + (parseFloat(parts[1]) || 0) }
      else if (parts.length === 3){ sec = (parseInt(parts[0], 10) || 0) * 3600 + (parseInt(parts[1], 10) || 0) * 60 + (parseFloat(parts[2]) || 0) }
      else { return null }
      return sec > 0 ? sec * UA_PER_SEC : null
}
function mon_fmt_hms(ua){                                   // u.a. -> "h:m:s" for display
      if (ua == null){ return '' }
      return fmt_hms(Math.round(ua / UA_PER_SEC))
}

function update_traj_time(){                                // simulation time elapsed since the last reset / start of tracking
      var el = document.getElementById('traj_time')
      if (el){ el.textContent = 't = ' + sim_time.toFixed(1) + ' a.u. (' + fmt_hms(sim_time / 10) + ')' }
}                                                          // 1 u.a. = 100 ms of real time (cf. animate_physics)

// traj_show = { xy, z, msd, v } (independent toggles) is declared in scene_params.js (Monitoring settings)

function apply_traj_mode(){                                 // shows/hides each plot according to traj_show
      var wxy = document.getElementById('traj_xy_wrap');  if (wxy){ wxy.style.display = traj_show.xy  ? '' : 'none' }
      var wz  = document.getElementById('traj_z_wrap');   if (wz){  wz.style.display  = traj_show.z   ? '' : 'none' }
      var wm  = document.getElementById('traj_msd_wrap'); if (wm){  wm.style.display  = traj_show.msd ? '' : 'none' }
      var wv  = document.getElementById('traj_v_wrap');   if (wv){  wv.style.display  = traj_show.v   ? '' : 'none' }
}

//---- size of the Trajectories window (resize grip, bottom-right corner)

var TRAJ_CANVAS_BASE = { traj_canvas:[300,200], z_canvas:[300,150], msd_canvas:[300,150], v_canvas:[300,150] }

function apply_traj_box_size(){

      /*
      The window's size is that of its graphs: traj_box_size.w is the width of every graph
      (px), traj_box_size.f scales their heights (1 = 200 px for x–y, 150 px for the others).
      The canvases are resized for real (not stretched by CSS), so the curves, fits and axis
      labels stay sharp. Clamped so that the window fits in the browser window.
      */

      if (typeof traj_box_size !== 'object' || !traj_box_size){ traj_box_size = { w:300, f:1 } }
      var sz = traj_box_size
      sz.w = Math.round(Math.max(240, Math.min(window.innerWidth - 40, +sz.w || 300)))
      sz.f = Math.max(0.6, Math.min(8, +sz.f || 1))
      function set(f){
            for (var id in TRAJ_CANVAS_BASE){
                  var cv = document.getElementById(id); if (!cv){ continue }
                  var w = sz.w, h = Math.round(TRAJ_CANVAS_BASE[id][1]*f)
                  if (cv.width !== w){ cv.width = w }
                  if (cv.height !== h){ cv.height = h }
            }
      }
      set(sz.f)
      var box = document.getElementById('trajectories_box')
      if (box && box.offsetParent !== null){                 // visible: keep its bottom inside the window
            var over = box.getBoundingClientRect().bottom - (window.innerHeight - 8)
            var H0 = traj_visible_base_height()
            if (over > 0 && H0 > 0){ sz.f = Math.max(0.6, sz.f - over/H0); set(sz.f) }
      }
      if (typeof draw_trajectories === 'function' && typeof show_trajectories !== 'undefined' && show_trajectories){ draw_trajectories() }
}

function traj_visible_base_height(){                       // sum of the base heights of the graphs shown
      var h = 0
      for (var id in TRAJ_CANVAS_BASE){
            var cv = document.getElementById(id)
            if (cv && cv.offsetParent !== null){ h += TRAJ_CANVAS_BASE[id][1] }
      }
      return h
}

function setup_traj_box_resize(){

      /*
      Grip in the bottom-right corner: dragging right widens every graph, dragging down makes
      them taller (the extra height is shared between the graphs shown). Double-click: back to
      the default size. The window stops the mouse events from reaching the scene (bubbling),
      so the drag is followed in the CAPTURE phase on window -- it keeps working when the
      cursor passes over the window itself, while shrinking.
      */

      var box = document.getElementById('trajectories_box'); if (!box || document.getElementById('traj_resize')){ return }
      var grip = document.createElement('div')
      grip.id = 'traj_resize'
      grip.title = 'resize the graphs (drag) · double-click = default size'
      grip.style.cssText = 'position:absolute; right:1px; bottom:1px; width:15px; height:15px; cursor:nwse-resize; z-index:3; '
                         + 'border-radius:0 0 4px 0; background:repeating-linear-gradient(135deg, transparent 0 2px, #999 2px 3px)'
      box.appendChild(grip)
      var drag = null
      grip.addEventListener('mousedown', function(e){
            drag = { x:e.clientX, y:e.clientY, w:traj_box_size.w, f:traj_box_size.f, H0:traj_visible_base_height() || 150 }
            e.preventDefault(); e.stopPropagation()
      })
      window.addEventListener('mousemove', function(e){
            if (!drag){ return }
            traj_box_size.w = drag.w + (e.clientX - drag.x)
            traj_box_size.f = drag.f + (e.clientY - drag.y)/drag.H0
            apply_traj_box_size()
            e.preventDefault()
      }, true)
      window.addEventListener('mouseup', function(){
            if (!drag){ return }
            drag = null
            if (typeof save_monitoring_prefs === 'function'){ save_monitoring_prefs() }
      }, true)
      grip.addEventListener('dblclick', function(e){
            e.stopPropagation()
            traj_box_size = { w:300, f:1 }
            apply_traj_box_size()
            if (typeof save_monitoring_prefs === 'function'){ save_monitoring_prefs() }
      })
}

function reset_trajectory(obj){                             // (re)starts recording from the current position
      obj.traj = { x:[], y:[], z:[], msd:[], v:[], hid:[], x0:null, y0:null, z0:null, zsum:0, zcount:0, vsum:0, vcount:0 }  // hid[k]=true if sample k was recorded while HIDDEN (un-checked) -> drawn dashed. zsum/zcount & vsum/vcount: ⟨z⟩ / ⟨|v|⟩ since reset
}

function reset_all_trajectories(){
      if (typeof report_library_capture === 'function'){ report_library_capture() }   // safety net: save the finished run's curves before we zero them
      if (typeof mon_fired !== 'undefined'){ for (var _w in mon_fired){ mon_fired[_w] = false } }   // re-arm the observation chronos
      if (typeof mon_update_chrono_display === 'function'){ setTimeout(mon_update_chrono_display, 0) }   // countdown back to the full target (sim_time just zeroed)
      if (typeof clear_traj_zoom === 'function'){ clear_traj_zoom() }   // restart with an auto-fit view
      sim_time = 0                                                      // the timer restarts with the plots ("since the last Reset")
      traj_t = []                                                       // ... and so does the sample -> time table
      var t = acquired_objects(); for (var i=0;i<t.length;i++){ reset_trajectory(t[i]) }  // Reset zeroes ALL curves (visible AND hidden)
      if (typeof traj_pick_clear === 'function'){ traj_pick_clear(); traj_fit_reset_cache() }   // the picked samples are gone
}

function record_trajectories(){                             // called each animation frame

      if (!show_trajectories){ return }
      var t = acquired_objects()                            // record every acquired curve, even un-checked (hidden) ones -> no gap on re-check
      if (t.length){                                        // one timestamp per recorded frame (shared by all the curves)
            traj_t.push(sim_time)
            if (traj_t.length > TRAJ_MAX){ traj_t.shift() }
      }
      for (var i=0;i<t.length;i++){
            var o = t[i]; if (!o.traj){ reset_trajectory(o) }
            var tr = o.traj
            if (tr.x0 === null){ tr.x0 = o.position.x; tr.y0 = o.position.y; tr.z0 = o.position.z }  // origin r0
            var dx = o.position.x-tr.x0, dy = o.position.y-tr.y0, dz = o.position.z-tr.z0
            tr.x.push(o.position.x); tr.y.push(o.position.y); tr.z.push(o.position.z); tr.msd.push(dx*dx+dy*dy+dz*dz)  // |r-r0|²
            var sp = o.speed                               // |velocity| = speed magnitude at this sample
            var vmag = sp ? Math.sqrt(sp.x*sp.x + sp.y*sp.y + sp.z*sp.z) : 0
            tr.v.push(vmag)
            tr.hid.push(!o.track_trajectory)               // was this sample acquired while hidden? -> dashed on re-display
            tr.zsum += o.position.z; tr.zcount++            // cumulative z mean since the reset (all points, not just the window)
            tr.vsum += vmag; tr.vcount++                    // cumulative ⟨|v|⟩ mean since the reset
            if (tr.x.length > TRAJ_MAX){ tr.x.shift(); tr.y.shift(); tr.z.shift(); tr.msd.shift(); tr.v.shift(); tr.hid.shift() }
      }
      draw_trajectories()

}

function traj_stride(n){ return Math.max(1, Math.ceil(n / TRAJ_DRAW_MAX)) }  // decimation: at most TRAJ_DRAW_MAX points

function traj_time_at(k, n){

      /*
      Simulation time (u.a.) of sample k of a curve holding n samples. traj_t is aligned on
      the LAST sample (both are fed on the same frames, but a curve acquired later — or one
      trimmed by TRAJ_MAX — is shorter), so index k of the curve is index k+(len-n) of traj_t.
      */

      var tt = traj_t
      var g = (typeof exp_longest_t === 'function') ? exp_longest_t() : null   // a kept run longer than this one
      if (g && g.length > tt.length){ tt = g }
      var len = tt.length; if (!len){ return 0 }
      var i = Math.round(k) + (len - n)
      if (i < 0){ i = 0 } if (i > len-1){ i = len-1 }
      return tt[i]
}

function traj_sec(ua){ return ua / UA_PER_SEC }             // u.a. -> seconds (1 u.a. = 100 ms)
function fmt_traj_sec(ua){                                  // seconds, short: 3 significant-ish digits
      var s = traj_sec(ua)
      return (s >= 100) ? s.toFixed(0) : (s >= 10 ? s.toFixed(1) : s.toFixed(2))
}

function draw_traj_time_axis(ctx, L, T, PW, PH, a0, a1, n){

      /*
      Graduations of the TIME axis (z(t), MSD, |v|(t)). The plots' x data coordinate is the
      sample index: each tick is converted to seconds through traj_t. The unit « t (s) » is
      written under the LAST graduation — the total elapsed time stays in the window header.
      */

      var y = T + PH
      var span = traj_sec(traj_time_at(a1,n) - traj_time_at(a0,n))
      var dec = (span >= 100) ? 0 : (span >= 10 ? 1 : 2)    // same number of decimals on every graduation
      ctx.save()
      ctx.font = '9px sans-serif'; ctx.fillStyle = '#666'; ctx.strokeStyle = '#bbb'; ctx.lineWidth = 1
      ctx.textBaseline = 'top'
      for (var g = 0; g <= 4; g++){
            var x = L + PW*g/4
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y+3); ctx.stroke()   // tick mark
            ctx.textAlign = (g === 0) ? 'left' : (g === 4 ? 'right' : 'center')
            ctx.fillText(traj_sec(traj_time_at(a0 + (a1-a0)*g/4, n)).toFixed(dec), x, y+4)
      }
      ctx.textAlign = 'right'; ctx.fillStyle = '#888'
      ctx.fillText('t (s)', L+PW, y+13)                     // unit under the last graduation
      ctx.restore()
}

function stroke_traj_curve(ctx, XY, HD, color){
      // Draw a polyline (pixel points XY) splitting it into runs: SOLID where the sample was
      // visible, DASHED where it was recorded while hidden (HD[k] === true).
      if (!XY || XY.length < 2){ return }
      ctx.strokeStyle = color; ctx.lineWidth = 1.5
      var i = 0
      while (i < XY.length-1){
            var h = !!HD[i+1]                                 // segment i->i+1 styled by the incoming sample's hidden flag
            ctx.setLineDash(h ? [4,3] : [])
            ctx.beginPath(); ctx.moveTo(XY[i].x, XY[i].y); ctx.lineTo(XY[i+1].x, XY[i+1].y)
            var j = i+1
            while (j+1 < XY.length && !!HD[j+1] === h){ j++; ctx.lineTo(XY[j].x, XY[j].y) }
            ctx.stroke(); i = j
      }
      ctx.setLineDash([])
}

/*
Rubber-band zoom on the trajectory graphs. Each canvas has:
  - traj_zoom[key]: null (auto-fit) or {a0,a1,b0,b1} = domain imposed in DATA coordinates
                     (a = abscissa, b = ordinate; for z(t)/MSD the abscissa is the sample index)
  - traj_view[key]: last displayed transform {L,T,W,H (plot rect in px), a0,a1,b0,b1 (domain)}
                     -> allows inverting pixel -> data on release of the rectangle.
Drag = zoom on the rectangle; double-click = return to auto-fit.
*/
var traj_zoom = { xy:null, z:null, msd:null, v:null }        // applied zoom domain (data coords) or null = auto-fit
var traj_view = { xy:null, z:null, msd:null, v:null }        // last displayed transform {L,T,W,H,a0,a1,b0,b1}
var traj_sel  = { xy:null, z:null, msd:null, v:null }        // PENDING selection window (data coords) awaiting a click to zoom/cancel
var traj_tool = { xy:'pan', z:'pan', msd:'pan', v:'pan' }    // tool WHEN ZOOMED: 'pan' (default, hand cursor) or 'select' (rubber-band). Toggled by right-click.
var traj_hover = { xy:null, z:null, msd:null, v:null }      // which border is hovered per graph -> its triangle handle shows (only on hover, no clutter)
var traj_drag = null                                        // active gesture: {canvasId, key, mode:'select'|'pan'|'edge', ...} (one at a time)

// pixel <-> data conversions given a view v = {L,T,W,H,a0,a1,b0,b1} (b grows upward: top = b1)
function traj_px_x(v,a){ return v.L + (a-v.a0)/((v.a1-v.a0)||1)*v.W }
function traj_px_y(v,b){ return v.T + (1-(b-v.b0)/((v.b1-v.b0)||1))*v.H }
function traj_data_x(v,x){ return v.a0 + (x-v.L)/(v.W||1)*(v.a1-v.a0) }
function traj_data_y(v,y){ return v.b0 + (1-(y-v.T)/(v.H||1))*(v.b1-v.b0) }

// real-time sliding window (time axis): when the right handle is "stuck to now" (followX),
// pin a1 to the latest sample each frame and slide a0 to keep the window width constant.
function traj_follow_slide(key, n){
      var z = traj_zoom[key]
      if (z && z.followX && n > 1){
            if (z.fixedWidth){ var w = z.a1 - z.a0; z.a1 = n-1; z.a0 = Math.max(0, (n-1) - w) }  // fixed-width window: slides, keeps its width
            else { z.a1 = n-1 }                                                                  // growing window (default): a1 follows real time, a0 stays
      }
}

// Interval handles = small triangles. Rest positions are INSET from the corners so the two
// handles that share a corner (start-time a0 & min-value b0 at the bottom-left, etc.) never
// overlap. Each handle is grabbed by a hit-box around its drawn position (cf. traj_handle_at),
// so "grab the triangle you see" always maps to the right bound — no corner-priority ambiguity.
var TRAJ_HANDLE_OFF = 11, TRAJ_HANDLE_HIT = 10

function traj_handle_points(v){
      var xL=v.L, xR=v.L+v.W, yT=v.T, yB=v.T+v.H, O=TRAJ_HANDLE_OFF
      return [
            { edge:'left',   cx:xL+O, cy:yB,   dir:'up'    },   // a0 = start of the time window (the end a1 = real time, no handle)
            { edge:'top',    cx:xL,   cy:yT+O, dir:'right' },   // b1 = max value
            { edge:'bottom', cx:xL,   cy:yB-O, dir:'right' }    // b0 = min value
      ]
}

function traj_handle_at(v, p){                              // which handle is under p (hit-box), or null
      var pts = traj_handle_points(v), best = null, bd = 1e9
      for (var i=0;i<pts.length;i++){
            var h = pts[i], d = Math.max(Math.abs(p.x-h.cx), Math.abs(p.y-h.cy))
            if (d <= TRAJ_HANDLE_HIT && d < bd){ bd = d; best = h.edge }
      }
      return best
}

function draw_traj_handles(){

      /*
      Draw the hovered (or dragged) interval handle only. Dragging one moves ONLY the triangle
      (+ a dashed guide line at the future cut); the axis rescale happens on release.
      */

      var ids = { xy:'traj_canvas', z:'z_canvas', msd:'msd_canvas', v:'v_canvas' }
      for (var key in ids){
            var v = traj_view[key]; if (!v){ continue }
            var drag = (traj_drag && traj_drag.mode==='edge' && traj_drag.key===key) ? traj_drag : null
            var active = drag ? drag.edge : traj_hover[key]      // only the hovered/dragged handle shows
            if (!active){ continue }
            var cv = document.getElementById(ids[key]); if (!cv){ continue }
            var ctx = cv.getContext('2d')
            var xL=v.L, xR=v.L+v.W, yT=v.T, yB=v.T+v.H
            function tri(cx, cy, dir, hot){
                  ctx.save(); ctx.fillStyle = hot ? '#0077ff' : '#888'; ctx.beginPath()
                  if (dir==='up'){ ctx.moveTo(cx, cy-7); ctx.lineTo(cx-4, cy); ctx.lineTo(cx+4, cy) }
                  else {           ctx.moveTo(cx+7, cy); ctx.lineTo(cx, cy-4); ctx.lineTo(cx, cy+4) }   // 'right'
                  ctx.closePath(); ctx.fill(); ctx.restore()
            }
            function guide(vertical, at){
                  ctx.save(); ctx.strokeStyle='rgba(0,119,255,0.6)'; ctx.setLineDash([4,3]); ctx.beginPath()
                  if (vertical){ ctx.moveTo(at,yT); ctx.lineTo(at,yB) } else { ctx.moveTo(xL,at); ctx.lineTo(xR,at) }
                  ctx.stroke(); ctx.restore()
            }
            var pts = traj_handle_points(v), hp = null
            for (var i=0;i<pts.length;i++){ if (pts[i].edge===active){ hp = pts[i] } }
            if (!hp){ continue }
            if (active==='left' || active==='right'){           // time bound: slides horizontally on the bottom axis
                  var x = drag ? drag.previewX : hp.cx
                  if (drag){ guide(true, x) }
                  tri(x, yB, 'up', !!drag)
            } else {                                            // value bound: slides vertically on the left axis
                  var y = drag ? drag.previewY : hp.cy
                  if (drag){ guide(false, y) }
                  tri(xL, y, 'right', !!drag)
            }
      }
}

function draw_traj_follow_badge(){                          // "⏱ live" marker on graphs whose right handle follows real time
      var ids = { z:'z_canvas', msd:'msd_canvas', v:'v_canvas' }
      for (var key in ids){
            var z = traj_zoom[key], v = traj_view[key]; if (!z || !z.followX || !v){ continue }
            var cv = document.getElementById(ids[key]); if (!cv){ continue }
            var ctx = cv.getContext('2d')
            var moving = !!z.fixedWidth                        // fixed-WIDTH window slides -> "moving"; growing window (left edge pinned) -> "fixed"
            var label = moving ? 'moving' : 'fixed'
            ctx.save(); ctx.font='bold 9px sans-serif'; ctx.textBaseline='top'
            var iconW = 15, gap = 3, labelW = ctx.measureText(label).width
            var x0 = v.L + v.W - (iconW + gap + labelW), y0 = v.T + 4
            draw_follow_icon(ctx, x0, y0, moving)
            ctx.fillStyle='#0a8f27'; ctx.textAlign='left'; ctx.fillText(label, x0 + iconW + gap, y0)
            ctx.restore()
      }
}

function draw_follow_icon(ctx, x, y, moving){
      // Two vertical bars = the window edges. "moving": a left arrow (the window slides).
      // "fixed": two triangles clamp the FIRST (left) bar (the left edge is pinned = growing window).
      var h=9, bx1=x+5, bx2=x+11, top=y, bot=y+h
      ctx.save(); ctx.strokeStyle='#0a8f27'; ctx.fillStyle='#0a8f27'; ctx.lineWidth=1.4; ctx.setLineDash([])
      ctx.beginPath(); ctx.moveTo(bx1,top); ctx.lineTo(bx1,bot); ctx.moveTo(bx2,top); ctx.lineTo(bx2,bot); ctx.stroke()
      if (moving){
            var ay = y + h/2                                   // left-pointing arrowhead
            ctx.beginPath(); ctx.moveTo(x, ay); ctx.lineTo(x+4, ay-3); ctx.lineTo(x+4, ay+3); ctx.closePath(); ctx.fill()
      } else {
            ctx.beginPath(); ctx.moveTo(bx1-3,top-3); ctx.lineTo(bx1+3,top-3); ctx.lineTo(bx1,top); ctx.closePath(); ctx.fill()  // top clamp ▼
            ctx.beginPath(); ctx.moveTo(bx1-3,bot+3); ctx.lineTo(bx1+3,bot+3); ctx.lineTo(bx1,bot); ctx.closePath(); ctx.fill()  // bottom clamp ▲
      }
      ctx.restore()
}
var _traj_zoom_setup = false

function clear_traj_zoom(){ traj_zoom = { xy:null, z:null, msd:null, v:null }; traj_sel = { xy:null, z:null, msd:null, v:null } }

function hide_traj_tooltip(){ var el=document.getElementById('traj_tooltip'); if(el){ el.style.display='none' } }

function show_traj_tooltip(clientX, clientY, groups, label, timeUA){

      /*
      Tooltip when hovering a curve or a mean line: one entry per hovered (color, mass, radius)
      — several particles of the same color/mass/radius then share a single summary line (mean
      of their values, with ×N), otherwise 2000 balls of one color would give 2000 lines.
      `label` = what the value is (e.g. '⟨z⟩', '|v|'). `timeUA` (optional) = simulation time of
      the hovered point, shown as a header line.
      */

      var el = document.getElementById('traj_tooltip'); if (!el){ return }
      label = label || '⟨z⟩'
      var html = ''
      if (timeUA != null){
            html += '<div style="white-space:nowrap; color:#bbb; margin-bottom:2px">'
                  + 't = ' + timeUA.toFixed(1) + ' a.u. (' + fmt_traj_sec(timeUA) + ' s)</div>'
      }
      for (var i=0;i<groups.length;i++){
            var g = groups[i], mean = g.sum/g.count
            html += '<div style="display:flex; align-items:center; gap:4px; white-space:nowrap">'
                  + '<span style="display:inline-block; width:9px; height:9px; border:1px solid #999; background:' + g.color + '"></span>'
                  + 'mass ' + fmt_energy(g.mass)
                  + (g.radius !== undefined && g.radius !== null ? ' — radius ' + fmt_energy(g.radius) : '')
                  + ' — ' + label + ' = ' + fmt_energy(mean)
                  + (g.count > 1 ? ' <span style="color:#bbb">(×' + g.count + ')</span>' : '')
                  + '</div>'
      }
      el.innerHTML = html
      el.style.display = 'block'
      // positions near the cursor, staying within the window (flips to the left/above if it overflows)
      var pad = 12, w = el.offsetWidth, h = el.offsetHeight
      var x = clientX + pad; if (x + w > window.innerWidth - 4){ x = clientX - pad - w }
      var y = clientY + pad; if (y + h > window.innerHeight - 4){ y = clientY - pad - h }
      el.style.left = Math.max(4, x) + 'px'
      el.style.top  = Math.max(4, y) + 'px'
}

function draw_traj_drag_rect(){

      /*
      Selection rectangle, drawn AT THE END of draw_trajectories() and not in the
      mousemove handler: the animation calls draw_trajectories() each frame, which clears the canvas.
      Painted from the handler, the rectangle would disappear on the next frame — hence invisible.
      */

      if (!traj_drag || traj_drag.mode !== 'select'){ return }
      var cv = document.getElementById(traj_drag.canvasId); if (!cv){ return }
      var ctx = cv.getContext('2d')
      var x = Math.min(traj_drag.x0, traj_drag.x1), y = Math.min(traj_drag.y0, traj_drag.y1)
      var w = Math.abs(traj_drag.x1-traj_drag.x0), h = Math.abs(traj_drag.y1-traj_drag.y0)
      ctx.save(); ctx.fillStyle='rgba(0,119,255,0.12)'; ctx.strokeStyle='#0077ff'; ctx.lineWidth=1
      ctx.fillRect(x,y,w,h); ctx.strokeRect(x,y,w,h); ctx.restore()

}

function draw_traj_pending_sel(){

      /*
      The PENDING selection window (traj_sel[key], in data coords): drawn on top of each graph
      every frame until the user clicks inside it (-> zoom) or outside it (-> removed). Stored in
      data coords so it stays anchored to the curve as new samples arrive.
      */

      var ids = { xy:'traj_canvas', z:'z_canvas', msd:'msd_canvas', v:'v_canvas' }
      for (var key in ids){
            var s = traj_sel[key], v = traj_view[key]; if (!s || !v){ continue }
            var cv = document.getElementById(ids[key]); if (!cv){ continue }
            var ctx = cv.getContext('2d')
            var x0 = traj_px_x(v,Math.min(s.a0,s.a1)), x1 = traj_px_x(v,Math.max(s.a0,s.a1))
            var y0 = traj_px_y(v,Math.max(s.b0,s.b1)), y1 = traj_px_y(v,Math.min(s.b0,s.b1))   // b1(top) -> smaller y
            ctx.save()
            ctx.fillStyle='rgba(0,119,255,0.10)'; ctx.strokeStyle='#0077ff'; ctx.lineWidth=1; ctx.setLineDash([5,3])
            ctx.fillRect(x0,y0,x1-x0,y1-y0); ctx.strokeRect(x0,y0,x1-x0,y1-y0); ctx.setLineDash([])
            ctx.fillStyle='#0077ff'; ctx.font='9px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='top'
            if ((x1-x0)>44 && (y1-y0)>14){ ctx.fillText('click = zoom', (x0+x1)/2, y0+2) }
            ctx.restore()
      }

}

function _bind_traj_zoom(canvasId, key){

      /*
      Interaction model (chosen with the user):
        AUTO view (no zoom): drag draws a selection window (persistent). A click INSIDE it
              zooms to it; a click OUTSIDE removes it. A new drag replaces the window.
              RIGHT-CLICK freezes the current window and switches to drag (pan) — no zoom needed.
        ZOOMED view: drag = PAN (see contiguous zones). Double-click = back to auto.
              RIGHT-CLICK toggles the tool pan <-> select (zoom inside the zoom).
        BOTH: dragging a border handle (near an edge) sets that bound precisely (live).
      */

      var cv = document.getElementById(canvasId); if (!cv){ return }
      var EDGE = 6, CLICK = 4                                  // px: edge-handle grab distance / click-vs-drag threshold
      cv.style.cursor = 'crosshair'
      function pos(e){ var r=cv.getBoundingClientRect(); return { x:(e.clientX-r.left)*cv.width/r.width, y:(e.clientY-r.top)*cv.height/r.height } }
      function inPlot(v,p){ return p.x>=v.L-EDGE && p.x<=v.L+v.W+EDGE && p.y>=v.T-EDGE && p.y<=v.T+v.H+EDGE }
      function edgeAt(v,p){ return traj_handle_at(v,p) }   // grab the triangle handle under the cursor (hit-box, no corner ambiguity)
      function curDomain(v){ var z=traj_zoom[key]; return z ? {a0:z.a0,a1:z.a1,b0:z.b0,b1:z.b1} : {a0:v.a0,a1:v.a1,b0:v.b0,b1:v.b1} }

      cv.addEventListener('mousedown', function(e){
            e.stopPropagation()                               // keep TrackballControls (bound to document) from rotating the camera
            var v = traj_view[key]; if (!v){ return }
            var p = pos(e); if (!inPlot(v,p)){ return }
            e.preventDefault()
            var edge = edgeAt(v,p)
            if (edge){                                        // border handle (triangle) -> preview only, APPLIED ON RELEASE
                  traj_drag = { canvasId:canvasId, key:key, mode:'edge', edge:edge, moved:false,
                                wasZoom:!!traj_zoom[key], base:curDomain(v),
                                previewX:Math.max(v.L,Math.min(v.L+v.W,p.x)), previewY:Math.max(v.T,Math.min(v.T+v.H,p.y)) }
            } else if (traj_zoom[key] && traj_tool[key] !== 'select'){   // zoomed, pan tool (default) -> pan
                  traj_drag = { canvasId:canvasId, key:key, mode:'pan', x0:p.x, y0:p.y, moved:false, start:curDomain(v) }
            } else {                                           // auto view, OR zoomed with the 'select' tool -> draw a selection window
                  traj_drag = { canvasId:canvasId, key:key, mode:'select', x0:p.x, y0:p.y, x1:p.x, y1:p.y, moved:false, prevSel:traj_sel[key] }
            }
      })

      cv.addEventListener('mousemove', function(e){
            var v = traj_view[key]
            if (!traj_drag || traj_drag.key !== key){         // idle: cursor feedback + reveal the hovered handle
                  if (v){ var pp=pos(e), ed=inPlot(v,pp)?edgeAt(v,pp):null
                        cv.style.cursor = ed ? 'pointer'      // triangle handle (no double-arrow)
                                             : ((traj_zoom[key] && traj_tool[key] !== 'select') ? 'grab' : 'crosshair')
                        if (traj_hover[key] !== ed){ traj_hover[key] = ed; draw_trajectories() } }  // show/hide the triangle only on hover
                  return
            }
            e.stopPropagation()
            var p = pos(e)
            if (traj_drag.mode === 'select'){
                  traj_drag.x1 = Math.max(v.L, Math.min(v.L+v.W, p.x))
                  traj_drag.y1 = Math.max(v.T, Math.min(v.T+v.H, p.y))
                  if (Math.abs(traj_drag.x1-traj_drag.x0)>CLICK || Math.abs(traj_drag.y1-traj_drag.y0)>CLICK){ traj_drag.moved=true; traj_sel[key]=null }
                  draw_trajectories()
            } else if (traj_drag.mode === 'pan'){
                  var s = traj_drag.start
                  var da = (p.x-traj_drag.x0)/(v.W||1)*(s.a1-s.a0)     // drag right -> domain shifts left
                  var db = (p.y-traj_drag.y0)/(v.H||1)*(s.b1-s.b0)     // drag down  -> domain shifts up (top = high value)
                  traj_zoom[key] = { a0:s.a0-da, a1:s.a1-da, b0:s.b0+db, b1:s.b1+db }
                  traj_drag.moved = true; cv.style.cursor='grabbing'
                  draw_trajectories()
            } else if (traj_drag.mode === 'edge'){            // move the triangle preview only; axes stay put until release
                  traj_drag.previewX = Math.max(v.L, Math.min(v.L+v.W, p.x))
                  traj_drag.previewY = Math.max(v.T, Math.min(v.T+v.H, p.y))
                  traj_drag.moved = true
                  draw_trajectories()
            }
      })

      function finish(e, isUp){
            if (!traj_drag || traj_drag.key !== key){ return }
            var v = traj_view[key], d = traj_drag
            if (d.mode === 'select'){
                  if (d.moved && v){
                        var x0=Math.min(d.x0,d.x1), x1=Math.max(d.x0,d.x1), y0=Math.min(d.y0,d.y1), y1=Math.max(d.y0,d.y1)
                        if ((x1-x0)>CLICK && (y1-y0)>CLICK){
                              traj_sel[key] = { a0:traj_data_x(v,x0), a1:traj_data_x(v,x1), b0:traj_data_y(v,y1), b1:traj_data_y(v,y0) }
                        }
                  } else if (isUp && v){                       // a click (no drag): resolve against the previous pending window
                        var ps = d.prevSel
                        if (ps){
                              var p = pos(e), da = traj_data_x(v,p.x), db = traj_data_y(v,p.y)
                              var inside = da>=Math.min(ps.a0,ps.a1) && da<=Math.max(ps.a0,ps.a1) && db>=Math.min(ps.b0,ps.b1) && db<=Math.max(ps.b0,ps.b1)
                              if (inside){ traj_zoom[key] = { a0:ps.a0, a1:ps.a1, b0:ps.b0, b1:ps.b1 }; traj_sel[key]=null; traj_tool[key]='pan' }  // land in pan mode
                              else { traj_sel[key] = null }     // click outside -> remove the window
                        }
                  } else if (!isUp){ traj_sel[key] = d.prevSel } // left the canvas without a real click -> keep the previous window
            } else if (d.mode === 'edge' && d.moved && v){       // APPLY the new bound now (deferred from the drag)
                  // Modify the LIVE domain in place so a real-time-following window KEEPS sliding:
                  // only the dragged bound changes, a0/a1 and followX are preserved. Exception: the
                  // right edge = an explicit manual "end of time", which stops the follow.
                  var dom = traj_zoom[key] || curDomain(v), px = d.previewX, py = d.previewY
                  // A VALUE bound (top/bottom) must never break the time scrolling: the auto view is
                  // already "real-time" (newest sample at the right), so adjusting only the y-window
                  // keeps the time axis following (followX) instead of freezing it into a fixed zoom.
                  var keepsFollow = (!d.wasZoom && key !== 'xy')  // from the auto view (already real-time) -> keep following (grow by default)
                  if (d.edge==='left'){       var a=traj_data_x(v,px);  if (a  < dom.a1){ dom.a0=a } if (keepsFollow){ dom.followX=true } }
                  else if (d.edge==='top'){   var b1=traj_data_y(v,py); if (b1 > dom.b0){ dom.b1=b1 } if (keepsFollow){ dom.followX=true } }
                  else if (d.edge==='bottom'){var b0=traj_data_y(v,py); if (b0 < dom.b1){ dom.b0=b0 } if (keepsFollow){ dom.followX=true } }
                  traj_zoom[key] = dom
                  if (!d.wasZoom){ traj_tool[key] = 'pan' }       // came from auto view -> land in pan mode
            }
            traj_drag = null
            draw_trajectories()
      }
      cv.addEventListener('mouseup',   function(e){ e.stopPropagation(); finish(e, true) })
      cv.addEventListener('mouseleave',function(e){
            var hadHover = traj_hover[key] != null; traj_hover[key] = null
            finish(e, false)                          // ends any drag (and redraws)
            if (hadHover && !traj_drag){ draw_trajectories() }   // hide the hovered handle on leave
      })
      cv.addEventListener('dblclick',  function(e){ e.stopPropagation(); traj_zoom[key]=null; traj_sel[key]=null; traj_tool[key]='pan'; traj_drag=null; draw_trajectories() })

      // Right-click: on the LEFT time handle (a0) -> toggle the real-time window between GROWING
      // (a0 fixed, a1 follows -> the window widens, the default) and FIXED-WIDTH (slides, keeps its
      // width). Anywhere else -> switch to the drag (pan) tool: while zoomed it toggles pan <-> select,
      // and in the AUTO view it freezes the current window so that it can be dragged straight away
      // (the auto domain is recomputed from the data on every frame: there is nothing to pan until
      // it is frozen). Double-click still gives the full auto view back.
      cv.addEventListener('contextmenu', function(e){
            e.preventDefault(); e.stopPropagation()
            var v = traj_view[key]; if (!v){ return }
            var p = pos(e), edge = inPlot(v,p) ? edgeAt(v,p) : null
            if (edge === 'left' && key !== 'xy'){             // grow <-> fixed-width real-time window (time axis only)
                  if (!traj_zoom[key]){ traj_zoom[key] = curDomain(v); traj_zoom[key].followX = true; traj_zoom[key].fixedWidth = false; traj_tool[key]='pan' }
                  var z = traj_zoom[key]
                  if (!z.followX){ z.followX = true; z.fixedWidth = false }   // frozen -> growing (default)
                  else { z.fixedWidth = !z.fixedWidth }                       // growing <-> fixed-width
                  draw_trajectories()
            } else if (traj_zoom[key]){                        // toggle pan <-> select while zoomed
                  traj_tool[key] = (traj_tool[key] === 'select' ? 'pan' : 'select')
                  traj_sel[key] = null
                  draw_trajectories()
            } else {                                           // AUTO view -> freeze the current window and drag it
                  traj_zoom[key] = curDomain(v)
                  traj_zoom[key].followX = false                // a window being dragged must not keep sliding on its own
                  traj_tool[key] = 'pan'
                  traj_sel[key] = null
                  draw_trajectories()
            }
      })
}

// Hover over the CURVES themselves (not a mean line): at the cursor's x = sample index, take each
// tracked curve's value and, if its pixel y is close to the cursor, show the tooltip. Used for v(t),
// which has no visible mean line — hovering a curve then identifies it (color/mass/radius) and gives
// the INSTANTANEOUS value at that point plus the simulation time of the sample (not a mean).
function _bind_traj_curve_hover(canvasId, viewKey, field, label){
      var cv = document.getElementById(canvasId); if (!cv){ return }
      var THRESH = 6                                          // vertical capture distance (canvas px)
      function pos(e){ var r=cv.getBoundingClientRect(); return { x:(e.clientX-r.left)*cv.width/r.width, y:(e.clientY-r.top)*cv.height/r.height } }
      cv.addEventListener('mousemove', function(e){
            if (traj_drag){ hide_traj_tooltip(); return }     // in the middle of a zoom/pan -> no tooltip
            var v = traj_view[viewKey]; if (!v){ hide_traj_tooltip(); return }
            var p = pos(e)
            if (p.x < v.L || p.x > v.L+v.W || p.y < v.T || p.y > v.T+v.H){ hide_traj_tooltip(); return }
            var fh = (typeof traj_fit_hover === 'function') ? traj_fit_hover(viewKey, v, p) : ''
            if (fh){ show_traj_fit_tooltip(e.clientX, e.clientY, fh); return }   // on a fit line: its formula
            var idxF = traj_data_x(v, p.x)                     // data x = sample index (float)
            var t = tracked_objects(), groups = {}, order = [], hoveredT = null
            for (var i=0;i<t.length;i++){
                  var tr = t[i].traj; if (!tr || !tr[field] || tr[field].length < 2){ continue }
                  var n = tr[field].length, k = Math.round(idxF); if (k < 0){ k = 0 } if (k > n-1){ k = n-1 }
                  if (Math.abs(traj_px_y(v, tr[field][k]) - p.y) > THRESH){ continue }   // cursor near this curve?
                  var col = traj_color(t[i])
                  var mval = tr[field][k]                      // INSTANTANEOUS value at the hovered sample
                  if (hoveredT === null){ hoveredT = traj_time_at(k, n) }                // time of that sample (u.a.)
                  var key = col + '|' + t[i].mass + '|' + t[i].radius
                  if (!groups[key]){ groups[key] = { color:col, mass:t[i].mass, radius:t[i].radius, sum:0, count:0 }; order.push(key) }
                  groups[key].sum += mval; groups[key].count++
            }
            if (!order.length){ hide_traj_tooltip(); return }
            order.sort()
            show_traj_tooltip(e.clientX, e.clientY, order.slice(0,6).map(function(k){ return groups[k] }), label, hoveredT)
      })
      cv.addEventListener('mouseleave', hide_traj_tooltip)
}

function _bind_traj_fit_hover_xy(){                         // x–y: only the fit lines are hoverable
      var cv = document.getElementById('traj_canvas'); if (!cv){ return }
      cv.addEventListener('mousemove', function(e){
            if (traj_drag){ hide_traj_tooltip(); return }
            var r = cv.getBoundingClientRect(), p = { x:(e.clientX-r.left)*cv.width/r.width, y:(e.clientY-r.top)*cv.height/r.height }
            var fh = traj_fit_hover('xy', traj_view.xy, p)
            if (fh){ show_traj_fit_tooltip(e.clientX, e.clientY, fh) } else { hide_traj_tooltip() }
      })
      cv.addEventListener('mouseleave', hide_traj_tooltip)
}

function _bind_traj_pick(canvasId, viewKey){

      /*
      « pick » mode of the fits: a click adds / removes a point instead of zooming. Registered
      in the CAPTURE phase and stopped there, so the zoom handlers of the same canvas never
      see the click while the mode is armed.
      */

      var cv = document.getElementById(canvasId); if (!cv){ return }
      function armed(){ return traj_pick_armed(viewKey) >= 0 }
      cv.addEventListener('mousedown', function(e){
            if (!armed() || e.button !== 0){ return }
            e.stopImmediatePropagation(); e.preventDefault()
            var r = cv.getBoundingClientRect()
            if (traj_pick_at(viewKey, { x:(e.clientX-r.left)*cv.width/r.width, y:(e.clientY-r.top)*cv.height/r.height })){ draw_trajectories() }
      }, true)
      ;['mouseup', 'click', 'dblclick'].forEach(function(ev){
            cv.addEventListener(ev, function(e){ if (armed()){ e.stopImmediatePropagation() } }, true)
      })
}

function setup_traj_zoom(){                                 // idempotent: attaches the handlers only once
      if (_traj_zoom_setup){ return }
      _traj_zoom_setup = true
      _bind_traj_zoom('traj_canvas','xy'); _bind_traj_zoom('z_canvas','z'); _bind_traj_zoom('msd_canvas','msd'); _bind_traj_zoom('v_canvas','v')
      _bind_traj_curve_hover('z_canvas', 'z', 'z', 'z')                                    // a fit line first (formula), else the curve (value + time)
      _bind_traj_curve_hover('v_canvas', 'v', 'v', '|v|')
      _bind_traj_fit_hover_xy()
      _bind_traj_pick('traj_canvas', 'xy'); _bind_traj_pick('z_canvas', 'z'); _bind_traj_pick('v_canvas', 'v')
}

function draw_trajectories(){

      if (mon_view.traj){ mon_draw_frozen('traj'); return }      // a saved figure is displayed -> skip the live graphs
      setup_traj_zoom()
      refresh_traj_color_filters()                              // checkboxes: colors to track
      update_traj_time()
      var t = tracked_objects()
      if (typeof exp_traj_ghosts === 'function'){ t = exp_traj_ghosts().concat(t) }   // the Experiment tab's kept runs, drawn first (under)
      traj_fits = { xy:[], z:[], v:[] }                         // fit lines of this drawing (hover)
      if (typeof traj_fit_curve_lists === 'function'){ traj_fit_curve_lists() }   // curve selectors follow the tracked set
      function fit_each(view){ return traj_fit_any(view) }          // the fits on « all points », per curve
      function fit_hide(view){ return traj_fit_hide_curves(view) }   // « fit only »: the curves are hidden

      //---- window 1: trajectories (x-y projection, isotropic scale if no zoom) ----
      var cv = document.getElementById('traj_canvas')
      if (cv){
            var ctx = cv.getContext('2d'), W = cv.width, H = cv.height
            ctx.clearRect(0,0,W,H)
            var xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity, npts=0
            for (var i=0;i<t.length;i++){ var tr=t[i].traj; if(!tr||!tr.x.length)continue
                  var n=tr.x.length, st=traj_stride(n)
                  for (var k=0;k<n;k+=st){ npts++
                        if(tr.x[k]<xmin)xmin=tr.x[k]; if(tr.x[k]>xmax)xmax=tr.x[k]
                        if(tr.y[k]<ymin)ymin=tr.y[k]; if(tr.y[k]>ymax)ymax=tr.y[k] }
                  var lx=tr.x[n-1], ly=tr.y[n-1]                 // always include the last point
                  if(lx<xmin)xmin=lx; if(lx>xmax)xmax=lx; if(ly<ymin)ymin=ly; if(ly>ymax)ymax=ly }
            if (npts>0){
                  var dom
                  if (traj_zoom.xy){ dom = traj_zoom.xy }
                  else { var cxx=(xmin+xmax)/2, cyy=(ymin+ymax)/2, half=Math.max((xmax-xmin)||1,(ymax-ymin)||1)*0.55
                        dom = { a0:cxx-half, a1:cxx+half, b0:cyy-half, b1:cyy+half } }   // square domain -> isotropic
                  var pad=10, side=Math.min(W,H)-2*pad, L=(W-side)/2, T=(H-side)/2, PW=side, PH=side
                  traj_view.xy = { L:L, T:T, W:PW, H:PH, a0:dom.a0, a1:dom.a1, b0:dom.b0, b1:dom.b1 }
                  var PX=function(x){ return L + (x-dom.a0)/((dom.a1-dom.a0)||1)*PW }
                  var PY=function(y){ return T + (1-(y-dom.b0)/((dom.b1-dom.b0)||1))*PH }
                  ctx.strokeStyle='#ddd'; ctx.lineWidth=1; ctx.strokeRect(L,T,PW,PH)   // frame of the plot area
                  ctx.save(); ctx.beginPath(); ctx.rect(L,T,PW,PH); ctx.clip()          // only shows the interior (useful when zoomed)
                  for (var i=0;i<t.length;i++){ var tr=t[i].traj; if(!tr||tr.x.length<2)continue
                        var n=tr.x.length, st=traj_stride(n), col=traj_color(t[i])
                        if (!fit_hide('xy')){
                              var XY=[], HD=[]
                              for (var k=0;k<n;k+=st){ XY.push({x:PX(tr.x[k]),y:PY(tr.y[k])}); HD.push(!!(tr.hid&&tr.hid[k])) }
                              XY.push({x:PX(tr.x[n-1]),y:PY(tr.y[n-1])}); HD.push(!!(tr.hid&&tr.hid[n-1]))   // last point
                              stroke_traj_curve(ctx, XY, HD, col)
                              ctx.fillStyle=col; ctx.beginPath(); ctx.arc(PX(tr.x[n-1]),PY(tr.y[n-1]),3,0,2*Math.PI); ctx.fill()
                        }
                        if (fit_each('xy')){ draw_traj_fit_xy(ctx, t[i], PX, PY, col) }
                  }
                  draw_traj_picks(ctx, 'xy', PX, PY)
                  ctx.restore()
            } else { traj_view.xy = null }
      }

      //---- window z(t): altitude z vs time (sample index) ----
      var cvz = document.getElementById('z_canvas')
      if (cvz){
            var cz = cvz.getContext('2d'), Wz=cvz.width, Hz=cvz.height
            cz.clearRect(0,0,Wz,Hz)
            var nz=0, zmax=0                                 // y axis anchored at 0 (zmin = 0)
            for (var i=0;i<t.length;i++){ var tr=t[i].traj; if(!tr||!tr.z||!tr.z.length)continue
                  if(tr.z.length>nz)nz=tr.z.length
                  var n=tr.z.length, st=traj_stride(n)
                  for(var k=0;k<n;k+=st){ if(tr.z[k]>zmax)zmax=tr.z[k] }
                  if(tr.z[n-1]>zmax)zmax=tr.z[n-1] }
            if (nz>1 && zmax>0){
                  traj_follow_slide('z', nz)                  // real-time sliding window if the right handle is stuck to now
                  var dz = traj_zoom.z || { a0:0, a1:nz-1, b0:0, b1:zmax }
                  var zL=46, zT=6, zB=24, zR=4, L=zL, T=zT, PW=Wz-zL-zR, PH=Hz-zT-zB   // zB: room for the time graduations + « t (s) »
                  traj_view.z = { L:L, T:T, W:PW, H:PH, a0:dz.a0, a1:dz.a1, b0:dz.b0, b1:dz.b1 }
                  var ZX=function(k){ return L + (k-dz.a0)/((dz.a1-dz.a0)||1)*PW }
                  var ZY=function(v){ return T + (1-(v-dz.b0)/((dz.b1-dz.b0)||1))*PH }
                  cz.font='10px sans-serif'; cz.fillStyle='#666'; cz.textAlign='right'; cz.textBaseline='middle'
                  for (var g=0;g<=4;g++){ var v=dz.b0+(dz.b1-dz.b0)*g/4, y=ZY(v); cz.strokeStyle='#eee'; cz.lineWidth=1
                        cz.beginPath(); cz.moveTo(L,y); cz.lineTo(L+PW,y); cz.stroke(); cz.fillText(fmt_energy(v),L-4,y) }
                  cz.save(); cz.beginPath(); cz.rect(L,T,PW,PH); cz.clip()
                  for (var i=0;i<t.length;i++){ var tr=t[i].traj; if(!tr||!tr.z||tr.z.length<2)continue
                        var n=tr.z.length, st=traj_stride(n), col=traj_color(t[i])
                        //--- z(t): curve (hidden in « fit only » mode)
                        if (!fit_hide('z')){
                              var XY=[], HD=[]
                              for (var k=0;k<n;k+=st){ XY.push({x:ZX(k),y:ZY(tr.z[k])}); HD.push(!!(tr.hid&&tr.hid[k])) }
                              XY.push({x:ZX(n-1),y:ZY(tr.z[n-1])}); HD.push(!!(tr.hid&&tr.hid[n-1]))   // last point
                              stroke_traj_curve(cz, XY, HD, col)
                        }
                        //--- fit over the displayed window (the mean is the degree-0 one)
                        if (fit_each('z')){ draw_traj_fit_time(cz, 'z', t[i], n, dz.a0, dz.a1, ZX, ZY, col) }
                  }
                  draw_traj_picks(cz, 'z', ZX, ZY)
                  cz.restore()
                  draw_traj_time_axis(cz, L, T, PW, PH, dz.a0, dz.a1, nz)   // time graduations + « t (s) »
            } else { traj_view.z = null }
      }

      //---- window 2: MSD |r-r0|² vs time (sample index) ----
      var cv2 = document.getElementById('msd_canvas')
      if (cv2){
            var c2 = cv2.getContext('2d'), W2=cv2.width, H2=cv2.height
            c2.clearRect(0,0,W2,H2)
            var nmax=0, vmaxm=0
            for (var i=0;i<t.length;i++){ var tr=t[i].traj; if(!tr||!tr.msd.length)continue
                  if(tr.msd.length>nmax)nmax=tr.msd.length
                  var n=tr.msd.length, st=traj_stride(n)
                  for(var k=0;k<n;k+=st){ if(tr.msd[k]>vmaxm)vmaxm=tr.msd[k] }
                  if(tr.msd[n-1]>vmaxm)vmaxm=tr.msd[n-1] }
            if (nmax>1 && vmaxm>0){
                  traj_follow_slide('msd', nmax)
                  var dm = traj_zoom.msd || { a0:0, a1:nmax-1, b0:0, b1:vmaxm }
                  var ML=46, MT=6, MB=24, MR=4, L=ML, T=MT, PW=W2-ML-MR, PH=H2-MT-MB   // MB: room for the time graduations + « t (s) »
                  traj_view.msd = { L:L, T:T, W:PW, H:PH, a0:dm.a0, a1:dm.a1, b0:dm.b0, b1:dm.b1 }
                  var MX=function(k){ return L + (k-dm.a0)/((dm.a1-dm.a0)||1)*PW }
                  var MY=function(v){ return T + (1-(v-dm.b0)/((dm.b1-dm.b0)||1))*PH }
                  c2.font='10px sans-serif'; c2.fillStyle='#666'; c2.textAlign='right'; c2.textBaseline='middle'
                  for (var g=0;g<=4;g++){ var v=dm.b0+(dm.b1-dm.b0)*g/4, y=MY(v); c2.strokeStyle='#eee'; c2.lineWidth=1
                        c2.beginPath(); c2.moveTo(L,y); c2.lineTo(L+PW,y); c2.stroke(); c2.fillText(fmt_energy(v),L-4,y) }
                  c2.save(); c2.beginPath(); c2.rect(L,T,PW,PH); c2.clip()
                  for (var i=0;i<t.length;i++){ var tr=t[i].traj; if(!tr||tr.msd.length<2)continue
                        var n=tr.msd.length, st=traj_stride(n)
                        var XY=[], HD=[]
                        for (var k=0;k<n;k+=st){ XY.push({x:MX(k),y:MY(tr.msd[k])}); HD.push(!!(tr.hid&&tr.hid[k])) }
                        XY.push({x:MX(n-1),y:MY(tr.msd[n-1])}); HD.push(!!(tr.hid&&tr.hid[n-1]))   // last point
                        stroke_traj_curve(c2, XY, HD, traj_color(t[i]))
                  }
                  c2.restore()
                  draw_traj_time_axis(c2, L, T, PW, PH, dm.a0, dm.a1, nmax)   // time graduations + « t (s) »
            } else { traj_view.msd = null }
      }

      //---- window |v|(t): velocity magnitude vs time (sample index) ----
      var cvv = document.getElementById('v_canvas')
      if (cvv){
            var c3 = cvv.getContext('2d'), W3=cvv.width, H3=cvv.height
            c3.clearRect(0,0,W3,H3)
            var nmaxv=0, vmaxv=0
            for (var i=0;i<t.length;i++){ var tr=t[i].traj; if(!tr||!tr.v||!tr.v.length)continue
                  if(tr.v.length>nmaxv)nmaxv=tr.v.length
                  var n=tr.v.length, st=traj_stride(n)
                  for(var k=0;k<n;k+=st){ if(tr.v[k]>vmaxv)vmaxv=tr.v[k] }
                  if(tr.v[n-1]>vmaxv)vmaxv=tr.v[n-1] }
            if (nmaxv>1 && vmaxv>0){
                  traj_follow_slide('v', nmaxv)
                  var dvv = traj_zoom.v || { a0:0, a1:nmaxv-1, b0:0, b1:vmaxv }
                  var VL=46, VT=6, VB=24, VR=4, L=VL, T=VT, PW=W3-VL-VR, PH=H3-VT-VB   // VB: room for the time graduations + « t (s) »
                  traj_view.v = { L:L, T:T, W:PW, H:PH, a0:dvv.a0, a1:dvv.a1, b0:dvv.b0, b1:dvv.b1 }
                  var VX=function(k){ return L + (k-dvv.a0)/((dvv.a1-dvv.a0)||1)*PW }
                  var VY=function(v){ return T + (1-(v-dvv.b0)/((dvv.b1-dvv.b0)||1))*PH }
                  c3.font='10px sans-serif'; c3.fillStyle='#666'; c3.textAlign='right'; c3.textBaseline='middle'
                  for (var g=0;g<=4;g++){ var v=dvv.b0+(dvv.b1-dvv.b0)*g/4, y=VY(v); c3.strokeStyle='#eee'; c3.lineWidth=1
                        c3.beginPath(); c3.moveTo(L,y); c3.lineTo(L+PW,y); c3.stroke(); c3.fillText(fmt_energy(v),L-4,y) }
                  c3.save(); c3.beginPath(); c3.rect(L,T,PW,PH); c3.clip()
                  for (var i=0;i<t.length;i++){ var tr=t[i].traj; if(!tr||!tr.v||tr.v.length<2)continue
                        var n=tr.v.length, st=traj_stride(n), colv=traj_color(t[i])
                        if (!fit_hide('v')){
                              var XY=[], HD=[]
                              for (var k=0;k<n;k+=st){ XY.push({x:VX(k),y:VY(tr.v[k])}); HD.push(!!(tr.hid&&tr.hid[k])) }
                              XY.push({x:VX(n-1),y:VY(tr.v[n-1])}); HD.push(!!(tr.hid&&tr.hid[n-1]))   // last point
                              stroke_traj_curve(c3, XY, HD, colv)
                        }
                        if (fit_each('v')){ draw_traj_fit_time(c3, 'v', t[i], n, dvv.a0, dvv.a1, VX, VY, colv) }
                  }
                  draw_traj_picks(c3, 'v', VX, VY)
                  c3.restore()
                  draw_traj_time_axis(c3, L, T, PW, PH, dvv.a0, dvv.a1, nmaxv)   // time graduations + « t (s) »
            } else { traj_view.v = null }
      }

      if (typeof traj_fit_table === 'function'){ traj_fit_table('xy'); traj_fit_table('z'); traj_fit_table('v') }   // fits compared under each graph
      draw_traj_pending_sel()                                   // persistent selection window awaiting a click
      draw_traj_drag_rect()                                     // selection rectangle in progress, on top of the freshly redrawn plot
      draw_traj_handles()                                       // interval triangles on the borders (+ guide line while dragging)
      draw_traj_follow_badge()                                  // "⏱ live" on real-time-following graphs

}

//===================================================================== Velocity Verlet

/*
Symplectic Velocity Verlet integrator for the smooth (conservative) forces:
gravity, harmonic springs, attraction. Scheme (per object, mass m):

      x_{n+1} = x_n + v_n·dt + ½·a_n·dt²
      v_{n+1} = v_n + ½·(a_n + a_{n+1})·dt

with a = F/m computed from the positions (velocity-independent forces).
Collisions/bounces (wall, ground, center-center impact) are impulses applied
after the Verlet step: they do not derive from a smooth potential.
*/

function accel_attraction(i,j){

      /*
      SOFTENED Newtonian gravity (Plummer softening):
            F = G·m_i·m_j · r_vec / (r² + ε²)^{3/2}     (ε = attract_softening)
      For ε = 0 we recover the pure 1/r². The softening removes the singularity at r→0
      (bounded accelerations): the Verlet step stays accurate even in a close encounter,
      so energy is conserved. r_vec (unnormalized) already carries the direction.
      */

      if (!one_over_r2){ return }
      var [obji, objj] = objj_obji(i,j)
      var rvec = new THREE.Vector3().subVectors(obji.position, objj.position)   // j -> i (length = r)
      var soft2 = rvec.lengthSq() + attract_softening*attract_softening         // r² + ε²
      var g = attract_strength_one_over_r2 / (soft2 * Math.sqrt(soft2))         // G / (r²+ε²)^{3/2}
      objj.acc.addScaledVector(rvec,  g*obji.mass)             // a_j toward i
      obji.acc.addScaledVector(rvec, -g*objj.mass)             // a_i toward j

}

function accel_spring(k){

      /*
      Harmonic restoring force (spring) of a pair, added to the acceleration.
      F = -harmonic_const·(length - rest_length) along the spring.
      */

      var p0 = list_paired_harmonic[k][0]
      var p1 = list_paired_harmonic[k][1]
      var kc = (list_paired_harmonic[k].k_spring !== undefined) ? list_paired_harmonic[k].k_spring : harmonic_const  // stiffness specific to the pair (global fallback)
      var l0 = (list_paired_harmonic[k].rest_length !== undefined) ? list_paired_harmonic[k].rest_length : lenght_spring  // idem for the rest length
      var vec = new THREE.Vector3().subVectors(p1.position, p0.position)
      var diff_length = vec.length() - l0
      vec.normalize().multiplyScalar(diff_length)
      p0.acc.addScaledVector(vec,  kc/p0.mass)
      p1.acc.addScaledVector(vec, -kc/p1.mass)

}

// ===================================================================== Barnes-Hut
// Newtonian 1/r² attraction approximated in O(n log n): a distant cluster is treated
// as ONE single mass at its center of mass (opening criterion s/d < θ). Behind
// the "Fast attraction" checkbox. It's an APPROXIMATION (θ tunes accuracy/speed): the
// forces are no longer exactly antisymmetric -> slight drift of the energy graph.

var BH_MIN_N     = 64    // below this, the exact double loop is faster AND exact -> fallback
var BH_MAX_DEPTH = 24    // safeguard against infinite subdivision (nearly overlapping balls)

function bh_new_node(cx, cy, cz, half){
      return { cx:cx, cy:cy, cz:cz, half:half,        // center + half-side of the cube
               mass:0, comx:0, comy:0, comz:0,         // total mass + center of mass (aggregated)
               body:-1, bucket:null, children:null }   // leaf (1 body) / saturated leaf / internal node
}

function bh_child_index(node, x, y, z){                // which octant does (x,y,z) fall into?
      var idx = 0
      if (x >= node.cx){ idx |= 1 }
      if (y >= node.cy){ idx |= 2 }
      if (z >= node.cz){ idx |= 4 }
      return idx
}

function bh_ensure_children(node){                     // splits the cube into 8 sub-cubes
      if (node.children){ return }
      var q = node.half/2
      node.children = new Array(8)
      for (var i=0; i<8; i++){
            var ccx = node.cx + ((i&1) ? q : -q)
            var ccy = node.cy + ((i&2) ? q : -q)
            var ccz = node.cz + ((i&4) ? q : -q)
            node.children[i] = bh_new_node(ccx, ccy, ccz, q)
      }
}

function bh_insert(node, idx, x, y, z, depth){
      if (node.children){                              // internal node -> descend
            bh_insert(node.children[bh_child_index(node, x,y,z)], idx, x,y,z, depth+1)
            return
      }
      if (node.bucket){ node.bucket.push(idx); return } // saturated leaf (max depth) -> push
      if (node.body === -1){ node.body = idx; return }  // empty leaf -> place the body there
      // leaf already occupied: subdivide (or bucketize if too deep = ~identical positions)
      if (depth >= BH_MAX_DEPTH){ node.bucket = [node.body, idx]; node.body = -1; return }
      var old = node.body, oo = list_moving_objects[old]
      node.body = -1
      bh_ensure_children(node)
      bh_insert(node.children[bh_child_index(node, oo.position.x,oo.position.y,oo.position.z)], old, oo.position.x,oo.position.y,oo.position.z, depth+1)
      bh_insert(node.children[bh_child_index(node, x,y,z)], idx, x,y,z, depth+1)
}

function bh_compute_mass(node){                        // post-order: mass + center of mass
      if (node.children){
            var m=0, sx=0, sy=0, sz=0
            for (var i=0; i<8; i++){
                  var c = node.children[i]
                  bh_compute_mass(c)
                  if (c.mass > 0){ m += c.mass; sx += c.comx*c.mass; sy += c.comy*c.mass; sz += c.comz*c.mass }
            }
            node.mass = m
            if (m > 0){ node.comx=sx/m; node.comy=sy/m; node.comz=sz/m }
            return
      }
      if (node.bucket){
            var m=0, sx=0, sy=0, sz=0
            for (var b=0; b<node.bucket.length; b++){
                  var o = list_moving_objects[node.bucket[b]]
                  m += o.mass; sx += o.position.x*o.mass; sy += o.position.y*o.mass; sz += o.position.z*o.mass
            }
            node.mass = m
            if (m > 0){ node.comx=sx/m; node.comy=sy/m; node.comz=sz/m }
            return
      }
      if (node.body !== -1){                           // leaf with 1 body
            var o = list_moving_objects[node.body]
            node.mass = o.mass
            node.comx = o.position.x; node.comy = o.position.y; node.comz = o.position.z
      }
      // empty leaf: mass stays 0
}

function bh_add_direct(o, src, eps2, G){               // exact (softened) force of a source body on o
      var dx = src.position.x - o.position.x
      var dy = src.position.y - o.position.y
      var dz = src.position.z - o.position.z
      var soft2 = dx*dx + dy*dy + dz*dz + eps2          // r² + ε²
      var f = G * src.mass / (soft2 * Math.sqrt(soft2)) // G·m / (r²+ε²)^{3/2}
      o.acc.x += f*dx; o.acc.y += f*dy; o.acc.z += f*dz
}

function bh_accel_on(node, o, ti, theta2, eps2, G){
      if (node.mass <= 0){ return }                    // empty subtree
      if (node.children === null && node.bucket === null){  // leaf with 1 body
            if (node.body !== -1 && node.body !== ti){ bh_add_direct(o, list_moving_objects[node.body], eps2, G) }  // never on itself
            return
      }
      if (node.bucket){                                // saturated leaf: bodies one by one
            for (var b=0; b<node.bucket.length; b++){
                  if (node.bucket[b] !== ti){ bh_add_direct(o, list_moving_objects[node.bucket[b]], eps2, G) }
            }
            return
      }
      var dx = node.comx - o.position.x                // internal node: opening test s/d < θ
      var dy = node.comy - o.position.y
      var dz = node.comz - o.position.z
      var d2 = dx*dx + dy*dy + dz*dz
      var s  = 2*node.half                             // side of the cube
      if (s*s < theta2 * d2){                          // far enough -> approximate by the center of mass
            var soft2 = d2 + eps2
            var f = G * node.mass / (soft2 * Math.sqrt(soft2))
            o.acc.x += f*dx; o.acc.y += f*dy; o.acc.z += f*dz
            return
      }
      for (var i=0; i<8; i++){ bh_accel_on(node.children[i], o, ti, theta2, eps2, G) }  // too close -> descend
}

function bh_eligible_indices(){
      // Same exclusions as the exact double loop, restricted to the proper "all pairs"
      // group: NON-wall and NON-forbidden objects (spring/elastic/pawn). Walls only attract
      // other walls in the exact version (negligible case, blocked): we exclude them from gravity.
      var elig = []
      for (var i=0; i<list_moving_objects.length; i++){
            if (list_moving_objects[i].type === 'wall_box'){ continue }
            if (!permitted_interaction(i)){ continue }
            elig.push(i)
      }
      return elig
}

function barnes_hut_attraction(eligible){
      var n = eligible.length
      if (n === 0){ return }
      // 1) bounding cube of all eligible bodies
      var minx=Infinity,miny=Infinity,minz=Infinity,maxx=-Infinity,maxy=-Infinity,maxz=-Infinity
      for (var k=0;k<n;k++){
            var p = list_moving_objects[eligible[k]].position
            if (p.x<minx)minx=p.x; if (p.x>maxx)maxx=p.x
            if (p.y<miny)miny=p.y; if (p.y>maxy)maxy=p.y
            if (p.z<minz)minz=p.z; if (p.z>maxz)maxz=p.z
      }
      var cx=(minx+maxx)/2, cy=(miny+maxy)/2, cz=(minz+maxz)/2
      var half = Math.max(maxx-minx, maxy-miny, maxz-minz)/2
      if (!(half > 0)){ half = 1 }                     // all at the same point / n=1
      half *= 1.0001                                   // margin to include the bounds
      var root = bh_new_node(cx,cy,cz,half)
      // 2) insertion + mass/center-of-mass aggregation
      for (var k=0;k<n;k++){
            var p = list_moving_objects[eligible[k]].position
            bh_insert(root, eligible[k], p.x,p.y,p.z, 0)
      }
      bh_compute_mass(root)
      // 3) force on each body via tree traversal
      var theta2 = barnes_hut_theta*barnes_hut_theta
      var eps2   = attract_softening*attract_softening
      var G      = attract_strength_one_over_r2
      for (var k=0;k<n;k++){
            var ti = eligible[k]
            bh_accel_on(root, list_moving_objects[ti], ti, theta2, eps2, G)
      }
}

function accel_attraction_bruteforce(){                // exact O(n²) double loop (reference)
      for (var i=0; i< list_moving_objects.length; i++){
            for (var j=i+1; j< list_moving_objects.length; j++){
                  if ( allow_interaction_ij(i,j) ){
                        var [cnd1, cnd2, cnd3] = conditions_interaction_obj_plane(i,j)
                        if ( !(cnd1 & cnd2 & cnd3) ){ accel_attraction(i,j) } // not a wall-object pair
                  }
            }
      }
}

var GRAVITY_Z = 9.81*0.1        // vertical gravity of the scene — also used by the ground/lid contacts

function compute_accelerations(){

      /*
      Acceleration a(x) of each moving object from the smooth forces:
      gravity (constant in z) + attraction (center-center) + springs.
      */

      for (var i in list_moving_objects){                      // reset + gravity
            var o = list_moving_objects[i]
            if (!o.acc){ o.acc = new THREE.Vector3() }
            if (o.blocked || !gravity_ok){ o.acc.set(0, 0, 0) }  // static/anchor or gravity turned off
            else { o.acc.set(0, 0, -GRAVITY_Z) }
      }
      if (one_over_r2){                                        // otherwise no need to iterate over the pairs
            if (use_barnes_hut){
                  var eligible = bh_eligible_indices()
                  if (eligible.length >= BH_MIN_N){ barnes_hut_attraction(eligible) }  // O(n log n) approximate
                  else { accel_attraction_bruteforce() }         // too few bodies -> exact (and faster)
            } else {
                  accel_attraction_bruteforce()                  // O(n²) exact (reference)
            }
      }
      if (springs_ok){ for (var k in list_paired_harmonic){ accel_spring(k) } }   // springs
      accel_pressure()                                       // gas inside the bubbles

}

function accel_pressure(){

      /*
      Internal gas of the bubbles, added to the acceleration.

      Isothermal law: P = P0·V0/V. Squeezing the shell raises the pressure, so it pushes back
      harder and settles on its own; a constant pressure would simply inflate for ever.

      Force carried by a face: F = P·Area·n̂. With n = (B-A)×(C-A) we have Area = |n|/2 and
      n̂ = n/|n|, so F = P·n/2 -- no normalisation needed, and no square root. Split evenly
      between the three vertices, each receives P·n/6.

      One pass over list_moving_objects groups the balls by bubble, so the cost stays linear
      whatever the number of bubbles.
      */

      var groups = null
      for (var i in list_moving_objects){
            var o = list_moving_objects[i]
            if (!o || !o.bubble || o.bubble_idx === undefined){ continue }
            if (!groups){ groups = {} }
            var id = o.bubble.id
            if (!groups[id]){ groups[id] = { descr:o.bubble, idx:[] } }
            groups[id].idx[o.bubble_idx] = o
      }
      if (!groups){ return }                                 // no bubble in the scene: nothing to do

      for (var id in groups){
            var descr = groups[id].descr, byIdx = groups[id].idx
            // descr.P is dimensionless; the coefficient that actually enters the force is
            // P·k/R. Without that scaling the very same P would barely move a small bubble
            // and blow a large one apart, since the face force grows as R² and the spring
            // pull only as R. It also follows a later change of stiffness on its own.
            var P0 = descr.P * descr.k / (descr.R || 1)
            if (!(P0 > 0)){ continue }                       // no gas: the shell is left to itself
            var V = bubble_volume(descr, byIdx)
            if (!(V > 0)){ continue }                        // turned inside out or gutted: give up rather than blow up
            var P = P0 * descr.V0 / V
            var f = ico_geometry(descr.level).faces
            for (var t=0;t<f.length;t++){
                  var A = byIdx[f[t][0]], B = byIdx[f[t][1]], C = byIdx[f[t][2]]
                  if (!A || !B || !C){ continue }             // a deleted ball: the bubble leaks there
                  var ax=A.position.x, ay=A.position.y, az=A.position.z
                  var ux=B.position.x-ax, uy=B.position.y-ay, uz=B.position.z-az
                  var vx=C.position.x-ax, vy=C.position.y-ay, vz=C.position.z-az
                  var nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx   // outward, norm = 2·Area
                  var s = P/6
                  if (!A.blocked){ A.acc.x += s*nx/A.mass; A.acc.y += s*ny/A.mass; A.acc.z += s*nz/A.mass }
                  if (!B.blocked){ B.acc.x += s*nx/B.mass; B.acc.y += s*ny/B.mass; B.acc.z += s*nz/B.mass }
                  if (!C.blocked){ C.acc.x += s*nx/C.mass; C.acc.y += s*ny/C.mass; C.acc.z += s*nz/C.mass }
            }
      }

}

function verlet_positions(delta){

      /*
      x_{n+1} = x_n + v_n·dt + ½·a_n·dt²  then first velocity half-kick (½·a_n·dt).
      obj.acc holds a_n (computed on the previous frame).
      */

      var hdt2 = 0.5*delta*delta
      var hdt  = 0.5*delta
      for (var i in list_moving_objects){
            var o = list_moving_objects[i]
            if (!o.acc){ o.acc = new THREE.Vector3() }
            if (o.blocked){ continue }                         // static/anchor object: does not move
            if (!o._ppos){ o._ppos = new THREE.Vector3() }
            o._ppos.copy(o.position)                           // position BEFORE the step (continuous wall detection)
            o.position.x += o.speed.x*delta + o.acc.x*hdt2
            o.position.y += o.speed.y*delta + o.acc.y*hdt2
            o.position.z += o.speed.z*delta + o.acc.z*hdt2
            o.speed.x += o.acc.x*hdt
            o.speed.y += o.acc.y*hdt
            o.speed.z += o.acc.z*hdt
      }

}

function verlet_velocities(delta){

      /*
      Second velocity half-kick with a_{n+1}: v_{n+1} = v_half + ½·a_{n+1}·dt.
      */

      var hdt = 0.5*delta
      for (var i in list_moving_objects){
            var o = list_moving_objects[i]
            if (o.blocked){ continue }                         // static/anchor object: frozen velocity
            o.speed.x += o.acc.x*hdt
            o.speed.y += o.acc.y*hdt
            o.speed.z += o.acc.z*hdt
      }

}

function ground_bounce(){

      /*
      Ground constraint: elastic bounce when the center drops below height/2.

      ENERGY: de-penetration RAISES the ball by 'pen', which costs m·g·pen of potential
      energy. We take it back from the kinetic energy, otherwise every contact frame
      creates energy out of nothing: a ball at rest starts vibrating on the spot
      (invisible, sub-pixel) while its |v| keeps growing, and the whole gas heats up.
      */

      if (!gravity_ok){ return }                               // no gravity -> no "down" -> no ground (everything is free 3D)
      for (var i in list_moving_objects){
            var o = list_moving_objects[i]
            if (o.blocked){ continue }                         // static object: no ground bounce
            var hz = (o.radius !== undefined) ? o.radius : o.height/2   // sphere: rests exactly on the ground (bottom = center - radius); others: height/2
            if (o.position.z < hz){
                  var pen = hz - o.position.z                  // depth crossed during the step
                  o.position.z = hz                            // ALWAYS brings the ball back up to ground level (de-penetration)
                  if (o.speed.z < 0){                          // reflects ONLY if it's descending, otherwise we'd trap it under the ground
                        var v2 = o.speed.z*o.speed.z - 2*GRAVITY_Z*pen   // rebound velocity paying for the rise
                        o.speed.z = (v2 > 0) ? Math.sqrt(v2) : 0         // too slow to bounce -> settles for good
                  }
            }
      }

}

function lid_bounce(){

      /*
      Lid (ceiling) constraint: the balls within the x-y footprint of a box fitted
      with a lid cannot pass above the top. Elastic reflection (only if
      the ball is rising), symmetric to the ground bounce.

      A BALL BIGGER THAN THE BOX (diameter > lid height) has no valid position: the ground
      wants z = radius, the lid wants z = lid - radius, which is LOWER. As lid_bounce runs
      after ground_bounce it used to win, and the ball ended up sunk into the floor
      (a ball of radius 80 in the default box of height 150 sat at z = 70). We now detect
      the case: the ball stays on the ground and its vertical motion is frozen, instead of
      the two constraints fighting each other every frame.
      */

      if (typeof list_lids === 'undefined'){ return }
      for (var l=0; l<list_lids.length; l++){
            var lid = list_lids[l], b = lid.bounds, zc = lid.z
            for (var i in list_moving_objects){
                  var o = list_moving_objects[i]
                  if (o.blocked || o.type !== 'sphere'){ continue }
                  if (o.position.x < b.xmin || o.position.x > b.xmax || o.position.y < b.ymin || o.position.y > b.ymax){ continue }
                  var rad = (o.radius !== undefined) ? o.radius : 0
                  var lo = gravity_ok ? rad : -Infinity        // lowest centre allowed by the ground
                  var hi = zc - rad                            // highest centre allowed by the lid
                  if (hi <= lo){                               // ball too big for the box: no possible position
                        o.position.z = lo                      // it rests on the ground, the lid is what gives way
                        o.speed.z = 0                          // and we stop moving it vertically every frame
                        continue
                  }
                  if (o.position.z + rad > zc){
                        var pen = o.position.z + rad - zc            // overshoot above the lid
                        o.position.z = zc - rad
                        if (o.speed.z > 0){                          // reflects only if it's rising
                              // symmetric to the ground: lowering the ball GIVES BACK m·g·pen,
                              // which goes into the kinetic energy (nothing to add without gravity).
                              // Removing this credit makes the scheme DISSIPATIVE: measured -4%
                              // over 2000 steps in a tight box, where lid contacts are frequent.
                              var g = gravity_ok ? GRAVITY_Z : 0
                              o.speed.z = -Math.sqrt(o.speed.z*o.speed.z + 2*g*pen)
                        }
                  }
            }
      }
}

function interactions_and_movement(delta){

      /*
      One frame of physics: phys_substeps Velocity Verlet steps of delta/n, each followed by
      the impulsive interactions.

      Why subdivide. Velocity Verlet conserves energy only while the forces are a SMOOTH
      function of position. Two things break that at every step: the collisions, which change
      velocities after the Verlet substeps and outside its symmetry, and the de-penetrations,
      which move objects outright. Both leak energy in proportion to the step, and measurement
      confirms it: a level-2 bubble with 50 gas balls, over the same simulated span, drifts
      -2.31% at dt = 0.05, -0.89% at 0.02, -0.40% at 0.01, -0.22% at 0.005. Divide the step by
      ten, lose ten times less.

      The editor's own step is delta = (frame ms)/100, so about 0.167 at 60 fps -- coarser than
      any of those. It went unnoticed as long as scenes had few springs and few contacts; a
      bubble has 960 springs and its gas is in contact permanently.

      Cost is linear in n: 4 substeps means 4 times the work for roughly 4 times less drift.
      */

      var n = Math.max(1, Math.min(PHYS_SUBSTEPS_MAX, Math.round(phys_substeps) || 1))
      var h = delta / n
      for (var s=0; s<n; s++){
            verlet_positions(h)                // x_{n+1} (+ ½ velocity kick, with a_n)
            compute_accelerations()            // a_{n+1} at the new positions
            verlet_velocities(h)               // remaining ½ velocity kick (with a_{n+1})
            interactions_between_objects()     // collisions + wall bounces (impulses) + colors
            bounce_balls_on_cubes()            // bounce of balls on solid cubes/blocks (6 faces)
            ground_bounce()                    // bounce on the ground
            lid_bounce()                       // bounce on the lids (box ceilings)
      }
      calculate_total_energy()             // once per FRAME: a readout, not part of the physics

}

var PHYS_SUBSTEPS_MAX = 16   // guard: beyond this the frame rate collapses before accuracy helps

var MAX_PHYS_DELTA = 0.5    // max time step: avoids a giant step after a pause (tab in background)
var _prev_anim_ok = false   // previous frame's run state -> detect the run->pause edge (end of a run)

function animate_physics(){

      /*
      Animation of the scene or empty loop ..
      */

      if (scene_animation_ok){
            var time = performance.now();
            var delta = ( time - prevTime ) / 100;
            if (delta > MAX_PHYS_DELTA){ delta = MAX_PHYS_DELTA }  // requestAnimationFrame is frozen in the background
            interactions_and_movement(delta)                       //  -> on return, we bound the step instead of blowing up
            sim_time += delta                                      // simulation time (u.a.): it's the physics step that we accumulate,
            prevTime = time;                                       // so it freezes on pause — consistent with z(t) and the MSD
            if (typeof mon_chrono_tick === 'function'){ mon_chrono_tick() }   // observation chrono: auto-save + pause at the target time
            if (typeof experiment_tick === 'function'){ experiment_tick() }   // Experiment tab: end of a run -> keep it, start the next one
            _prev_anim_ok = true
        }
        else{
            prevTime = performance.now()
            if (_prev_anim_ok){                                    // run just stopped: auto-save this run's curves to the scene's library
                  _prev_anim_ok = false
                  if (typeof report_library_capture === 'function'){ report_library_capture() }
            }
        }
}

// When the tab becomes visible again, restart from a delta ~0 (no jump on return from background)
if (typeof document !== 'undefined'){
      document.addEventListener('visibilitychange', function(){
            if (!document.hidden){ prevTime = performance.now() }
      })
}
