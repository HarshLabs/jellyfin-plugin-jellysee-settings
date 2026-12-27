"""Opt-in, confined to the two disposable Jellyfin instances on LAB_SSH (user@address)."""
import os, subprocess, sys, time, zipfile, io, tarfile
import requests
import xml.etree.ElementTree as ET
from websockets.sync.client import connect
from release_version import BUILDS, archive_name, artifact_version

login_name,host=os.environ['LAB_SSH'].split('@')
line=sys.argv[1]
version,port,build={
    '1011':('10.11.9',18096,BUILDS[0]),
    '12':('12.4',18097,BUILDS[1]),
    '120':('12.0',18098,BUILDS[1]),  # The oldest 12, to prove that the build loads there.
}[line]
release=ET.parse('Jellyfin.Plugin.JellySeeSettings/Jellyfin.Plugin.JellySeeSettings.csproj').findtext('.//ReleaseVersion')
name='jsettings-'+line
root='/srv/jsettings-e2e/'+name
url=f'http://{host}:{port}'
plugin=artifact_version(release,build)
folder='config/plugins/JellySee Settings_'+plugin
base='/JellySee/Settings/v1/'
me=base+'Me?platform=ios&contract=1&nonce=abc'
admin=base+'Admin/'
document=admin+'Document'
guid='c51d53b2-6df9-4f9a-994b-72ce979b391f'
route='/Plugins/'+guid+'/'+plugin
def ssh(cmd,data=None):
    subprocess.run(['ssh',login_name+'@'+host,'set -e; cd /srv/jsettings-e2e; '+cmd],input=data,check=True,stdout=subprocess.DEVNULL)
def install():
    buf=io.BytesIO()
    with tarfile.open(mode='w',fileobj=buf) as tar,zipfile.ZipFile('dist/'+archive_name(release,build)) as z:
        for file in z.namelist():
            b=z.read(file)
            info=tarfile.TarInfo(file)
            info.size=len(b)
            tar.addfile(info,io.BytesIO(b))
    ssh(f"cd {root}; mkdir -p '{folder}'; tar -xf - -C '{folder}'",buf.getvalue())

def wait():
    for _ in range(120):
        try:
            r=requests.get(url+'/System/Info/Public',timeout=2)
            if r.ok and r.json().get('Version','').startswith(version):
                print('ready',r.status_code,r.json()['Version'])
                return
        except (requests.RequestException, ValueError): pass
        time.sleep(1)
    raise RuntimeError('startup timeout')

def restart():
    ssh('docker restart '+name)
    wait()

def call(path,auth=None,body=None,method='GET',tag=None):
    headers={} if auth is None else {'Authorization':auth}
    if tag: headers['If-Match']=tag
    return requests.request(method,url+path,headers=headers,json=body,timeout=20)

def login(user,client='JellySee',device=None):
    header=f'MediaBrowser Client="{client}", Device="Proof", DeviceId="{device or user}", Version="4.4.0"'
    r=call('/Users/AuthenticateByName',header,dict(Username=user,Pw=os.environ['LAB_ADMIN_PASS' if user=='Astra' else 'LAB_TEST_PASS']),'POST')
    assert r.ok,r.status_code
    return header+', Token="'+r.json()['AccessToken']+'"',r.json()['User']['Id'].replace('-','').lower()

