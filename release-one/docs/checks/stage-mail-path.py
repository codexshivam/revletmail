import sys,uuid,smtplib,subprocess,time,json
sys.path.insert(0,'/run')
from labtools import call,ip
from email.message import EmailMessage
run=uuid.uuid4().hex
users={'one@alpha.test':'c','two@alpha.test':'d','one@beta.test':'e','two@beta.test':'f'}
def send(name,dest='one@beta.test',bad=False):
 m=EmailMessage()
 m['From']='two@alpha.test'
 m['To']=dest
 m['Subject']='Synthetic '+name
 m['Message-ID']='<'+run+'-'+name+'@alpha.test>'
 m.set_content('Synthetic check')
 m.add_attachment(b'REVLET-HARMLESS-REHEARSAL-MARKER-2026' if bad else b'Synthetic attachment',maintype='application',subtype='octet-stream',filename='fixture.bin')
 try:
  with smtplib.SMTP(ip('lab'),25,timeout=35) as smtp:
   smtp.send_message(m)
   return 250
 except smtplib.SMTPResponseException as e:return e.smtp_code
 except smtplib.SMTPRecipientsRefused as e:return e.recipients[dest][0]
def found(name,user='one@beta.test'):
 account=users[user]
 ids=call('Email/query',{'accountId':account,'limit':100,'sort':[{'property':'receivedAt','isAscending':False}]},user)['ids']
 rows=call('Email/get',{'accountId':account,'ids':ids,'properties':['messageId']},user)['list']
 return sum((run+'-'+name+'@alpha.test') in (r.get('messageId') or []) for r in rows)
clean=send('clean')
blocked=send('marker',bad=True)
time.sleep(2)
print(run,clean,blocked,found('clean'),found('marker'),flush=True)
assert clean==250 and 500<=blocked<600 and found('clean')==1 and not found('marker')
def system(*args):subprocess.run(['systemctl',*args],check=True)
try:
 system('stop','dot-milter')
 unavailable=send('outage')
finally:
 system('start','dot-milter')
time.sleep(2)
print('outage',unavailable,found('outage'),flush=True)
assert 400<=unavailable<500 and not found('outage')
retry=send('retry')
assert retry==250
time.sleep(2)
print('retry',retry,found('retry'),flush=True)
assert found('retry')==1
def ml(**kwargs):return call('x:MailingList/set',{'accountId':'b',**kwargs})
keep='one@alpha.test'
remove='one@beta.test'
group='check'+run[:12]
dest=group+'@alpha.test'
domain=next(row['id'] for row in call('x:Domain/get',{'accountId':'b'})['list'] if row['name']=='alpha.test')
r=ml(create={'list':{'name':group,'domainId':domain,'description':'Synthetic routing test','recipients':{keep:True,remove:True}}})
gid=r['created']['list']['id']
try:
 time.sleep(3)
 before=send('before',dest)
 time.sleep(5)
 print('before',before,found('before',keep),found('before',remove),flush=True)
 assert before==250 and found('before',keep)==found('before',remove)==1
 assert gid in ml(update={gid:{'recipients':{keep:True}}})['updated']
 time.sleep(4)
 after=send('after',dest)
 time.sleep(8)
 print('after',after,found('after',keep),found('after',remove),flush=True)
 assert after==250 and found('after',keep)==1 and found('after',remove)==0
finally:
 assert gid in ml(destroy=[gid])['destroyed']

