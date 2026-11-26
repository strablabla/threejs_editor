'''
Experiments in and out of the editor as one .zip file.

An experiment is a named scene (static/scenes/<name>.json, its virtual folder
inside, under '_folder'), its report (static/reports/<name>.json) and the
textures its objects use (static/upload/..., named in the scene as
"static/upload/<file>"). Export puts any number of them in one file:

    manifest.json           what is inside: {app, kind, version, scenes: [...]}
    scenes/<name>.json
    reports/<name>.json     when the experiment has a report
    upload/<file>           the textures, once each

Import is done in two steps, so that names can be decided before anything is
written:

    POST /import_scenes/preview    the file; answers what it holds, which
                                   names are taken here already, exactly or
                                   nearly ("Bubble alone" for "bubble  alone":
                                   same letters, case, spaces and accents
                                   aside), and a free name for each.
    POST /import_scenes/commit     the choice for each: import under a name,
                                   replace the experiment of that name, skip.

A texture already here with the same content is not copied again; one of the
same name but a different content is imported under a free name, and the
imported scenes are pointed at it.
'''

import io, os, re, json, time, uuid, zipfile, tempfile, unicodedata
from datetime import datetime

import flask

SCENES_DIR = os.path.join('static', 'scenes')
REPORTS_DIR = os.path.join('static', 'reports')
UPLOAD_DIR = os.path.join('static', 'upload')
UPLOAD_PREFIX = 'static/upload/'           # how the scenes name a texture

KIND = 'threejs_editor-experiments'
VERSION = 1
PENDING_DIR = os.path.join(tempfile.gettempdir(), 'threejs_editor_imports')
PENDING_TTL = 3600                         # s: a preview not committed is forgotten


# --------------------------------------------------------------------- names

def valid_name(name):
    '''A scene name usable as a file name here.'''
    name = (name or '').strip()
    return bool(name) and '/' not in name and '\\' not in name and not name.startswith('.') \
        and len(name) <= 200 and not re.search(r'[\x00-\x1f]', name)

def name_key(name):
    '''Two names that only differ by case, spaces or accents have the same key.'''
    s = unicodedata.normalize('NFKD', name or '')
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'\s+', ' ', s).strip().casefold()

def existing_names():
    return [os.path.basename(p)[:-5] for p in os.listdir(SCENES_DIR)
            if p.endswith('.json') and p[:-5].strip()] if os.path.isdir(SCENES_DIR) else []

def free_name(name, taken_keys):
    '''name, or "name (2)", "name (3)"...: the first whose key is not taken.'''
    if name_key(name) not in taken_keys:
        return name
    base = re.sub(r'\s*\(\d+\)$', '', name).strip() or name
    n = 2
    while name_key('%s (%d)' % (base, n)) in taken_keys:
        n += 1
    return '%s (%d)' % (base, n)


# ------------------------------------------------------------------ textures

def textures_of(data):
    '''Every "static/upload/..." string of a scene, as paths under static/upload/.'''
    found = set()
    def walk(v):
        if isinstance(v, dict):
            for x in v.values():
                walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)
        elif isinstance(v, str) and v.startswith(UPLOAD_PREFIX):
            rel = v[len(UPLOAD_PREFIX):]
            if safe_rel(rel):
                found.add(rel)
    walk(data)
    return sorted(found)

def renamed_textures(data, mapping):
    '''The scene with its texture paths changed by mapping {old rel: new rel}.'''
    def walk(v):
        if isinstance(v, dict):
            return dict((k, walk(x)) for k, x in v.items())
        if isinstance(v, list):
            return [walk(x) for x in v]
        if isinstance(v, str) and v.startswith(UPLOAD_PREFIX) and v[len(UPLOAD_PREFIX):] in mapping:
            return UPLOAD_PREFIX + mapping[v[len(UPLOAD_PREFIX):]]
        return v
    return walk(data) if mapping else data

def safe_rel(rel):
    '''A relative path that stays inside its folder.'''
    parts = rel.replace('\\', '/').split('/')
    return bool(rel) and not rel.startswith('/') and all(p not in ('', '.', '..') for p in parts)

def free_texture(rel):
    '''rel, or "dir/stem_2.ext", "dir/stem_3.ext"...: the first not used here.'''
    stem, ext = os.path.splitext(rel)
    n = 2
    while os.path.exists(os.path.join(UPLOAD_DIR, '%s_%d%s' % (stem, n, ext))):
        n += 1
    return '%s_%d%s' % (stem, n, ext)


