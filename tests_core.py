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
"""
