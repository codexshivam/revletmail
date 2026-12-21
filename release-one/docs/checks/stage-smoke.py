import sys
sys.path.insert(0,'/run')
from labtools import *
from scan import inspect
assert inspect(b'Subject: synthetic\r\n\r\nclean')=='clean'
assert sp.check_output(['docker','exec','queue','redis-cli','ping']).strip()==b'PONG'
for net in ['rehearsal','recovery']:
    assert sp.check_output(['docker','network','inspect',net,'--format','{{.Internal}}']).strip()==b'true'
assert json.load(http.urlopen('http://'+ip('sink')+':8025/api/v1/messages'))['total']>=1
for address,identifier in zip(['one@alpha.test','two@alpha.test','one@beta.test','two@beta.test'],'cdef'):
    assert call('Mailbox/get',{'accountId':identifier},address)['list']
import labtools as l
native=l.ip
copies=[]
for server in ['lab','recovered']:
 l.ip=lambda _:native(server)
 print(server,native(server))
 row=call('Email/get',{'accountId':'e','ids':['eaaaaab'],'properties':['messageId','size','subject','bodyValues','mailboxIds'],'fetchAllBodyValues':True},'one@beta.test')['list'][0]
 copies.append(row)
 print(row['size'],row['messageId'])
assert copies[0]==copies[1]
try:
 r=call('Email/query',{'accountId':'e'},'one@alpha.test')
 print('other tenant response',list(r))
 assert r.get('type') in ('accountNotFound','forbidden')
except http.HTTPError as e: assert e.code in (401,403)
print('Staging smoke passed')