# -------------------------------------------------------------------- export

def export_zip(names):
    buf = io.BytesIO()
    manifest = {'app': 'threejs_editor', 'kind': KIND, 'version': VERSION,
                'exported': datetime.now().isoformat(timespec='seconds'), 'scenes': []}
    textures = set()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        for name in names:
            path = os.path.join(SCENES_DIR, name + '.json')
            with open(path, 'r') as f:
                content = f.read()
            data = json.loads(content)
            z.writestr('scenes/%s.json' % name, content)
            report = os.path.join(REPORTS_DIR, name + '.json')
            has_report = os.path.exists(report)
            if has_report:
                z.write(report, 'reports/%s.json' % name)
            used = [t for t in textures_of(data) if os.path.isfile(os.path.join(UPLOAD_DIR, t))]
            textures.update(used)
            manifest['scenes'].append({'name': name, 'folder': (data.get('_folder') or '').strip('/'),
                                       'report': has_report, 'textures': used})
        for t in sorted(textures):
            z.write(os.path.join(UPLOAD_DIR, t), 'upload/' + t)
        z.writestr('manifest.json', json.dumps(manifest, indent=1, ensure_ascii=False))
    buf.seek(0)
    return buf


# -------------------------------------------------------------------- import

class ImportError_(Exception):
    pass

def read_archive(path):
    '''The manifest and the zip, checked: every scene listed is there and is JSON.'''
    try:
        z = zipfile.ZipFile(path)
    except zipfile.BadZipFile:
        raise ImportError_('not a zip file')
    try:
        manifest = json.loads(z.read('manifest.json').decode('utf-8'))
    except KeyError:
        raise ImportError_('not an experiments file of this editor (no manifest.json)')
    except ValueError:
        raise ImportError_('damaged file (manifest.json)')
    if manifest.get('kind') != KIND:
        raise ImportError_('not an experiments file of this editor')
    if int(manifest.get('version', 0)) > VERSION:
        raise ImportError_('made by a newer version of the editor')
    members = set(z.namelist())
    for s in manifest.get('scenes', []):
        if not valid_name(s.get('name')) or 'scenes/%s.json' % s['name'] not in members:
            raise ImportError_('damaged file: scene "%s" missing' % s.get('name'))
    return manifest, z

def clean_pending():
    if not os.path.isdir(PENDING_DIR):
        return
    for f in os.listdir(PENDING_DIR):
        p = os.path.join(PENDING_DIR, f)
        try:
            if time.time() - os.path.getmtime(p) > PENDING_TTL:
                os.remove(p)
        except OSError:
            pass

def pending_path(token):
    if not re.match(r'^[0-9a-f]{32}$', token or ''):
        return None
    return os.path.join(PENDING_DIR, token + '.zip')

def preview(upload):
    clean_pending()
    if not os.path.isdir(PENDING_DIR):
        os.makedirs(PENDING_DIR)
    token = uuid.uuid4().hex
    path = pending_path(token)
    upload.save(path)
    try:
        manifest, z = read_archive(path)
        z.close()
    except ImportError_:
        os.remove(path)
        raise
    here = dict((name_key(n), n) for n in existing_names())
    taken = set(here)
    out = []
    for s in manifest.get('scenes', []):
        name = s['name']
        same = here.get(name_key(name))
        conflict = None if same is None else ('same' if same == name else 'similar')
        suggestion = free_name(name, taken)
        taken.add(name_key(suggestion))            # two imported ones never get the same name
        out.append({'name': name, 'folder': s.get('folder', ''), 'report': bool(s.get('report')),
                    'conflict': conflict, 'existing': same, 'suggestion': suggestion})
    return {'token': token, 'exported': manifest.get('exported'), 'scenes': out}

