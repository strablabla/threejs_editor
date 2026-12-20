/*

Selection

*/

function color_pairs_in_blue(){

      /*
      Color all the pairs in blue..
      */

      /* Indices only, and guarded. A pair is an array [ball, ball, elastic] that ALSO carries
         named properties (k_spring, rest_length, tissue_id, tissue_kind): a for..in would walk
         those too and try to read .material on a number. And the shear/bending springs of a
         tissue have no elastic at all, so slot 2 can be null. */
      for (var i in list_paired_harmonic){
          var p = list_paired_harmonic[i]
          for (var j=0;j<p.length;j++){
              var o = p[j]
              if (!o || !o.material || !o.material.color){ continue }
              // An anchored ball keeps its black: that is a STATE, not a highlight. This runs
              // after the objects on every scene load (load_chains follows load_object), and
              // without the guard the pale blue wiped every anchor -- they only turned black
              // again once hovered, since the un-hover path knows about anchors.
              if (is_anchor(o)){ o.material.color.setHex(color_blocked_black); continue }
              // A bubble may carry its own colors (Bubble tab of the right-click menu): col for
              // its balls, ecol for its elastics. Kept on the descriptor, which is saved on each
              // ball, so they survive a reload -- the elastics are rebuilt from scratch.
              // A crystal may carry one color too (Crystal > Attributes), for atoms and elastics.
              var d = (p.bubble_id !== undefined && p[0] && p[0].bubble) ? p[0].bubble : null
              var dc = (p.crystal_id !== undefined && p[0] && p[0].crystal) ? p[0].crystal : null
              var hex = color_harmonic_pairs_pale_blue
              if (d && j < 2 && d.col !== undefined){ hex = d.col; o.currentHex = hex }   // "real" color: restored after a highlight
              if (d && j === 2 && d.ecol !== undefined){ hex = d.ecol }
              if (dc && dc.col !== undefined){ hex = dc.col; if (j < 2){ o.currentHex = hex } }
              o.material.color.setHex(hex)
          }
      }

}

function reinit_two_obj_action(){

      /*
      Reinitialize the intermediate list and values..
      */

      list_interm_pair = []
      paire_harmonic = false

}

function create_spring(pair){

      /*
      Make a spring
      */

      var pos_spring = pair[0].position
      var new_name = random_name()
      var new_spring = spring(new_name,pos_spring,{"x":0,"y":0,"z":0},0x000000)
      var new_spring_scale = getDistance(pair[0], pair[1])/420
      new_spring.scale.set(1,1,new_spring_scale)
      new_spring.lookAt(pair[1].position)

      return new_spring
}

function create_elastic(pair){

      /*
      Make an elastic
      */

      var pos_elastic = pair[0].position
      var new_name = random_name()
      var new_elastic = elastic(new_name,pos_elastic,{"x":0,"y":0,"z":0},0x000000)
      //----------------
      var new_elastic_scale = getDistance(pair[0], pair[1])/420
      new_elastic.scale.set(1,1,new_elastic_scale)
      new_elastic.lookAt(pair[1].position)
      //alert('elastic created !! ')

      return new_elastic
}

function select_two_obj_and_action(){

      /*
      Create pairs
      */

      if (list_interm_pair.length < 2){ list_interm_pair.push(SELECTED) }
      if (list_interm_pair.length == 2){
          //var new_spring = create_spring(list_interm_pair)
          var new_elastic = create_elastic(list_interm_pair)
          //list_interm_pair.push(new_spring) // add spring to pair
          list_interm_pair.push(new_elastic) // add spring to pair
          list_paired_harmonic.push(list_interm_pair) // list of all triplets
          reinit_two_obj_action()
          color_pairs_in_blue()
       }

}

