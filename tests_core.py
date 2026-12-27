"""Launch an empty installation without importing external Study or user files."""

import os, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path


class Core(unittest.TestCase):
    def test_isolated(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in (
                "host.py",
                "standalone.py",
                "studio.py",
                "studio_io.py",
                "notebook.py",
                "plugins.py",
                "ipc.py",
                "sync.py",
                "records.py",
                "coach.py",
                "insights.py",
                "luogu.json",
            ):
                shutil.copy(Path(__file__).with_name(name), root)
            shutil.copytree(Path(__file__).with_name("plugins"), root / "plugins")
            for name in ("templates", "static"):
                shutil.copytree(Path(__file__).with_name(name), root / name)
            env = dict(os.environ, LOCALAPPDATA=tmp, PYTHONPATH="")
            subprocess.run(
                [sys.executable, "-B", "-c", CHECK], cwd=root, env=env, check=True
            )
            (root / "plugins/graph.json").write_text("{")
            subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-c",
                    "import host,ipc; c=ipc.Bridge(host).client; "
                    "assert c.get('/desktop/api/plugins',base_url=ipc.ORIGIN).status_code==503; "
                    "assert c.get('/desktop/api/local',base_url=ipc.ORIGIN).status_code==200",
                ],
                cwd=root,
                env=env,
                check=True,
            )
            (root / "paths.json").write_text('{"atlas":"missing-study"}')
            p = subprocess.run(
                [sys.executable, "-B", "-c", "import host"],
                cwd=root,
                env=env,
                capture_output=True,
            )
            self.assertIn(b"Configured Study data unavailable", p.stderr)


CHECK = """
import host,ipc
c=ipc.Bridge(host).client
headers={'Origin':ipc.ORIGIN,'X-Atlas-Desktop':'1'}
def get(path,code=200):
    r=c.get(path,base_url=ipc.ORIGIN)
    assert r.status_code==code,(path,r.status_code)
    return r
api='/desktop/api/'
for p in get(api+'plugins').json['plugins']:
    if p['enabled']:
        r=c.post(api+'plugins',base_url=ipc.ORIGIN,headers=headers,json=dict(verb='disable',id=p['id']))
        assert r.status_code==200,r.data
assert not any(p['enabled'] for p in get(api+'plugins').json['plugins'])
get(api+'coach/status',403)
get('/api/bank/fetch',403)
assert get(api+'local').json['standalone']
get('/learn/knowledge')
for data in [dict(type='topic',name='Synthetic topic'),dict(name='Demo',source='Luogu',number='P1000',node='math')]:
    r=c.post('/learn/personal',base_url=ipc.ORIGIN,headers=headers,data=data)
    assert r.status_code in (302,303),r.status_code
assert b'Demo' in get('/learn/personal').data
for route in ['insights/dashboard','insights/graph','planner']:
    get(api+route)
assert get(api+'insights/bank').json['total']==1
from pathlib import Path
import re
def form(path):
    raw=get(path).get_data(as_text=True)
    return {k:v for k,v in re.findall(r'name="(csrf|revision)"[^>]* value="([^"]*)"',raw)}
def post(path,body,code=302):
    r=c.post(path,base_url=ipc.ORIGIN,headers=headers,data=body)
    assert r.status_code==code,(path,r.status_code)
    return r
get('/static/atlas-authoring.js')
get('/static/library.js')
get('/static/library.css')
get('/static/atlas-authoring.css')
get('/learn/files')
studio='/learn/authoring'
draft=dict(form(studio),title='Demo',description='$A+B$',sample_input='1 2',sample_output='3')
assert b'$A+B$' in post(studio+'/preview',draft,200).data
assert not (host.ATLAS/'authored-problems').exists()
entry=post(studio+'/save',draft).location
assert b'obsidian://open' in get(entry).data
post(entry+'/solution',dict(form(entry),revision='',solution='proof'))
assert b'proof' in get(entry).data
assert b'Demo' in get('/learn/files?type=studio').data
pid=host.atlas.load_data()['problems'][0]['id']
for key in ['topic-math','problem-'+pid,'new']:
    path='/learn/files/'+key
    if key=='new':path=get(path,302).location
    body=dict(form(path), text='# Demo\\n<script>alert(1)</script>')
    post(path,dict(body,csrf='bad'),403)
    post(path,body)
    assert b'/learn/files/' in get('/learn/files?q=Demo').data
    assert b'&lt;script&gt;' in get(path).data
    if key.startswith('problem'):
        assert path.encode() in get('/learn/personal').data
        assert ('/learn/problem/atlas/'+pid).encode() in get(path).data
    fields=form(path)
    note=host.ATLAS/'notes'/(path.split('/')[-1]+'.md')
    note.write_text('external change',encoding='utf8')
    post(path,dict(fields,text='conflict'),409)
    assert note.read_text()=='external change'
    archived=post(path,dict(form(path),text='external change',action='toggle')).location
    assert not note.exists()
    post(archived,dict(form(archived),text='external change',action='toggle'))
    assert note.read_text()=='external change'
get('/learn/files/not-a-document',404)
page=get('/learn/knowledge').get_data(as_text=True)
assert page.count('maxlength="150"') == 2 and 'maxlength="50000"' in page
existing=host.atlas.load_data()['problems'][0]
edit='/learn/problem/atlas/'+existing['id']
payload=dict(name='x'*150,source='Local',number='demo',node='math',passed='on',
             url='https://example.org/demo',note='a'*50000)
post(edit,payload)
row=host.atlas.load_data()['problems'][0]
assert row['name']==payload['name'] and row['note']==payload['note']
before=host.atlas.DATA_FILE.read_bytes()
for path in ('/learn/personal',edit):
    for changes in (dict(name='题'*151),dict(note='y'*50001),
                    dict(name='😀'*76,note='x'*50000+'</textarea><script>')):
        result=post(path,dict(payload,**changes),422).get_data(as_text=True)
        assert 'Not saved' in result and 'https://example.org/demo' in result
        assert 'value="math" selected' in result and 'checkbox" checked' in result
        assert changes.get('name',payload['name']) in result
        assert changes.get('note',payload['note']).replace('<','&lt;').replace('>','&gt;') in result
        assert before==host.atlas.DATA_FILE.read_bytes()
topic=post('/learn/knowledge',dict(type='topic',node='math',name='n'*151),422)
assert b'n'*151 in topic.data and before==host.atlas.DATA_FILE.read_bytes()
post(edit,dict(payload,name='corrected',note='ok'))
assert host.atlas.load_data()['problems'][0]['note']=='ok'



"""