def commit(token, choices, on_written):
    '''
    choices: [{name, action: 'import' | 'replace' | 'skip', as}] ('as': the
    name to import under). Every name is checked before anything is written.
    on_written(path): told of each scene file written (the folder cache).
    '''
    path = pending_path(token)
    if not path or not os.path.exists(path):
        raise ImportError_('the file is no longer here: import it again')
    manifest, z = read_archive(path)
    listed = dict((s['name'], s) for s in manifest.get('scenes', []))
    here = dict((name_key(n), n) for n in existing_names())

    plan, targets = [], set()
    for c in choices:
        name, action = c.get('name'), c.get('action')
        if name not in listed:
            raise ImportError_('"%s" is not in the file' % name)
        if action == 'skip':
            continue
        if action == 'replace':
            target = here.get(name_key(name))
            if target is None:
                target = name                         # nothing to replace any more: plain import
        elif action == 'import':
            target = (c.get('as') or '').strip()
            if not valid_name(target):
                raise ImportError_('"%s": not a valid name' % target)
            if name_key(target) in here:
                raise ImportError_('"%s" exists already (or a name too close to it: "%s")'
                                   % (target, here[name_key(target)]))
        else:
            raise ImportError_('unknown choice for "%s"' % name)
        if name_key(target) in targets:
            raise ImportError_('two experiments would be named "%s"' % target)
        targets.add(name_key(target))
        plan.append((name, target, action))

    # The textures the imported scenes use: copied once, renamed if a
    # different file of that name is here already.
    mapping, copied = {}, 0
    needed = set()
    scenes = {}
    for name, target, action in plan:
        data = json.loads(z.read('scenes/%s.json' % name).decode('utf-8'))
        scenes[name] = data
        needed.update(textures_of(data))
    members = set(z.namelist())
    for rel in sorted(needed):
        member = 'upload/' + rel
        if member not in members:
            continue                                  # not exported (missing there): left as it is
        content = z.read(member)
        dest = os.path.join(UPLOAD_DIR, rel)
        if os.path.exists(dest):
            with open(dest, 'rb') as f:
                if f.read() == content:
                    continue
            new_rel = free_texture(rel)
            mapping[rel] = new_rel
            dest = os.path.join(UPLOAD_DIR, new_rel)
        d = os.path.dirname(dest)
        if d and not os.path.isdir(d):
            os.makedirs(d)
        with open(dest, 'wb') as f:
            f.write(content)
        copied += 1

    if not os.path.isdir(REPORTS_DIR):
        os.makedirs(REPORTS_DIR)
    done = []
    for name, target, action in plan:
        data = renamed_textures(scenes[name], mapping)
        data['_archive'] = target
        scene_path = os.path.join(SCENES_DIR, target + '.json')
        with open(scene_path, 'w') as f:
            json.dump(data, f)
        on_written(scene_path)
        report_path = os.path.join(REPORTS_DIR, target + '.json')
        if 'reports/%s.json' % name in members:
            with open(report_path, 'wb') as f:
                f.write(z.read('reports/%s.json' % name))
        elif action == 'replace' and os.path.exists(report_path):
            os.remove(report_path)                    # the replaced experiment's report goes with it
        done.append({'name': name, 'as': target, 'replaced': action == 'replace',
                     'folder': (data.get('_folder') or '').strip('/')})
    z.close()
    os.remove(path)
    return {'ok': True, 'imported': done, 'textures_copied': copied,
            'textures_renamed': mapping}


# -------------------------------------------------------------------- routes

def setup(app, on_written):
    @app.route('/export_scenes', methods=['POST'])
    def export_scenes():
        names = (flask.request.get_json(force=True, silent=True) or {}).get('names') or []
        names = [n for n in names if valid_name(n)]
        missing = [n for n in names if not os.path.exists(os.path.join(SCENES_DIR, n + '.json'))]
        if not names or missing:
            return flask.jsonify({'error': 'scene not found: ' + ', '.join(missing) if missing
                                  else 'no scene chosen'}), 400
        if len(names) == 1:
            filename = names[0] + '.zip'
        else:
            filename = 'experiments_%s.zip' % datetime.now().strftime('%Y-%m-%d')
        return flask.send_file(export_zip(names), mimetype='application/zip',
                               as_attachment=True, attachment_filename=filename)

    @app.route('/import_scenes/preview', methods=['POST'])
    def import_preview():
        upload = flask.request.files.get('file')
        if not upload:
            return flask.jsonify({'error': 'no file'}), 400
        try:
            return flask.jsonify(preview(upload))
        except ImportError_ as ex:
            return flask.jsonify({'error': str(ex)}), 400

    @app.route('/import_scenes/commit', methods=['POST'])
    def import_commit():
        data = flask.request.get_json(force=True, silent=True) or {}
        try:
            return flask.jsonify(commit(data.get('token'), data.get('choices') or [], on_written))
        except ImportError_ as ex:
            return flask.jsonify({'error': str(ex)}), 400