function limits_and_action(act_directly){

      /*
      Select a region and make action
      */

      if ( selpos.length < 2 ){ make_limits_mouse() }   // find the corners and make the area..
      else if (selpos.length == 2){
              if (act_directly){ act_directly(selpos) } // execute the action with the information of the position of the corners
              if (new_select_ok){ find_objects_in_area() }
              limits_and_action_reinit_var()
      } // end else if

} //  end limits_and_action

function limits_and_action_reinit_var(){

      /*
      Reinitialize singleton variables
      */

      selpos = []                     // positions of the corners
      new_select_ok = false;
      new_plane_ok = false;
      SELECTED = null;

}

function make_limits_mouse(){

      /*
      Graphical limits moved with the mouse..
      */

      for (var i in list_sel_corners){                   // start from clean corners (no accumulation)
            scene.remove(list_sel_corners[i])
            var oi = objects.indexOf(list_sel_corners[i]); if (oi >= 0){ objects.splice(oi, 1) }
      }
      list_sel_corners = []
      col = color_corner()
      var corner0 = corner(col)
      var corner1 = corner(col)
      SELECTED = corner1
      controls.enabled = false

}

function color_pick(){

      /*
      Color the picked objects..
      */

      if (select_picking){                   // adding the object to the list of the picked elements..
            for (i in list_obj_inside){
              list_obj_inside[i].material.color.setHex( orange_medium );
            }
      }
}

function picking_action(){

      /*
      Picking
      */

      list_obj_inside.push(SELECTED)
      INTERSECTED.material.color.setHex( orange_medium ); //

}

function delete_area(){

        /*
        Delete area
        */

        for (i in list_dotted_area){ scene.remove(list_dotted_area[i]) }
        list_dotted_area = []
        reinit_selection()

} // end delete_area

function dotted_area(nbelem,elem, limits_minmax, size_elem_dotted_line){

        /*
        Dotted area
        */

        var [minx, maxx, miny, maxy] = limits_minmax
        var [nbelem1,nbelem2] = nbelem

        dotted_line(nbelem2,elem,'x',minx,miny,size_elem_dotted_line)
        dotted_line(nbelem1,elem,'y',minx,miny,size_elem_dotted_line)
        dotted_line(nbelem2,elem,'x',maxx,miny,size_elem_dotted_line)
        dotted_line(nbelem1,elem,'y',minx,maxy,size_elem_dotted_line)

}

function dotted_line(nbelem,elem,kind,posx,posy,size_elem_dotted_line){

        /*
        Dotted lines
        */

        for (var i=0; i < nbelem+1; i++){
              var elem_clone = elem.clone()
              if (kind == "x"){
                  elem_clone.position.x = posx;
                  elem_clone.position.y = posy+2*i*size_elem_dotted_line;
              }
              else if (kind == 'y'){
                  elem_clone.position.x = posx+2*i*size_elem_dotted_line;
                  elem_clone.position.y = posy
              }
              elem_clone.position.z = 25;
              scene.add(elem_clone)
              list_dotted_area.push(elem_clone)

          } // end for
}


function limit_area(){

        /*
        limits selection area
        */

        var minx = Math.min(selpos[0].position.x,selpos[1].position.x)
        var miny = Math.min(selpos[0].position.y,selpos[1].position.y)
        var maxx = Math.max(selpos[0].position.x,selpos[1].position.x)
        var maxy = Math.max(selpos[0].position.y,selpos[1].position.y)

        return [minx, maxx, miny, maxy]

}

function area_side1_side2(){


        /*
        Calculate side1 and side2
        */

        var side1 = Math.abs(selpos[0].position.x - selpos[1].position.x) // length side1
        var side2 = Math.abs(selpos[0].position.y - selpos[1].position.y) // length side2
        //alert(side1 + '__' + side2)
        $('#curr_func').css('background-color','grey')

        return [side1, side2]

}

