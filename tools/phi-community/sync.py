"""Serial Phira public chart mirror. Python 3.10+, Node and curl 8.4+; no Python packages."""
import argparse
import hashlib
import io
import json
import re
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import urljoin, urlsplit

HERE = Path(__file__).resolve().parent
DEFAULT_OUT = HERE.parents[1] / 'public/games/phigros-web/community'
MIB = 1024 * 1024
CHUNK = MIB
HOSTS = {'api.phira.cn', 'phira.5wyxi.com', 'phira-cdn.5wyxi.com'}
API = 'https://api.phira.cn/chart'


class Unsupported(ValueError):
    pass


def digest(b):
    return hashlib.sha256(b).hexdigest()


def dump(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False) + '\n').encode()


def write(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + '.tmp')
    temp.write_bytes(body)
    temp.replace(path)


def trusted(url):
    u = urlsplit(url)
    if u.scheme != 'https' or u.hostname not in HOSTS or u.port not in (None, 443) or u.username or u.password:
        raise ValueError('unrecognized source host or protocol')
    return url


def fetch(url, cap):
    # Do not automatically follow redirects: Phira redirects /files/ to a signed CDN URL.
    # curl enforces both declared and streamed transfer size from 8.4 onwards.
    with tempfile.TemporaryDirectory() as d:
        body = Path(d) / 'body'
        for _ in range(4):
            cmd = ['curl', '--proto', '=https', '--silent', '--show-error', '--connect-timeout', '10',
                   '--max-time', '90', '--retry', '1', '--limit-rate', '2M', '--max-filesize', str(cap),
                   '--output', str(body), '--write-out', '%{http_code}\n%{redirect_url}', trusted(url)]
            p = subprocess.run(cmd, capture_output=True, timeout=200)
            if p.returncode == 63:
                raise Unsupported('download exceeds size limit')
            if p.returncode:
                raise RuntimeError('curl transport error ' + str(p.returncode))
            status, _, target = p.stdout.decode().replace('\r','').partition('\n')
            if status in ('301', '302', '303', '307', '308'):
                url = urljoin(url, target)
                continue
            if status != '200':
                raise RuntimeError('HTTP ' + status + ' on ' + urlsplit(url).hostname)
            if not body.exists() or not 0 < body.stat().st_size <= cap:
                raise Unsupported('empty or oversized response')
            return body.read_bytes()
    raise ValueError('too many redirects')


