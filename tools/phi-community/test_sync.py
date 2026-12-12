import argparse
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
import sync


def archive(chart=b'0\nbp 0 120\nn1 0 1 0 1 0\n', name='x.pec'):
    b=io.BytesIO()
    with zipfile.ZipFile(b,'w') as z:
        z.writestr('info.yml',f'chart: {name}\nmusic: track.ogg\n')
        z.writestr(name,chart)
        z.writestr('track.ogg',b'OggS'+bytes(40))
    return b.getvalue()


class Tests(unittest.TestCase):
    def test_bundle(self):
        fmt,ch,audio,mime,stats=sync.read_bundle(archive())
        self.assertEqual((fmt,mime,stats['notes']),('pec','audio/ogg',1))
        for b in [archive(b'{"META":{}}','x.json'),archive(b'','../bad.pec')]:
            with self.assertRaises(sync.Unsupported): sync.read_bundle(b)

    def test_redirect_allowlist(self):
        for url in ['http://api.phira.cn/', 'https://user@api.phira.cn/', 'https://elsewhere.invalid/', 'https://api.phira.cn:8443/']:
            with self.assertRaises(ValueError): sync.trusted(url)

    def test_parts(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d); src=bytes(sync.CHUNK+8)
            asset=sync.resource(out,src,'audio/ogg')
            self.assertEqual([x['bytes'] for x in asset['parts']],[sync.CHUNK,8])
            self.assertEqual(b''.join((out/p['path']).read_bytes() for p in asset['parts']),src)
            self.assertEqual(sync.resource(out,src,'audio/ogg'),asset)
            self.assertEqual(len(list(out.rglob('*.bin'))),2)

    def test_resume_refresh_and_failure(self):
        seen=[]
        def get(url,cap):
            if url.startswith(sync.API):
                page=int(url.rsplit('=',1)[1])
                ids={1:[1,2],2:[3]}.get(page,[])
                return sync.dump({'results':[{'id':i,'name':str(i),'reviewed':True,'composer':'x',
                    'charter':'z','level':'HD','difficulty':8,'file':f'https://phira.5wyxi.com/files/{i}'} for i in ids]})
            seen.append(url);return archive()
        with tempfile.TemporaryDirectory() as d, patch.object(sync,'fetch',get), patch.object(sync.time,'sleep'):
            root=Path(d); a=argparse.Namespace(out=root/'out',state=root/'cursor',restart=False,
                                               pages=4,scan=20,limit=1,budget_mib=24,delay=1)
            sync.sync(a); self.assertEqual(len(sync.load(a.out)),1)
            a.limit=10; sync.sync(a); self.assertEqual(len(sync.load(a.out)),3)
            self.assertTrue(json.loads(a.state.read_bytes())['done']); self.assertEqual(len(seen),3)
            before=(a.out/'index.json').read_bytes();a.restart=True; sync.sync(a)
            self.assertEqual(len(seen),3); self.assertEqual((a.out/'index.json').read_bytes(),before)
            def broken(url,cap):
                if '/files/2' in url:raise RuntimeError('temporary network error')
                return get(url,cap)
            a.out=root/'second'
            with patch.object(sync,'fetch',broken), self.assertRaises(RuntimeError):sync.sync(a)
            self.assertEqual(json.loads(a.state.read_bytes())['after'],1)
            self.assertEqual(len(sync.load(a.out)),1)


if __name__=='__main__': unittest.main()