function make_dotted_area(selpos){

        /*
        Area for selecting the pieces
        */

        var [side1, side2] = area_side1_side2()
        //-----------------
        var geometry = new THREE.CubeGeometry( size_elem_dotted_line, size_elem_dotted_line, 3 );
        var elem = new THREE.Mesh( geometry, new THREE.MeshLambertMaterial( { color: color_dotted_line_black } ) );
        //----------------- number of elements
        nbelem1 = Math.round(side1/(2*size_elem_dotted_line))
        nbelem2 = Math.round(side2/(2*size_elem_dotted_line))
        //----------------- limits
        var limits_minmax = limit_area()
        var nbelem = [nbelem1,nbelem2]
        dotted_area(nbelem, elem, limits_minmax, size_elem_dotted_line)

} // end function make area

function refresh_dotted_area(){

      /*
      Dotted area refreshed
      */

      var selpos_interm = [selpos[0],SELECTED]
      make_dotted_area(selpos_interm)
      delete_area()
      make_dotted_area(selpos_interm)

}

function reshape_selection(){

      /*
      Re-edits an existing area by dragging one of its black corners:
      redraws the dashes between the 2 corners and recomputes the objects inside.
      */

      if (list_sel_corners.length !== 2){ return }
      selpos = list_sel_corners.slice()                  // global: the 2 corners (used by make_dotted_area)
      for (var k in list_dotted_area){ scene.remove(list_dotted_area[k]) }
      list_dotted_area = []
      make_dotted_area(selpos)
      for (var i in list_obj_inside){                    // restore the color of objects that leave (except grouped ones)
            var o = list_obj_inside[i]
            if (o.group_id !== undefined){ continue }
            if (o.material && o.material.color && o.currentHex !== undefined){ o.material.color.setHex(blocked_display_hex(o)) }
      }
      list_obj_inside = []
      find_objects_in_area()                             // repopulate according to the new area (pink)
      if (typeof color_group === 'function'){ color_group() }  // re-apply blue/purple if grouped
      selpos = []                                        // release selpos -> the mouseup releases the corner

}

function minimaxi(selpos){

      /*
      Find the objects in the selected area..
      */

      minx = Math.min(selpos[0].position.x, selpos[1].position.x)
      maxx = Math.max(selpos[0].position.x, selpos[1].position.x)
      miny = Math.min(selpos[0].position.y, selpos[1].position.y)
      maxy = Math.max(selpos[0].position.y, selpos[1].position.y)

      return [minx, maxx, miny, maxy]

}

function is_inside(obj, list_mm){

      /*
      Check if it is inside, true = inside, false = outside
      */

      return  obj.position.x > list_mm[0] &
              obj.position.x < list_mm[1] &
              obj.position.y > list_mm[2] &
              obj.position.y < list_mm[3]
}


function find_objects_in_area(){

      /*
      Find the objects in the selected area..
      */

      list_mm = minimaxi(selpos)
      for (i in objects){     // if object is inside the area..
          if (list_sel_corners.indexOf(objects[i]) >= 0){ continue }   // don't select the corners
          if (list_dotted_area.indexOf(objects[i]) >= 0){ continue }   // nor the dashes
          if ( is_inside(objects[i], list_mm) ){
                  list_obj_inside.push(objects[i])            // put the object in the list list_obj_inside
                  if (objects[i].material && objects[i].material.color && objects[i].currentHex === undefined){
                        objects[i].currentHex = objects[i].material.color.getHex()   // remember the real color (to restore)
                  }
                  objects[i].material.color.setHex(color_object_inside_pink)  // light pink color
              } // end if is inside
      } // end for

} // end objects in area..

function calculate_kin_energy(obj){

    var kin_en = 0.5 *obj.mass*obj.speed.dot(obj.speed);

    return kin_en

}

function show_selection_stats(){

    /*
    Stats about selected area
    */

    var tot_kin_energy = 0
    for (i in list_obj_inside){
        tot_kin_energy += calculate_kin_energy(list_obj_inside[i])
    }
    $('#tot_kin').text(tot_kin_energy.toFixed(2))
    //alert("energy!!")

}
