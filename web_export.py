"""A scene exported as a web page: one self-contained .html file.

The page is the editor itself (templates/create_3d.html) rendered in player
mode (static/js/player.js), then made self-contained: each script and style
sheet it loads from /static/ is written into it, the fonts and images of the
style sheets become data: URLs, and so do the textures of the scene. It needs
no server and no internet: it opens from the disk, or goes on any web site
(as is, or in an <iframe>).

The scene is the one the editor has when exporting (get_scene_data(), with its
_dynamics: physics settings, monitoring graphs shown), with what the editor
showed: camera, Parameters panel, physics running or not (static/js/player.js).

    POST /export_web  {scene: {...}, ui: {...}}  ->  <scene name>.html
"""
import base64
import io
import json
import mimetypes
import os
import re

import flask

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, 'static')

# textures the code loads by itself (ground, default texture of new objects)
DEFAULT_TEXTURES = ['static/upload/Blank.jpg', 'static/upload/pale-rose.jpg']
FACE_TEXTURES = ['static/upload/face_color/%d.jpg' % i for i in range(6)]   # cube with a texture per face


def static_file(url):
    """The file of a /static/... URL (or static/..., ../static/...), or None if
    it is not one, or not inside static/."""
    path = url.split('?')[0].split('#')[0]
    path = re.sub(r'^(\.\./|\./|/)+', '', path)
    if not path.startswith('static/'):
        return None
    full = os.path.normpath(os.path.join(HERE, path))
    if not full.startswith(STATIC + os.sep) or not os.path.isfile(full):
        return None
    return full


def data_url(full):
    mime = mimetypes.guess_type(full)[0] or 'application/octet-stream'
    with open(full, 'rb') as f:
        return 'data:%s;base64,%s' % (mime, base64.b64encode(f.read()).decode('ascii'))


def css_inline(full):
    """A style sheet, its url(...) made data: URLs when they point to a file
    (fonts and images); the others are dropped (old font formats, missing)."""
    with open(full, encoding='utf-8') as f:
        css = f.read()
    base = os.path.dirname(full)

    def repl(m):
        url = m.group(1).strip('\'"')
        if url.startswith('data:'):
            return m.group(0)
        path = os.path.normpath(os.path.join(base, url.split('?')[0].split('#')[0]))
        if path.startswith(STATIC + os.sep) and os.path.isfile(path) and \
                not path.endswith(('.eot', '.ttf', '.woff')):      # woff2 is enough for any recent browser
            return 'url(%s)' % data_url(path)
        return 'url(data:,)'
    return re.sub(r'url\(([^)]*)\)', repl, css)


def script_text(s):
    return s.replace('</script', '<\\/script')


def self_contained(html):
    """Scripts, style sheets and images of /static/ written into the page."""
    deferred = []

    def script(m):
        full = static_file(m.group(1))
        if not full:
            return m.group(0)
        with open(full, encoding='utf-8') as f:
            text = '<script>\n%s\n</script>' % script_text(f.read())
        if re.search(r'\bdefer\b', m.group(0)):
            deferred.append(text)       # an inline script cannot be deferred: it goes to the end of the page
            return ''
        return text

    def style(m):
        full = static_file(m.group(1))
        return '<style>\n%s\n</style>' % css_inline(full) if full else m.group(0)

    def src(m):
        full = static_file(m.group(2))
        return '%s="%s"' % (m.group(1), data_url(full)) if full else m.group(0)

    html = re.sub(r'<script\b[^>]*\bsrc="([^"]+)"[^>]*>\s*</script>', script, html)
    if deferred:
        at = html.rfind('</body>')
        html = html[:at] + '\n'.join(deferred) + html[at:]
    html = re.sub(r'<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"[^>]*>', style, html)
    html = re.sub(r'<link\b[^>]*\bhref="([^"]+)"[^>]*\brel="stylesheet"[^>]*>', style, html)
    html = re.sub(r'\b(src|href)="(/static/[^"]+\.(?:png|jpg|jpeg|gif|svg|ico))"', src, html)
    return html


def scene_textures(scene):
    """The textures the scene needs, as {static/... : data URL}."""
    wanted = list(DEFAULT_TEXTURES)
    for v in scene.values():
        if not isinstance(v, dict):
            continue
        if v.get('tex_addr'):
            wanted.append(v['tex_addr'])
        if v.get('type') == 'cube_mult_tex':
            wanted += FACE_TEXTURES
    assets = {}
    for url in wanted:
        full = static_file(url)
        if full:
            assets[os.path.relpath(full, HERE).replace(os.sep, '/')] = data_url(full)
    return assets


def build(scene, ui, render):
    """The page: render(player_json) gives the editor's page in player mode."""
    name = scene.get('scene_name') or 'scene'
    player = {'scene': scene, 'ui': ui or {}, 'assets': scene_textures(scene),
              'title': name if name != 'None' else 'scene'}
    pj = json.dumps(player, ensure_ascii=True).replace('</', '<\\/')
    return self_contained(render(pj))


def safe_filename(name):
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', '_', name).strip(' .')
    return name or 'scene'


def setup(app):
    @app.route('/export_web', methods=['POST'])
    def export_web():
        data = flask.request.get_json(force=True, silent=True) or {}
        scene = data.get('scene')
        if not isinstance(scene, dict):
            return flask.jsonify({'error': 'no scene'}), 400
        html = build(scene, data.get('ui'),
                     lambda pj: flask.render_template('create_3d.html', player=True, player_json=pj))
        name = scene.get('scene_name')
        fname = safe_filename(name if name and name != 'None' else 'scene') + '.html'
        return flask.send_file(io.BytesIO(html.encode('utf-8')), mimetype='text/html',
                               as_attachment=True, attachment_filename=fname)