def fresh_check():
    # Keep the disposable server's accounts, set aside only this plugin's state.
    assert line=='12'
    backup=root+'/revision-'+str(time.time_ns())
    cfg=root+'/config/plugins/configurations'
    xml='Jellyfin.Plugin.JellySeeSettings.xml'
    ssh(f'docker stop {name}; cd {cfg}; test -f {xml}; test -d JellySeeSettings; mkdir {backup}; mv JellySeeSettings {xml} {backup}/')
    try:
        ssh('docker start '+name)
        wait()
        a,_=login('Astra','ProofAdmin')
        b,_=login('Mia')
        def state(configured,managed,reason=None):
            r=call(me,b)
            body=r.json()
            print('Me',r.status_code,body['configured'],body['managed'],body.get('reason'))
            assert r.status_code==200 and (body['configured'],body['managed'],body.get('reason'))==(configured,managed,reason)
        state(False,False,'neverSaved')
        first=call(document,a)
        r=call(document,a,first.json(),'PUT',first.headers['ETag'])
        print('first save',r.status_code)
        state(True,True)
        for flag in (True,False):
            r=call(admin+'Release',a,dict(released=flag),'POST',r.headers['ETag'])
            print('release',flag,r.status_code)
            state(True,not flag,'released' if flag else None)
        ssh(f'cd {cfg}; mv JellySeeSettings {backup}/saved')
        assert call(me,b).status_code==503
        print('lost policy 503')
        restart()
        assert call(me,b).status_code==503
        print('lost policy after restart 503')
    finally:
        ssh(f'docker stop {name}; cd {cfg}; mkdir {backup}/probe; for f in JellySeeSettings {xml}; do if test -e "$f"; then mv "$f" {backup}/probe/; fi; done; mv {backup}/JellySeeSettings {backup}/{xml} .; docker start {name}')
        wait()
        assert call(me,login('Mia')[0]).status_code==200
        print('original restored 200')

def main():
    mode=sys.argv[2]
    if mode=='fresh': return fresh_check()
    assert mode in ('create','setup','deploy','quick','full','revision','catalogue')
    if mode=='create':
        ssh(f'mkdir {name}; cd {name}; mkdir config cache')
        install()
        ssh(f'docker run -d --user 1000:1000 --name {name} -p {host}:{port}:8096 -v {root}/config:/config -v {root}/cache:/cache jellyfin/jellyfin:{version}')
        wait()
    if mode in ("create","setup"):
        assert call("/Startup/User").ok
        for path,body in [('User',dict(Name='Astra',Password=os.environ['LAB_ADMIN_PASS'])),('Complete',{})]:
            r=call('/Startup/'+path,None,body,'POST')
            print(path,r.status_code)
            assert r.ok
    elif mode=='deploy':
        ssh('docker stop '+name)
        install()
        ssh('docker start '+name)
        wait()
    a,aid=login('Astra','ProofAdmin')
    if mode=='catalogue': return catalogue(a)
    if mode in ('create','setup'):
        for user in ['Mia','Robin']:
            print('create user',call('/Users/New',a,dict(Name=user,Password=os.environ['LAB_TEST_PASS']),'POST').status_code)
    print('plugin',[(p['Status'],p['Version']) for p in call('/Plugins',a).json() if p['Name']=='JellySee Settings'])
    b,bid=login('Mia')
    c,cid=login('Robin')
    for auth in (b,c):
        r=call(me,auth)
        print('Me',r.status_code,r.json().get('reason','managed') if r.ok else '')
    r=call(document,a)
    print('document',r.status_code,r.headers.get('ETag'))
    if mode=='create' or mode=='deploy': return
    if mode=='revision': revision(a,b,bid,c)
    prove(a,aid,b,bid,c,cid)