def read_bundle(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        entries = z.infolist()
        if len(entries) > 512 or sum(i.file_size for i in entries) > 96 * MIB:
            raise Unsupported('archive limits')
        files = {}
        for i in entries:
            name = i.filename.replace('\\', '/')
            if name.startswith('/') or ':' in name or '..' in PurePosixPath(name).parts or i.flag_bits & 1:
                raise Unsupported('unsafe or encrypted member')
            if i.is_dir() or name.startswith('__MACOSX/'):
                continue
            if name in files:
                raise Unsupported('ambiguous duplicate member')
            files[name] = i

        def take(name, cap):
            i = files[name]
            if i.file_size > cap or i.file_size > max(1, i.compress_size) * 400:
                raise Unsupported('oversized or highly compressed member')
            # Never extract archive-controlled paths to the filesystem.
            return z.read(i)

        hints = {}
        manifest = next((n for n in files if PurePosixPath(n).name.lower() == 'info.yml'), None)
        if manifest:
            # Only plain, top-level scalar paths. No YAML object construction, references or includes.
            for line in take(manifest, 32*1024).decode('utf-8-sig').splitlines():
                m = re.fullmatch(r'(chart|music|offset):\s*(.*?)\s*', line)
                if m:
                    hints[m[1]] = m[2].strip('"\'')

        def find(key, extensions):
            candidates = [n for n in files if PurePosixPath(n).suffix.lower() in extensions
                          and PurePosixPath(n).name.lower() not in {'info.txt','info.json','line.csv'}]
            if key in hints:
                candidate = str(PurePosixPath(manifest).parent / hints[key].replace('\\', '/'))
                if candidate not in candidates:
                    raise Unsupported('unsupported ' + key + ' file')
                return candidate
            if len(candidates) != 1:
                raise Unsupported('missing or ambiguous ' + key)
            return candidates[0]
        chart_name = find('chart', {'.pec', '.txt', '.json'})
        if chart_name.lower().endswith(('info.txt','info.json')):
            raise Unsupported('no playable chart')
        chart = take(chart_name, 16 * MIB)
        v = subprocess.run(['node', '--max-old-space-size=192', str(HERE/'validate.cjs'),
                            chart_name, hints.get('offset', '0')], input=chart, capture_output=True, timeout=30)
        if v.returncode:
            raise Unsupported('not supported by installed game parser')
        info = json.loads(v.stdout)
        fmt = info.pop('format')
        audio = take(find('music', {'.ogg','.mp3','.wav','.m4a','.flac'}), 16*MIB)
        if audio.startswith(b'OggS'): mime = 'audio/ogg'
        elif audio.startswith(b'ID3') or audio[:1] == b'\xff' and len(audio)>1 and audio[1]&224 == 224: mime = 'audio/mpeg'
        elif audio.startswith(b'fLaC'): mime = 'audio/flac'
        elif audio[:4] == b'RIFF' and audio[8:12] == b'WAVE': mime = 'audio/wav'
        elif audio[4:8] == b'ftyp': mime = 'audio/mp4'
        else: raise Unsupported('unsupported audio signature')
        return fmt, chart, audio, mime, info


def resource(out, data, mime):
    parts = []
    for i in range(0, len(data), CHUNK):
        piece = data[i:i+CHUNK]
        sha = digest(piece)
        name = f'parts/{sha[:2]}/{sha}.bin'
        if not (out/name).exists() or digest((out/name).read_bytes()) != sha:
            write(out/name, piece)
        parts.append({'path': name, 'bytes': len(piece), 'sha256': sha})
    return {'bytes': len(data), 'mime': mime, 'parts': parts}


def load(out):
    index = out/'index.json'
    if not index.exists():
        return {}
    tracks = {}
    for page in json.loads(index.read_bytes())['pages']:
        if not re.fullmatch(r'pages/[a-f0-9]{64}\.json', page['path']):
            raise ValueError('invalid local page path')
        for t in json.loads((out/page['path']).read_bytes())['tracks']:
            tracks[t['id']] = t
    return tracks


def publish(out, tracks):
    data = sorted(tracks.values(), key=lambda t: int(t['id'].split('-')[-1]))
    pages = []
    for i in range(0,len(data),32):
        shard = data[i:i+32]
        b = dump({'version':1, 'tracks':shard})
        name = 'pages/'+digest(b)+'.json'
        if not (out/name).exists(): write(out/name,b)
        pages.append({'path':name,'count':len(shard)})
    write(out/'index.json',dump({'version':1,'total':len(data),'pages':pages}))


def track(out, row, pack, bundle):
    fmt, chart, audio, mime, info = bundle
    n = row['id']
    return dict(id=f'phira-{n}',title=row['name'],artist=row['composer'],charter=row['charter'],
                level=row['level'],difficulty=row['difficulty'],format=fmt,sourceUrl=f'https://phira.moe/chart/{n}',
                revision=(row.get('chartUpdated') or '') + '/' + (row.get('updated') or ''),
                packageSHA256=digest(pack),chart=resource(out,chart,'text/plain' if fmt=='pec' else 'application/json'),
                audio=resource(out,audio,mime),**info)


def selected(args):
    # A named batch is all-or-nothing at the index; do not advance the scan cursor.
    out = args.out.resolve()
    tracks = load(out)
    used = 0
    for n in args.ids:
        row = json.loads(fetch(f'{API}/{n}', MIB))
        if row.get('id') != n or row.get('reviewed') is not True or row.get('hidden') is not False:
            raise Unsupported(f'{n} is not a reviewed public chart')
        time.sleep(args.delay)
        pack = fetch(trusted(row['file']), 32*MIB)
        bundle = read_bundle(pack)
        used += len(bundle[1]) + len(bundle[2])
        if used > args.budget_mib*MIB:
            raise Unsupported('selected charts exceed batch payload budget')
        t = track(out, row, pack, bundle)
        tracks[t['id']] = t
        print(f'{n} {t["title"]}: {t["format"]}, {t["notes"]} notes, offset {t["offset"]}, SHA256 {t["packageSHA256"]}', flush=True)
    publish(out, tracks)


def sync(args):
    out = args.out.resolve()
    state = args.state or (HERE/'cursor.local.json')
    tracks = load(out)
    cursor = json.loads(state.read_bytes()) if state.exists() and not args.restart else {'page':1,'after':0}
    if cursor.get('done'):
        print('already at end; use --restart to refresh existing records')
        return
    first = cursor['page']
    added = scanned = payload = 0
    try:
        for page in range(first,first+args.pages):
            catalog = json.loads(fetch(API+f'?order=id&page={page}', MIB))
            rows = catalog['results']
            if not rows:
                cursor['done'] = True
                break
            for row in rows:
                n = row['id']
                if not isinstance(n,int) or n <= 0: raise ValueError('invalid chart id')
                if n <= cursor['after']: continue
                tid = f'phira-{n}'
                revision = (row.get('chartUpdated') or '') + '/' + (row.get('updated') or '')
                scanned += 1
                if not row.get('hidden') and row.get('reviewed') and tracks.get(tid,{}).get('revision') != revision:
                    try:
                        time.sleep(args.delay)
                        pack = fetch(trusted(row['file']), 20*MIB)
                        bundle = read_bundle(pack)
                        fmt, chart, audio, _, _ = bundle
                        if payload+len(chart)+len(audio)>args.budget_mib*MIB:
                            print(f'skip {n}: batch payload budget',flush=True)
                            # An item that cannot fit in what remains starts the next batch.
                            if added: return
                            raise Unsupported('single item exceeds entire batch budget')
                        tracks[tid] = track(out,row,pack,bundle)
                        payload += len(chart)+len(audio); added += 1
                        print(f'added {tid}: {row["name"]} ({fmt}, {len(chart)}+{len(audio)} B)',flush=True)
                    except (Unsupported,zipfile.BadZipFile,UnicodeError,ValueError,NotImplementedError) as exc:
                        print(f'skip {tid}: {exc}',flush=True)
                cursor.update(page=page,after=n)
                if added>=args.limit or scanned>=args.scan: return
            cursor.update(page=page+1)
            time.sleep(args.delay)
    finally:
        publish(out,tracks)
        write(state,dump(cursor))
        print(f'catalog={len(tracks)} changed={added} scanned={scanned} payload={payload} cursor={cursor}',flush=True)


if __name__ == '__main__':
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument('--out',type=Path,default=DEFAULT_OUT); a.add_argument('--state',type=Path)
    a.add_argument('--limit',type=int,default=3); a.add_argument('--scan',type=int,default=24)
    a.add_argument('--pages',type=int,default=2); a.add_argument('--budget-mib',type=int,default=24)
    a.add_argument('--delay',type=float,default=1); a.add_argument('--restart',action='store_true')
    a.add_argument('--ids',type=int,nargs='+',help='mirror specific reviewed public chart IDs atomically')
    args=a.parse_args()
    if not (1<=args.limit<=1000 and 1<=args.scan<=5000 and 1<=args.pages<=100 and 1<=args.budget_mib<=512 and .3<=args.delay<=60):
        a.error('invalid limits')
    if args.ids:
        if len(args.ids)>32 or len(set(args.ids))!=len(args.ids) or min(args.ids)<1:
            a.error('provide 1 to 32 distinct positive IDs')
        selected(args)
    else:
        sync(args)
