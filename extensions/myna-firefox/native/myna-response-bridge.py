#!/usr/bin/python3
"""Read-only response event native host and local in-memory qualification receiver."""
import argparse,collections,hashlib,json,os,pathlib,re,socket,stat,struct,sys
MAX=240000
KEYS=['type','version','source','completion','conversation','question_id','response_id','question','answer','format']
ID=re.compile(r'[A-Za-z0-9_-]{1,160}\Z')
def compact(v):return json.dumps(v,ensure_ascii=False,separators=(',',':')).encode('utf-8')
def validate(v):
    if not isinstance(v,dict) or set(v)!=set(KEYS+['event_id']):return False
    if v['type']!='response_completed' or type(v['version']) is not int or v['version']!=1 or v['source']!='chatgpt' or v['completion']!='ui_idle_unverified' or v['format']!='rendered_markdown':return False
    if any(not isinstance(v[k],str) for k in KEYS if k!='version') or not isinstance(v['event_id'],str):return False
    if not re.fullmatch(r'/(?:c/[A-Za-z0-9_-]+|g/[A-Za-z0-9_-]+/c/[A-Za-z0-9_-]+)',v['conversation']):return False
    if not all(ID.fullmatch(v[k]) for k in ('question_id','response_id')) or v['question_id']==v['response_id'] or not v['question'].strip() or not v['answer'].strip():return False
    return len(compact(v))<=MAX and hashlib.sha256(compact({k:v[k] for k in KEYS})).hexdigest()==v['event_id']
def read_exact(f,n):
    b=f.read(n)
    if len(b)!=n:raise ValueError('short frame')
    return b
def read(f):
    n=struct.unpack('=I',read_exact(f,4))[0]
    if not 0<n<=MAX:raise ValueError('bad length')
    return json.loads(read_exact(f,n))
def write(f,v):
    b=compact(v)
    if not 0<len(b)<=MAX:raise ValueError('bad length')
    f.write(struct.pack('=I',len(b))+b);f.flush()
def private_path():
    d=pathlib.Path(os.environ['XDG_RUNTIME_DIR']);s=d.lstat()
    if not d.is_absolute() or not stat.S_ISDIR(s.st_mode) or s.st_uid!=os.getuid() or s.st_mode&0o077:raise PermissionError('private runtime directory required')
    return d/'myna-response-router.sock'
def same_peer(s):return struct.unpack('3i',s.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]==os.getuid()
def err(code):return {'ok':False,'code':code}
def forward(v):
    if not validate(v):return err('INVALID_EVENT')
    try:
        p=private_path();m=p.lstat()
        if not stat.S_ISSOCK(m.st_mode) or m.st_uid!=os.getuid() or m.st_mode&0o077:return err('UNSAFE_ROUTER_SOCKET')
        with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
            s.settimeout(3);s.connect(str(p))
            if not same_peer(s):return err('UNSAFE_ROUTER_PEER')
            with s.makefile('rwb') as f:
                write(f,v);r=read(f)
                return {'ok':True,'duplicate':r.get('duplicate') is True} if isinstance(r,dict) and r.get('ok') is True else err('ROUTER_REJECTED')
    except (OSError,ValueError,KeyError):return err('ROUTER_UNAVAILABLE')
def native():
    try:v=read(sys.stdin.buffer);r=forward(v)
    except (ValueError,TypeError,UnicodeError,KeyError):r=err('INVALID_EVENT')
    write(sys.stdout.buffer,r)
def listen(show_text=False):
    p=private_path();seen=collections.OrderedDict();os.umask(0o077)
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as server:
        server.bind(str(p));inode=p.lstat().st_ino
        try:
            p.chmod(0o600);server.listen(8);print('MYNA_RESPONSE_ROUTER_READY',flush=True)
            while True:
                conn,_=server.accept()
                with conn:
                    conn.settimeout(3)
                    if not same_peer(conn):continue
                    try:
                        with conn.makefile('rwb') as f:
                            try:
                                v=read(f)
                                if not validate(v):write(f,err('INVALID_EVENT'));continue
                                key=v['event_id'];duplicate=key in seen
                                if not duplicate:
                                    seen[key]=None
                                    if len(seen)>1024:seen.popitem(last=False)
                                    print('MYNA_RESPONSE_EVENT=PASS '+json.dumps({'event_id':key,'question_chars':len(v['question']),'answer_chars':len(v['answer']),'completion':v['completion']}),flush=True)
                                    if show_text:print(json.dumps({'question':v['question'],'answer':v['answer']},ensure_ascii=False),flush=True)
                                else:print('MYNA_RESPONSE_EVENT=DUPLICATE',flush=True)
                                write(f,{'ok':True,'duplicate':duplicate})
                            except (ValueError,TypeError,UnicodeError,KeyError):write(f,err('INVALID_EVENT'))
                    except OSError:pass
        finally:
            if p.exists() and p.lstat().st_ino==inode:p.unlink()
if __name__=='__main__':
    if len(sys.argv)>1 and sys.argv[1]=='--listen':
        a=argparse.ArgumentParser();a.add_argument('--listen',action='store_true');a.add_argument('--show-text',action='store_true');args=a.parse_args()
        try:listen(args.show_text)
        except KeyboardInterrupt:pass
        except (OSError,KeyError) as e:print('MYNA_RESPONSE_ROUTER_FAILED:',e,file=sys.stderr);sys.exit(1)
    else:native()