def catalogue(a):
    """Installs from a plugin repository, as an administrator does. The lab host serves the files."""
    import json, tempfile
    from pathlib import Path
    port=int(url.rsplit(':',1)[1])+100
    source=f'http://{host}:{port}'
    with tempfile.TemporaryDirectory() as work:
        work=Path(work)
        (work/'manifest.json').write_bytes(Path('manifest.json').read_bytes())
        (work/'notes').write_text('Lab check')
        subprocess.run([sys.executable,'scripts/update-manifest.py','--manifest',work/'manifest.json','--version',release,
                        '--changelog-file',work/'notes','--base-url',source],check=True)
        buf=io.BytesIO()
        with tarfile.open(mode='w',fileobj=buf) as tar:
            for file in [work/'manifest.json',*Path('dist').glob('*.zip')]: tar.add(file,file.name)
    files=root+'/catalogue-'+str(time.time_ns())
    def installed(): return [(p['Status'],p['Version']) for p in call('/Plugins',a).json() if p['Id'].replace('-','')==guid.replace('-','')]
    repositories=call('/Repositories',a).json()
    ssh(f'mkdir {files}; tar -xf - -C {files}; cd {files}; nohup python3 -m http.server {port} --bind {host} >/dev/null 2>&1 & echo $! > {files}.pid',buf.getvalue())
    try:
        for state in installed():
            print('uninstall',call(route,a,None,'DELETE').status_code)
        restart()
        assert installed()==[]
        mine=dict(Name='JellySee Settings',Url=source+'/manifest.json',Enabled=True)
        assert call('/Repositories',a,[*repositories,mine],'POST').ok
        offered=[v['version'] for p in call('/Packages',a).json() if p['guid'].replace('-','')==guid.replace('-','') for v in p['versions']]
        print('offered',offered)
        assert offered[0]==plugin
        print('install',call(f'/Packages/Installed/JellySee%20Settings?assemblyGuid={guid}',a,{},'POST').status_code)
        for _ in range(30):
            if installed(): break
            time.sleep(1)
        print('installed',installed())
        restart()
        print('running',installed(),'Me',call(me,login('Mia')[0]).status_code)
        assert installed()==[('Active',plugin)] and call(me,login('Mia')[0]).status_code==200
        subprocess.run(['ssh',login_name+'@'+host,f"cd '{root}/config/plugins'; ls -d JellySee*; ls JellySee*"],check=True)
    finally:
        call('/Repositories',a,repositories,'POST')
        ssh(f'kill $(cat {files}.pid) || true; rm -r {files} {files}.pid')

def revision(a,b,bid,c):
    # An isolated account keeps the limit test independent of previous runs.
    user='Row'+str(time.time_ns())
    created=call('/Users/New',a,dict(Name=user,Password=os.environ['LAB_TEST_PASS']),'POST')
    assert created.status_code==200
    uid=created.json()['Id'].replace('-','').lower()
    try:
        report=dict(platform='ios',contract=1,appVersion='4.4',deviceId='ignored',seerr='none',
                    notApplied=[dict(id='future.setting',reason='unknownSetting')])
        def send(auth,expected=204):
            response=call(base+'Me/Applied',auth,report,'POST')
            print('Applied',response.status_code)
            assert response.status_code==expected
            if expected==409: assert response.json()['error']=='device_limit'
        def rows():
            r=call(admin+'Devices',a)
            print('Devices',r.status_code)
            return r.json()['people'][uid]
        first=login(user,device=user+'-1')[0]
        send(first)
        original=rows()[0]
        assert original['deviceId']==user+'-1'
        report['appVersion']='4.5'
        send(first.replace(user+'-1','different'))
        current=rows()
        assert len(current)==1 and current[0]['deviceRowId']==original['deviceRowId']
        assert current[0]['appVersion']=='4.5' and current[0]['deviceId']==original['deviceId']
        report['notApplied']=[]
        for i in range(2,12):
            device=user+'-'+str(i)
            auth=login(user,device=device)[0]
            if i==2: login_for_update=auth
            send(auth.replace(device,user+'-1'),409 if i==11 else 204)
        send(login_for_update)
        retained=rows()
        assert len({r['deviceRowId'] for r in retained})==len(retained)==10
        assert any(r.get('limitReached') for r in retained)
        assert any(r['deviceRowId']==original['deviceRowId'] and r['notApplied'] for r in retained)
        print('token row, limit, existing update, unsupported retained OK')
    finally:
        print('delete test user',call('/Users/'+uid,a,None,'DELETE').status_code)
    initial=call(document,a).json()
    def put(draft):
        r=call(document,a,draft,'PUT','"'+call(document,a).json()['etag']+'"')
        print('PUT',r.status_code)
        assert r.status_code==200
        return r.json()
    def check(auth,query=''):
        r=call(me+query,auth)
        body=r.json()
        print('Me',r.status_code,body.get('reason','managed'),body['configured'])
        assert r.status_code==200 and body['configured'] is True
        return body
    try:
        service=dict(enabled=True,urls=['https://requests.example.net'],urlMode='default',autoSignIn='off')
        group=dict(service,urls=['https://family.example.net'],urlMode='enforced',autoSignIn='quickConnect')
        draft=dict(initial,everyone=dict(settings={},services=dict(seerr=service)),people={},profiles=[
            dict(id='family',name='Family',settings={},services=dict(seerr=group))])
        draft.pop('services',None)
        draft.pop('newUserProfileId',None)
        draft['people'][bid]=dict(profileId='family',overrides=dict(settings={}))
        put(draft)
        mia,robin=check(b),check(c)
        assert mia['services']['seerr']==group and robin['services']['seerr']==service
        assert check(b,'&known='+mia['hash'])['unchanged']
        draft['people'][bid]['overrides']['services']=dict(seerr=dict(enabled=False))
        put(draft)
        off=check(b)
        assert off['services']==dict(seerr=dict(enabled=False)) and off['hash']!=mia['hash']
        assert check(c)['hash']==robin['hash']
        r=call(admin+'Preview?platform=ios&userId='+bid,a)
        print('preview',r.status_code)
        assert r.json()['services']==off['services']
        draft['people'][bid]['managed']=False
        put(draft)
        assert check(b)['reason']=='notManaged'
    finally:
        put(initial)

def note(auth):
    r=call('/DisplayPreferences/00000000-0000-0000-0000-000000000000?client=JellySeeSettings',auth)
    assert r.ok,r.status_code
    return r.json()['CustomPrefs'].get('release')

def opens(auth,proof):
    # What the app does: only a word behind the proof counts, one for each uninstall.
    import hashlib
    word=note(auth)
    return any(hashlib.sha256(w.encode()).hexdigest()==proof for w in (word or '').split())

def prove(a,aid,b,bid,c,cid):
    import json
    from contextlib import ExitStack
    def fetch(auth=b):
        r=call(me,auth)
        assert r.ok,r.status_code
        obj=r.json()
        assert obj['nonce']=='abc' and obj['userId']==(bid if auth==b else cid)
        return obj

    def doc():
        return call(document,a).json()

    def save(obj,method='PUT',path=document,body=None):
        r=call(path,a,body if body is not None else obj,method,'"'+obj['etag']+'"')
        print(method,path.split('/')[-1],r.status_code)
        if not r.ok: print(r.json().get('error'))
        assert r.ok
        return r.json()

    print('GetUtcTime',call('/GetUtcTime',b).status_code)
    first=doc()
    if first['released']: first=save(first,'POST',admin+'Release',{'released':False})
    print('missing precondition',call(document,a,first,'PUT').status_code)
    catalog=call(admin+'Catalog',a).json()
    setting=next(i['id'] for i in catalog['settings'] if i['type']=='bool' and i['class']=='manageable' and 'ios' in i['appliesOn'])
    first['everyone']['settings'][setting]={'mode':'default','value':True}
    first['people']={}
    saved=save(first)
    print('stale',call(document,a,first,'PUT','"'+first['etag']+'"').status_code)
    before,other=fetch(),fetch(c)
    print('known',call(me+'&known='+before['hash'],b).json().get('unchanged'))
    report=dict(platform='ios',contract=1,appVersion='4.4',hash=before['hash'],notApplied=[],seerr='none')
    print('report',call(base+'Me/Applied',b,report,'POST').status_code)
    time.sleep(1.2)
    non=login('Mia','ProofWeb','Web')[0]
    with ExitStack() as stack:
        sockets=[stack.enter_context(connect(url.replace('http:','ws:')+'/socket',additional_headers={'Authorization':auth},proxy=None)) for auth in (b,non,c)]
        print('ws',[ws.response.status_code for ws in sockets])
        time.sleep(.7)
        saved=save(saved,'PATCH',document,dict(ops=[dict(path=f'people.{bid}.overrides.settings.{setting}',set=dict(mode='default',value=False))]))
        after=fetch()
        print('hash change',before['hash']!=after['hash'],'other stable',fetch(c)['hash']==other['hash'])
        def hint(ws,wait):
            end=time.monotonic()+wait
            while time.monotonic()<end:
                try: msg=json.loads(ws.recv(timeout=max(.01,end-time.monotonic())))
                except TimeoutError: break
                if msg.get('MessageType')=='GeneralCommand' and msg['Data']['Name']=='SendString':
                    return msg['Data']['Arguments']['String']
            return None
        hints=[hint(ws,n) for ws,n in zip(sockets,[3,.6,.6])]
        print('hints',[bool(h) for h in hints],hints[0]=='jellysee.policy.v1')
        assert hints==['jellysee.policy.v1',None,None]
        assert before['hash']!=after['hash'] and fetch(c)['hash']==other['hash']
    print('old client',call(me.replace('contract=1','contract=0'),b).status_code)
    print('unknown platform',call(me.replace('ios','watchos'),b).json()['platform'])
    if not call('/Auth/Keys',a).json()['Items']:
        print('api key create',call('/Auth/Keys?app=Proof',a,{},'POST').status_code)
    key=call('/Auth/Keys',a).json()['Items'][0]['AccessToken']
    keyauth='MediaBrowser Client="Proof", Device="Proof", DeviceId="ProofKey", Version="1", Token="'+key+'"'
    for method,path in [('GET',me),('POST',base+'Me/Applied'),('GET',document),('GET',admin+'Devices'),('GET',admin+'Catalog'),('GET',admin+'Preview?platform=ios&userId='+bid),('GET',admin+'Backup'),('PUT',document),('PATCH',document),('POST',admin+'Backup/Restore'),('POST',admin+'Release')]:
        codes=[]
        for auth in (None,b,keyauth,a):
            body=None
            if method=='POST': body=report if 'Applied' in path else dict(released=False)
            if method=='PUT': body=doc()
            if method=='PATCH': body=dict(ops=[dict(path='everyone.settings.'+setting,set=dict(mode='default',value=True))])
            codes.append(call(path,auth,body,method,'"'+doc()['etag']+'"').status_code)
        print(method,path.split('?')[0],*codes)
        success=204 if path.endswith('Applied') else 200
        expected=[401,success,400,success] if path.startswith(base+'Me') else [401,403,200,200]
        assert codes==expected, (method,path.split('?')[0],codes)
    if sys.argv[2]!='full': return
    prior=fetch()
    restart()
    print('restart',call(me,b).status_code,prior['hash']==fetch()['hash'],prior['plugin']==fetch()['plugin'])
    print('disable',call(route+'/Disable',a,{},'POST').status_code,'immediate',call(me,b).status_code)
    restart()
    print('disabled restart',call(me,b).status_code)
    print('enable',call(route+'/Enable',a,{},'POST').status_code)
    restart()
    print('enabled',call(me,b).status_code)
    proof,theirs=prior['plugin']['release'],fetch(c)['plugin']['release']
    assert proof!=theirs and not opens(b,proof)
    print('uninstall',call(route,a,None,'DELETE').status_code)
    r=call(me,b)
    print('before restart',r.status_code,r.json().get('reason') if r.ok else '')
    restart()
    print('after restart',call(me,b).status_code)
    print('note opens own',opens(b,proof),'other',opens(b,theirs),opens(c,proof),'theirs',opens(c,theirs))
    assert opens(b,proof) and opens(c,theirs) and not opens(b,theirs) and not opens(c,proof)
    ssh('docker stop '+name)
    install()
    ssh('docker start '+name)
    wait()
    print('reinstall',call(me,b).status_code,fetch().get('reason'),prior['plugin']['instanceId']==fetch()['plugin']['instanceId'])
    save(doc(),'POST',admin+'Release',dict(released=False))
    renewed=fetch()['plugin']['release']
    print('old note after resume',opens(b,renewed),'renewed',renewed!=proof)
    assert renewed!=proof and not opens(b,renewed)
    print('resumed hash',prior['hash']==fetch()['hash'])
    directory=root+'/config/plugins/configurations/JellySeeSettings'
    lost=root+'/lost-'+str(time.time_ns())
    ssh(f'mv {directory} {lost}')
    print('missing folder',call(me,b).status_code,call(document,a).status_code)
    restart()
    print('missing after restart',call(me,b).status_code)
    ssh(f'mv {directory} {lost}-probe; mv {lost} {directory}')
    print('recovered',call(me,b).status_code,prior['hash']==fetch()['hash'])

if __name__=="__main__": main()
